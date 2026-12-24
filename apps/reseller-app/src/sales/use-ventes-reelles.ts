/**
 * RF-1c — the live wiring for « Mes ventes »: her session, her feed, her states.
 *
 * Everything DECIDABLE lives in `feed-model.ts` and `feed-screen.ts`, which are
 * pure and exhaustively tested. This module owns only the two things a hook
 * must own — the durable credential on her device, and when to fetch — so that no
 * rendering decision hides inside an effect.
 *
 * HER CREDENTIAL NEVER ENTERS THE BUNDLE. It is her account SESSION (`SPS-…`),
 * written by the entrance at sign-up or sign-in, stored in the same document
 * directory the reseller identity uses (durable across app-kill, reboot and an
 * EAS republish), and sent as a Bearer. The only value read from the
 * environment is the base URL. (The founder-minted `SP-` feed codes this hook
 * was first built for are retired and erased — CODES-RETIRES-1,
 * CODES-EFFACES-1.)
 *
 * ACCESS-GATE-1 — NOTHING IS TYPED HERE. This hook owns the credential and
 * exposes `ouvrir`, which the app calls with her session once her account is
 * active (sign-in, admission). `codePresent` is what the gate reads.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveResellerFeed, type ContestResult, type FeedVente, type ResellerFeedPort } from './feed-service';
import { vueDesVentes, type FeedVue } from './feed-model';
import { ecranDesVentes, type VentesEcran } from './feed-screen';
import { vueDesGains, type GainsVue } from './gains-model';
import { ecranDesGains, type GainsEcran } from './gains-screen';

/** Where her session lives between launches. Injected so tests never touch native. */
export interface CodeStore {
  read(): Promise<string | null>;
  write(code: string): Promise<void>;
}

export interface VentesReelles {
  readonly ecran: VentesEcran;
  /**
   * SP6.1 — the SAME rows, sorted onto the settlement ladder. ONE FETCH, TWO
   * SURFACES, deliberately: « Mes ventes » and « Mes gains » are two readings
   * of one answer, so they can never disagree about which sales exist or what
   * each one is worth. A second endpoint would have made that a matter of
   * timing.
   *
   * The gains view is built from the RAW rows, not from `FeedVue` — `FeedVue`
   * has already dropped everything that is not `confirmed`, and the ladder's
   * first rung is precisely the sales that are not confirmed yet.
   */
  readonly gains: GainsEcran;
  /** Read her feed with the session the entrance just got. Persists it only once it opens. */
  readonly ouvrir: (code: string) => Promise<void>;
  readonly recharger: () => Promise<void>;
  /** RELATED-PARTY-1 — her one sentence on one held sale; on success the feed is re-read so her words show, and after any other outcome it is re-read quietly. */
  readonly contester: (orderId: string, texte: string) => Promise<ContestResult>;
  /**
   * ACCESS-GATE-1 — does this device hold a session?
   *
   * `undefined` while the durable store is still answering, and the gate MUST
   * treat that as « do not know yet » rather than « no »: flashing the entrance
   * for one frame at every launch, to a reseller who signed in weeks ago,
   * is how an app stops feeling trustworthy on a slow phone.
   */
  readonly codePresent: boolean | undefined;
  /** TRUE while `ouvrir` is reading her feed with a new session — one feed read. */
  readonly verification: boolean;
  /** The last session was refused by the feed (401) — a reason to ask the session read, never the verdict. */
  readonly refuse: boolean;
  /** REDESIGN-R4 R10 — when her sales were last read successfully (ms since
   *  epoch, this phone's clock), or null before the first good read. */
  readonly luA: number | null;
  /** R10 — a refresh she asked for: `echec` keeps the last good list and
   *  figures on screen (a failed read never turns into zero or a blank). */
  readonly actualisation: 'repos' | 'en_cours' | 'echec';
  readonly actualiser: () => Promise<void>;
  /**
   * REDESIGN-R4 R49/R50 — the rows of the last good read, as the wire sent
   * them, and whether that read was whole (not partial, not stopped at its
   * ceiling). Null before any good read, and again after a read that failed
   * out loud: her list and a sale's page are built from these and nothing else.
   */
  readonly lues: { readonly rows: readonly FeedVente[]; readonly complet: boolean } | null;
}

export function useVentesReelles(store: CodeStore, port: ResellerFeedPort | null = resolveResellerFeed()): VentesReelles {
  const [vue, setVue] = useState<FeedVue>(port === null ? { kind: 'not_configured' } : { kind: 'loading' });
  const [gains, setGains] = useState<GainsVue>(port === null ? { kind: 'non_branche' } : { kind: 'chargement' });
  const code = useRef<string | null>(null);
  const [codePresent, setCodePresent] = useState<boolean | undefined>(undefined);
  const [verification, setVerification] = useState(false);
  const [refuse, setRefuse] = useState(false);
  const [luA, setLuA] = useState<number | null>(null);
  const [actualisation, setActualisation] = useState<'repos' | 'en_cours' | 'echec'>('repos');
  const [lues, setLues] = useState<VentesReelles['lues']>(null);
  /**
   * A monotonic read token. Two reads can be in flight when she retries on a
   * slow connection, and only the NEWEST may write the screen — otherwise a
   * stale answer overwrites a fresh one and she sees yesterday's list. The
   * same law the founder's console needed after this bit us there.
   */
  const seq = useRef(0);
  /**
   * The screen stands on « chargement », and only the newest read may write:
   * so whichever read that is must take it off, a quiet one too. A quiet read
   * that overtook a loud one and failed left « Lecture… » up for good, with no
   * button.
   */
  const enChargement = useRef(false);

  const lire = useCallback(
    async (theCode: string, calme = false): Promise<'ok' | 'echec' | 'refus' | 'depasse'> => {
      if (port === null) {
        setVue({ kind: 'not_configured' });
        setGains({ kind: 'non_branche' });
        return 'echec';
      }
      seq.current += 1;
      const mine = seq.current;
      // A QUIET read never puts the screen into « chargement »: that shell has
      // no rungs, so the card she is typing in would unmount with her words.
      if (!calme) {
        enChargement.current = true;
        setVue({ kind: 'loading' });
        setGains({ kind: 'chargement' });
      }
      const res = await port.mesVentes(theCode);
      if (mine !== seq.current) return 'depasse'; // a newer read already answered
      const garde = calme && !enChargement.current;
      enChargement.current = false;
      if (!res.ok) {
        // ...and a quiet read that failed changes nothing she sees. It still
        // says WHY, so her own refresh can send a refusal to the session road.
        if (garde) return res.reason === 'unauthorized' ? 'refus' : 'echec';
        setLues(null);
        setRefuse(res.reason === 'unauthorized');
        setVue(res.reason === 'unauthorized' ? { kind: 'refused' } : { kind: 'unreachable' });
        setGains(res.reason === 'unauthorized' ? { kind: 'refus' } : { kind: 'hors_ligne' });
        return res.reason === 'unauthorized' ? 'refus' : 'echec';
      }
      code.current = theCode;
      setCodePresent(true);
      setRefuse(false);
      setVue(vueDesVentes(res.ventes, res.incomplet, res.plafond ?? null));
      // The RAW rows — see `VentesReelles.gains` for why this cannot read `vue`.
      setGains(vueDesGains(res.ventes, res.incomplet, res.plafond ?? null));
      setLues({ rows: res.ventes, complet: !res.incomplet && res.plafond === undefined });
      setLuA(Date.now());
      // Fresh figures: any earlier « certaines données manquent » is over.
      setActualisation('repos');
      return 'ok';
    },
    [port],
  );

  // On mount: open with the stored session if she has one, else show the door.
  // NOTE the empty dependency list is deliberate — this runs once, and every
  // later read goes through `ouvrir`/`recharger`, which carry the session
  // explicitly rather than through a dependency React may skip.
  useEffect(() => {
    let alive = true;
    void (async () => {
      if (port === null) {
        // NO FEED CONFIGURED. The gate must still resolve — leaving it on
        // « lecture » forever would be a permanent spinner instead of a
        // sentence — so it resolves to « no session », and the entrance says
        // plainly that the app is not connected rather than offering an input
        // that could never succeed.
        setCodePresent(false);
        return;
      }
      const stored = await store.read().catch(() => null);
      if (!alive) return;
      if (stored === null || stored === '') {
        setCodePresent(false);
        setVue({ kind: 'locked' });
        setGains({ kind: 'verrouille' });
        return;
      }
      // A STORED SESSION MEANS THE GATE OPENS NOW, before the read answers. The
      // shell must not wait on the network to let her in (Ten Laws #7); if the
      // session has since ended, the read below says so honestly.
      setCodePresent(true);
      await lire(stored);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ouvrir = useCallback(
    async (typed: string): Promise<void> => {
      const trimmed = typed.trim();
      if (trimmed === '') {
        setRefuse(true);
        setVue({ kind: 'refused' });
        return;
      }
      setVerification(true);
      await lire(trimmed);
      setVerification(false);
      // PERSISTED ONLY AFTER IT OPENED. Storing a refused session would greet her
      // with a refusal on every launch until she found where to clear it.
      if (code.current === trimmed) await store.write(trimmed).catch(() => undefined);
    },
    [lire, store],
  );

  const recharger = useCallback(async (): Promise<void> => {
    // PORTE-VENTES-1 — `code.current` is set only by a read that SUCCEEDED, so
    // a phone launched with the feed down held none here, and the reload
    // locked the screen (« pas encore reliée ») without ever leaving the phone:
    // a retry with no way out, on an admitted phone. The credential is on
    // disk; the reload asks the store before it asks the door.
    const credential = code.current ?? (await store.read().catch(() => null));
    if (credential === null || credential === '') {
      setLues(null);
      setVue({ kind: 'locked' });
      setGains({ kind: 'verrouille' });
      return;
    }
    await lire(credential);
  }, [lire, store]);

  /**
   * REDESIGN-R4 R10 « Actualisons votre activité » — her own refresh. After a
   * good read it is QUIET: a failure keeps the last good list and figures on
   * screen (never a zero, never a blank) and says so with the time they were
   * read. Before any good read there is nothing to keep, so it is the plain
   * reload, whose failure is the honest « hors ligne » sentence.
   */
  const actualiser = useCallback(async (): Promise<void> => {
    if (code.current === null) {
      setActualisation('repos');
      await recharger();
      return;
    }
    setActualisation('en_cours');
    const r = await lire(code.current, true);
    if (r === 'depasse') {
      // A newer read answered first and wrote what she sees; never leave her
      // on « Mise à jour en cours… » with no button, whatever that read said.
      setActualisation((a) => (a === 'en_cours' ? 'repos' : a));
      return;
    }
    // A refused session is not « missing data »: the refusal flag asks the
    // session road (SESSION-VIE-1), as every non-quiet read already does.
    if (r === 'refus') setRefuse(true);
    setActualisation(r === 'ok' ? 'repos' : 'echec');
  }, [lire, recharger]);

  const contester = useCallback(
    async (orderId: string, texte: string): Promise<ContestResult> => {
      const theCode = code.current;
      if (port === null || theCode === null) return { ok: false, reason: 'unauthorized' };
      const res = await port.contester(theCode, orderId, texte);
      // ECRANS-REVENDEUSE-1 — a send whose answer was lost may still have
      // reached the order, and a refusal may mean the order already moved on:
      // after any non-success her sales are read again QUIETLY, so the row
      // says what the order holds while her card and her words stay put.
      await lire(theCode, !res.ok);
      return res;
    },
    [port, lire],
  );

  return {
    ecran: ecranDesVentes(vue),
    gains: ecranDesGains(gains),
    ouvrir,
    recharger,
    contester,
    codePresent,
    verification,
    refuse,
    luA,
    actualisation,
    actualiser,
    lues,
  };
}
