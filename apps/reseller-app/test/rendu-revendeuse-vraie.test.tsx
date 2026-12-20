import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { formatFcfa } from '../src/earnings';

// PIN EVOLVED (REDESIGN-R4 phase 5b, R60): « Annulé. Rien n’a été envoyé. » is « Annulé. Cet envoi ne partira pas. » — a send that timed out may have landed, so « nothing was sent » could be false.

/**
 * ═══ RENDU-RÉEL — REVENDEUSE-VRAIE-1 (AUDIT-3, founder 2026-10-01 « make it be
 * 2 slices fix »): her app says what is true about her boutique ═══
 *
 * Five things the audit walked, each written RED first against the shipped
 * screens:
 *   A-01 a product she already sells: the marge field let her « change » a
 *        price nothing re-signs — her card and the message to the cliente then
 *        said 10 500 while the link charged 12 000;
 *   A-03 « Enregistré — visible immédiatement » appeared before the service
 *        answered, and a refused edit stayed on screen as hers;
 *   A-04 « Votre lien est signé » — the link carries her name, not a signature;
 *   A-05 « Recommencer ma boutique » offered to a reseller with an account, to
 *        refuse her every time;
 *   A-06 an edit made with no network was lost; now it waits on the phone,
 *        said as waiting, and leaves by itself when the network returns.
 * Only `fetch` is faked, contract-certified to the storefront Worker's answers
 * (`/storefronts/{id}/identity`: 200 `{status}` · 422 `{status:'refused',
 * reason}`; `/listings/by-pid/{sf}/{pid}`: `{customerPriceFcfa}` or 404). The
 * walk claims nothing about appearance.
 */

const PV = 'pv-bazin';
const SF_ID = 'sf-0258';
const SLUG = 'boutique-0001';
const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';

const offer = (pid = PV, nom = 'Bazin riche') => ({
  productVersionId: pid, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000,
  available: 5, productName: nom, assetRefs: [] as string[], category: 'mode',
});

const storefront = (extra: Record<string, unknown> = {}) => ({
  id: SF_ID, resellerId: 'RS', slug: SLUG, discoverable: true, curatedItems: [PV],
  name: 'Boutique test', zone: 'Ouagadougou', category: 'mode',
  createdAt: '2026-08-15T08:00:00.000Z', updatedAt: '2026-08-15T08:00:00.000Z',
  tagline: 'Ancienne phrase', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite',
  sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
  ...extra,
});

/** The identity door, scripted per walk: answer now, hold, throw (no network). */
type Porte = { mode: 'ok' | 'refus' | 'reseau' | 'retenue'; relacher?: () => void; envois: Record<string, unknown>[] };

function monde(porte: Porte, opts: { curated?: string[]; signe?: number | null } = {}): { routes: Route[]; stocke: { sf: ReturnType<typeof storefront> } } {
  const curated = opts.curated ?? [PV];
  const stocke = { sf: storefront({ curatedItems: curated }) };
  const routes: Route[] = [
    (path) =>
      path === '/supply-projections'
        ? { status: 200, json: { offers: curated.map((p, i) => offer(p, i === 0 ? 'Bazin riche' : `Article ${i + 1}`)), diagnostic: { status: 'ok', refusals: [] } } }
        : null,
    (path) => (path === '/storefronts' ? { status: 200, json: [{ id: SF_ID, slug: SLUG, name: 'Boutique test' }] as never } : null),
    (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 200, json: stocke.sf as never } : null),
    (path) => {
      if (!/^\/listings\/by-pid\/[^/]+\/[^/]+\/economics$/.test(path)) return null;
      if (opts.signe === null) return { status: 404, json: { error: 'not_found' } };
      const pid = path.split('/')[4]!;
      return { status: 200, json: { listing: { id: `lst-${SF_ID}-${pid}`, productVersionId: pid, markup: (opts.signe ?? 12_000) - 10_000, version: 1, status: 'published' }, customerPriceFcfa: opts.signe ?? 12_000, resellerCommission: 1_000 } };
    },
    (path, body) => {
      if (!/^\/storefronts\/[^/]+\/identity$/.test(path)) return null;
      const patch = (body?.['patch'] ?? {}) as Record<string, unknown>;
      porte.envois.push(patch);
      if (porte.mode === 'reseau') throw new TypeError('Network request failed');
      if (porte.mode === 'refus') return { status: 422, json: { status: 'refused', reason: 'name_too_short' } };
      const accepter = () => {
        stocke.sf = { ...stocke.sf, ...patch, updatedAt: `2026-08-15T08:00:0${porte.envois.length}.000Z` } as typeof stocke.sf;
        return { status: 200, json: { status: 'saved' } as never };
      };
      if (porte.mode === 'retenue') {
        return new Promise((resolve) => {
          porte.relacher = () => resolve(accepter());
        }) as never;
      }
      return accepter();
    },
  ];
  return { routes, stocke };
}

const margeChamps = (screen: Awaited<ReturnType<typeof mountApp>>) =>
  screen.tree.root
    .findAllByType('TextInput' as never)
    .filter((i) => String(i.props['accessibilityLabel'] ?? '').includes('Vous ajoutez'));

async function laisser(screen: Awaited<ReturnType<typeof mountApp>>, n = 8): Promise<void> {
  for (let i = 0; i < n; i += 1) await screen.settle();
}

/** Back out of Personnaliser's screens: the last « Retour » drawn is the top one. */
async function fermerK(screen: Awaited<ReturnType<typeof mountApp>>, fois: number): Promise<void> {
  for (let k = 0; k < fois; k += 1) {
    // PIN EVOLVED (R4-SUITE): the App's « ← Retour » chip is gone from Personnaliser; the editor's own « Retour » is the one control left.
    await screen.press('Retour');
    await laisser(screen);
  }
}

/** The identity door with a switch the walk flips: network up, down, or a header refused. */
function porteIdentite(m: ReturnType<typeof monde>, porte: Porte, etat: { v: 'ok' | 'reseau' | 'refus_entete' }): Route {
  return (path, body) => {
    if (!/^\/storefronts\/[^/]+\/identity$/.test(path)) return null;
    const patch = (body?.['patch'] ?? {}) as Record<string, unknown>;
    porte.envois.push(patch);
    if (etat.v === 'reseau') throw new TypeError('Network request failed');
    if (etat.v === 'refus_entete' && patch['headerStyle'] !== undefined) return { status: 422, json: { status: 'refused', reason: 'unknown_header_style' } };
    m.stocke.sf = { ...m.stocke.sf, ...patch, updatedAt: `2026-08-15T08:00:${String(10 + porte.envois.length)}.000Z` } as typeof m.stocke.sf;
    return { status: 200, json: { status: 'saved' } };
  };
}

async function surPersonnaliser(screen: Awaited<ReturnType<typeof mountApp>>): Promise<void> {
  await screen.press('Personnaliser ma boutique');
  await laisser(screen);
}

async function phrase(screen: Awaited<ReturnType<typeof mountApp>>, texte: string): Promise<void> {
  await screen.press('Identité');
  await screen.settle();
  await screen.type(texte, 'PHRASE D’ACCUEIL');
  await screen.press('Enregistrer');
  await laisser(screen);
}

beforeEach(async () => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  await expoAccessCodeStore().write(SESSION);
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
});

describe('A-01 — a product she already sells always says the price the link charges', () => {
  it('signed 12 000: the card states her marge and offers no field that would « change » it; Partager says « Prix : 12 000 »', async () => {
    const porte: Porte = { mode: 'ok', envois: [] };
    wire(monde(porte).routes);
    const screen = await mountApp();
    await screen.press('Boutique');
    // PIN EVOLVED (REDESIGN-R4 phase 3): the card is her product's page (R23); it states the signed price and her marge with no field on it (a new amount is only ever re-signed through the sheet), and it is shared from « Partager ce produit ».
    await screen.press('Ouvrir Bazin riche');
    for (let i = 0; i < 8 && !screen.shows(formatFcfa(12_000)); i += 1) await screen.settle();
    expect(screen.shows(formatFcfa(12_000)), `the signed price; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(margeChamps(screen), 'a signed product offers no marge field — nothing re-signs it').toHaveLength(0);
    expect(screen.shows(formatFcfa(2_000)), 'her marge on the signed price is stated').toBe(true);
    await screen.press('Partager ce produit');
    await screen.settle();
    const carte = screen.texts().join(' | ');
    // PIN EVOLVED (REDESIGN-R4 R45): the share page says « Prix actuel » over the figure (the pack's words), so her price is read as the line under that label.
    expect(carte).toContain(`Prix actuel | ${formatFcfa(12_000)}`);
    screen.unmount();
  });

  it('a shop of 22 products: the signed price of EVERY one is read — the 21st and 22nd too', async () => {
    const pids = Array.from({ length: 22 }, (_, i) => (i === 0 ? PV : `pv-${i + 1}`));
    const porte: Porte = { mode: 'ok', envois: [] };
    const fils = wire(monde(porte, { curated: pids }).routes);
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisser(screen, 12);
    const lus = new Set(fils.calls.filter((c) => /^\/listings\/by-pid\//.test(c.path)).map((c) => c.path.split('/')[4]));
    expect([...lus].sort()).toEqual([...pids].sort());
    // …and every card took it.
    // PIN EVOLVED (REDESIGN-R4 phase 3): this passed VACUOUSLY after the redesign (no row carries a field). A row's gain is the signed one (marge 2 000 + commission 1 000 = 3 000) only once its price is read; an unread row says 1 000. All 22 must say 3 000, and the 22nd's page must have its amount door awake.
    expect(screen.texts().filter((t) => t === `Votre gain : ${formatFcfa(3_000)}`), 'a signed card past the twentieth is still unread').toHaveLength(22);
    await screen.press('Ouvrir Article 22');
    expect(screen.canPress('Changer le montant ajouté'), 'the 22nd product’s signed price reached its page').toBe(true);
    expect(screen.shows('Le prix signé de ce produit n’est pas connu ici')).toBe(false);
    screen.unmount();
  });
});

describe('A-03 — « Enregistré » only once the service has it', () => {
  async function surIdentite(porte: Porte) {
    const m = monde(porte);
    wire(m.routes);
    const screen = await mountApp();
    await screen.press('Boutique');
    await screen.settle();
    await screen.press('Personnaliser ma boutique');
    await laisser(screen);
    await screen.press('Identité');
    await screen.settle();
    await screen.type('Nouvelle phrase', 'PHRASE D’ACCUEIL');
    return { screen, m };
  }

  it('while the service has not answered: « Envoi en cours… », never « Enregistré »; the answer then says « Enregistré »', async () => {
    const porte: Porte = { mode: 'retenue', envois: [] };
    const { screen } = await surIdentite(porte);
    await screen.press('Enregistrer');
    await screen.settle();
    expect(porte.envois, 'the save went out').toHaveLength(1);
    expect(screen.shows('Enregistré — visible immédiatement'), 'success announced before any answer').toBe(false);
    expect(screen.shows('Envoi en cours…')).toBe(true);
    porte.relacher!();
    await laisser(screen);
    expect(screen.shows('Enregistré — visible immédiatement')).toBe(true);
    screen.unmount();
  });

  it('a refused edit is never shown as hers: the refusal is said, her draft stays in the form, and Personnaliser shows the stored phrase', async () => {
    const porte: Porte = { mode: 'refus', envois: [] };
    const { screen } = await surIdentite(porte);
    await screen.press('Enregistrer');
    await laisser(screen);
    expect(screen.shows('Enregistré — visible immédiatement')).toBe(false);
    expect(screen.shows('Votre boutique doit garder un nom.'), 'the service\'s refusal is said').toBe(true);
    const champ = screen.tree.root.findAllByType('TextInput' as never).find((i) => String(i.props['accessibilityLabel'] ?? '').includes('PHRASE D’ACCUEIL'));
    expect(champ?.props['value'], 'what she typed is not lost').toBe('Nouvelle phrase');
    // PIN EVOLVED (R4-SUITE): the App's « ← Retour » chip is gone from Personnaliser; the editor's own « Retour » is the one control left.
    await screen.press('Retour');
    await screen.settle();
    expect(screen.tree.root.findAllByType('TextInput' as never).some((i) => String(i.props['accessibilityLabel'] ?? '').includes('PHRASE D’ACCUEIL')), 'back on Personnaliser').toBe(false);
    expect(screen.shows('Identité'), 'Personnaliser lists Identité').toBe(true);
    expect(screen.shows('Nouvelle phrase'), 'the refused phrase must not stand as hers').toBe(false);
    screen.unmount();
  });

  it('a theme is « appliqué » only after the service has it', async () => {
    const porte: Porte = { mode: 'retenue', envois: [] };
    wire(monde(porte).routes);
    const screen = await mountApp();
    await screen.press('Boutique');
    await screen.settle();
    await screen.press('Personnaliser ma boutique');
    await laisser(screen);
    // PIN EVOLVED (REDESIGN-R4 R26): the row reads « Apparence ».
    await screen.press('Apparence');
    await screen.settle();
    // PIN EVOLVED (REDESIGN-R4 R34): the palettes moved into their own sheet; a
    // tap there only chooses and « Appliquer cette palette » saves, said
    // « Couleurs … appliquées » (the « Thème … appliqué » sentence is retired).
    // « Indigo » names a header and a palette: the header card is drawn first,
    // the sheet's palette card second.
    await screen.press('Changer les couleurs');
    await screen.press('Indigo', 1);
    await screen.press('Appliquer cette palette');
    await screen.settle();
    expect(porte.envois.at(-1)?.['theme'], 'the habillage was asked of the service').toBe('indigo');
    expect(screen.texts().some((t) => /Couleurs .* appliquées/.test(t)), 'announced before any answer').toBe(false);
    porte.relacher!();
    await laisser(screen);
    expect(screen.texts().some((t) => /Couleurs .* appliquées/.test(t))).toBe(true);
    screen.unmount();
  });
});

describe('A-06 — an edit made with no network waits on the phone and leaves by itself', () => {
  it('no network: « gardé sur votre téléphone » (never « Enregistré »), kept across a restart, sent when the network returns', async () => {
    const porte: Porte = { mode: 'reseau', envois: [] };
    const m = monde(porte);
    wire(m.routes);
    let screen = await mountApp();
    await screen.press('Boutique');
    await screen.settle();
    await screen.press('Personnaliser ma boutique');
    await laisser(screen);
    await screen.press('Identité');
    await screen.settle();
    await screen.type('Phrase hors ligne', 'PHRASE D’ACCUEIL');
    await screen.press('Enregistrer');
    await laisser(screen);
    expect(screen.shows('Enregistré — visible immédiatement')).toBe(false);
    expect(screen.texts().some((t) => t.includes('gardé') && t.includes('téléphone')), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('1 envoi attend sur votre téléphone'), 'Personnaliser says it waits').toBe(true);
    await fermerK(screen, 1);
    expect(screen.shows('1 envoi attend sur votre téléphone'), 'Ma Vitrine counts it').toBe(true);
    screen.unmount();

    // the phone restarts with the network back: the kept edit leaves by itself
    porte.mode = 'ok';
    const avant = porte.envois.length;
    screen = await mountApp();
    await laisser(screen, 14);
    expect(porte.envois.length, 'a NEW send after the restart — not the failed one').toBeGreaterThan(avant);
    expect(porte.envois.at(-1)?.['tagline'], 'the kept edit was sent on its own').toBe('Phrase hors ligne');
    expect(m.stocke.sf.tagline).toBe('Phrase hors ligne');
    screen.unmount();
  });
});

describe('A-04 — the share screen says what her link really does', () => {
  it('no « Votre lien est signé »; « Ce lien porte votre nom »', async () => {
    const porte: Porte = { mode: 'ok', envois: [] };
    wire(monde(porte).routes);
    const screen = await mountApp();
    await screen.press('Boutique');
    // PIN EVOLVED (REDESIGN-R4 phase 3): the share screen opens from her product's page (« Partager ce produit »), one tap from its row; same screen, same sentences.
    await screen.press('Ouvrir Bazin riche');
    for (let i = 0; i < 8 && !screen.shows(formatFcfa(12_000)); i += 1) await screen.settle();
    await screen.press('Partager ce produit');
    await screen.settle();
    expect(screen.shows('Votre lien est signé')).toBe(false);
    expect(screen.shows('Ce lien porte votre nom')).toBe(true);
    screen.unmount();
  });
});

describe('A-05 — no « Recommencer » that can only refuse', () => {
  /** Her shop answers under whatever id the app addresses — the pre-account
   *  device id (`sf-0258`) or the account's (`sf-7777`) — so « Recommencer »
   *  is governed by the account alone, never by a fixture that lost her shop. */
  function mondeCompte(): Route[] {
    const porte: Porte = { mode: 'ok', envois: [] };
    const base = monde(porte).routes;
    return [
      (path) => (path === '/reseller/session' ? { status: 200, json: { ok: true, accountId: 'rs-7777', name: 'Awa Traoré', state: 'active' } } : null),
      (path) => (path === '/reseller/ventes' ? { status: 200, json: { ok: true, ventes: [], incomplet: false } } : null),
      (path) => (path === '/storefronts' ? { status: 200, json: [{ id: 'sf-7777', slug: SLUG, name: 'Boutique test' }, { id: SF_ID, slug: SLUG, name: 'Boutique test' }] as never } : null),
      (path) => {
        const m = /^\/storefronts\/([^/]+)$/.exec(path);
        return m === null ? null : { status: 200, json: storefront({ id: m[1] }) as never };
      },
      ...base,
    ];
  }

  async function surPersonnaliser() {
    const screen = await mountApp();
    await laisser(screen);
    await screen.press('Boutique');
    await screen.settle();
    await screen.press('Personnaliser ma boutique');
    await laisser(screen);
    expect(screen.shows('Identité'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    return screen;
  }

  it('CONTROL — before any account, her live shop offers « Recommencer ma boutique »', async () => {
    wire(mondeCompte());
    const screen = await surPersonnaliser();
    expect(screen.canPress('Recommencer ma boutique'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    screen.unmount();
  });

  it('a reseller with an account is not offered « Recommencer ma boutique » (it could only refuse her)', async () => {
    const { expoAccessCodeStore } = await import('../src/sales/code-store');
    await expoAccessCodeStore('reseller-compte.v1.txt').write(JSON.stringify({ accountId: 'rs-7777', name: 'Awa Traoré', state: 'active' }));
    wire(mondeCompte());
    const screen = await surPersonnaliser();
    expect(screen.canPress('Recommencer ma boutique')).toBe(false);
    screen.unmount();
  });
});

/**
 * The ONE verifier pass on this slice found these by walking the real App;
 * each is written here first, RED against the shipped commit, then fixed.
 */
describe('A-06 — a kept boutique change is never silently lost or brought back', () => {
  it('BLOCKER 1 — her kept phrase survives reopening Personnaliser and another offline edit; both land', async () => {
    const porte: Porte = { mode: 'ok', envois: [] };
    const m = monde(porte);
    const etat = { v: 'ok' as 'ok' | 'reseau' | 'refus_entete' };
    wire([porteIdentite(m, porte, etat), ...m.routes]);
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisser(screen);
    etat.v = 'reseau';
    await surPersonnaliser(screen);
    await phrase(screen, 'Phrase hors ligne');
    await fermerK(screen, 1);
    await surPersonnaliser(screen);
    expect(screen.shows('Phrase hors ligne'), 'reopened, Personnaliser shows her kept phrase, not the stored one').toBe(true);
    // PIN EVOLVED (REDESIGN-R4 R26): the row reads « Apparence ».
    await screen.press('Apparence');
    await screen.settle();
    // PIN EVOLVED (REDESIGN-R4 R34): the palette is chosen in its sheet and
    // sent by « Appliquer cette palette » (the header card « Indigo » is first).
    await screen.press('Changer les couleurs');
    await screen.press('Indigo', 1);
    await screen.press('Appliquer cette palette');
    await laisser(screen);
    etat.v = 'ok';
    await fermerK(screen, 2);
    await screen.press('Envoyer maintenant');
    await laisser(screen, 14);
    expect(m.stocke.sf.theme).toBe('indigo');
    expect(m.stocke.sf.tagline, 'her kept phrase was overwritten by the stored one').toBe('Phrase hors ligne');
    screen.unmount();
  });

  it('BLOCKER 2 — a phrase saved online (« Enregistré ») is never reverted by an older kept one', async () => {
    const porte: Porte = { mode: 'ok', envois: [] };
    const m = monde(porte);
    const etat = { v: 'ok' as 'ok' | 'reseau' | 'refus_entete' };
    wire([porteIdentite(m, porte, etat), ...m.routes]);
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisser(screen);
    etat.v = 'reseau';
    await surPersonnaliser(screen);
    await phrase(screen, 'Phrase P1');
    etat.v = 'ok';
    await phrase(screen, 'Phrase P2');
    expect(screen.shows('Enregistré — visible immédiatement')).toBe(true);
    await fermerK(screen, 1);
    if (screen.canPress('Envoyer maintenant')) await screen.press('Envoyer maintenant');
    await laisser(screen, 12);
    expect(m.stocke.sf.tagline, 'her « Enregistré » P2 must stand').toBe('Phrase P2');
    expect(screen.shows('1 envoi attend sur votre téléphone'), 'nothing is left waiting').toBe(false);
    screen.unmount();
  });

  it('SAUVEGARDE-GARDEE-1 — a save whose read-back answers an OLDER copy of her shop than the one held never puts the older copy back', async () => {
    // On a slow link two answers cross: the read that follows her save can
    // answer an older copy of her shop than the one already on screen. Every
    // other road adopts her shop only when it is not older than the one held;
    // the phrase save, the photo save and the voice removal wrote it as it came.
    const porte: Porte = { mode: 'ok', envois: [] };
    const m = monde(porte);
    m.stocke.sf = { ...m.stocke.sf, updatedAt: '2026-08-15T09:00:00.000Z', tagline: 'Phrase du jour' };
    const lecture = { perimee: false };
    const vieille: Route = (path) => {
      if (!lecture.perimee || !/^\/storefronts\/[^/]+$/.test(path)) return null;
      lecture.perimee = false;
      return { status: 200, json: storefront({ updatedAt: '2026-08-15T07:00:00.000Z', tagline: 'Vieille phrase' }) as never };
    };
    const identite: Route = (path, body) => {
      if (!/^\/storefronts\/[^/]+\/identity$/.test(path)) return null;
      const patch = (body?.['patch'] ?? {}) as Record<string, unknown>;
      porte.envois.push(patch);
      m.stocke.sf = { ...m.stocke.sf, ...patch, updatedAt: '2026-08-15T09:00:05.000Z' } as typeof m.stocke.sf;
      lecture.perimee = true;
      return { status: 200, json: { status: 'saved' } };
    };
    wire([vieille, identite, ...m.routes]);
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisser(screen);
    await surPersonnaliser(screen);
    await phrase(screen, 'Phrase P');
    expect(porte.envois.at(-1)?.['tagline'], 'CONTROL — her phrase left the phone').toBe('Phrase P');
    expect(lecture.perimee, 'CONTROL — the read that followed her save got the older copy').toBe(false);
    await screen.press('Identité');
    await screen.settle();
    const champ = screen.tree.root.findAllByType('TextInput' as never).find((i) => String(i.props['accessibilityLabel'] ?? '').includes('PHRASE') || String(i.props['placeholder'] ?? '').includes('PHRASE'));
    expect(champ, 'the phrase field is on screen').toBeDefined();
    expect(champ?.props['value'], 'the older copy must not come back on her screen').not.toBe('Vieille phrase');
    expect(screen.texts().join(' | ')).not.toContain('Vieille phrase');
    screen.unmount();
  });

  it('MAJOR 3 — a change the service refused never rides her next kept edit; the refusal is said in the boutique’s own words', async () => {
    const porte: Porte = { mode: 'ok', envois: [] };
    const m = monde(porte);
    const etat = { v: 'ok' as 'ok' | 'reseau' | 'refus_entete' };
    wire([porteIdentite(m, porte, etat), ...m.routes]);
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisser(screen);
    etat.v = 'reseau';
    await surPersonnaliser(screen);
    // PIN EVOLVED (REDESIGN-R4 R26): the row reads « Apparence ».
    await screen.press('Apparence');
    await screen.settle();
    await screen.press('Royale', 0);
    await laisser(screen);
    // PIN EVOLVED (REDESIGN-R4 R33): the preview's one primary reads « Appliquer ce modèle ».
    await screen.press('Appliquer ce modèle');
    await laisser(screen);
    await fermerK(screen, 2);
    etat.v = 'refus_entete';
    await screen.press('Envoyer maintenant');
    await laisser(screen, 12);
    expect(screen.shows('N’a pas pu partir')).toBe(true);
    expect(screen.shows('Cet en-tête n’est pas encore disponible sur votre boutique'), 'the boutique refusal, not the listing sentence').toBe(true);
    etat.v = 'reseau';
    await surPersonnaliser(screen);
    await phrase(screen, 'Phrase hors ligne');
    await fermerK(screen, 1);
    etat.v = 'refus_entete';
    if (screen.canPress('Envoyer maintenant')) await screen.press('Envoyer maintenant');
    await laisser(screen, 12);
    expect(porte.envois.at(-1)?.['headerStyle'], 'the refused header rode again').toBeUndefined();
    expect(m.stocke.sf.tagline, 'her phrase (never refused) must land').toBe('Phrase hors ligne');
    screen.unmount();
  });

  it('MAJOR 5 — a reorder made with no network is not kept (it is said to need the network), so it can never take her other changes down', async () => {
    const porte: Porte = { mode: 'ok', envois: [] };
    const m = monde(porte, { curated: [PV, 'pv-2'] });
    const etat = { v: 'ok' as 'ok' | 'reseau' | 'refus_entete' };
    wire([porteIdentite(m, porte, etat), ...m.routes]);
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisser(screen);
    etat.v = 'reseau';
    await surPersonnaliser(screen);
    // PIN EVOLVED (REDESIGN-R4 R35/R36): the order has its own screen and is
    // sent once, from « Enregistrer l’ordre » — no longer on each arrow tap.
    // One more screen to leave on the way out (R36 → R35 → K1 → Ma Vitrine).
    await screen.press('Produits à la une');
    await screen.settle();
    await screen.press('Organiser mes produits');
    await screen.settle();
    await screen.press('Descendre', 0);
    await screen.press('Enregistrer l’ordre');
    await laisser(screen);
    expect(screen.shows('Pas enregistré. Réessayez dans un moment.')).toBe(true);
    expect(screen.texts().some((t) => t.includes('gardé') && t.includes('téléphone')), 'a reorder is not kept').toBe(false);
    await fermerK(screen, 3);
    expect(screen.shows('1 envoi attend sur votre téléphone')).toBe(false);
    screen.unmount();
  });

  it('MINOR 8 — a waiting boutique change has a way out: « Annuler les changements », and Personnaliser then shows what is stored', async () => {
    const porte: Porte = { mode: 'ok', envois: [] };
    const m = monde(porte);
    const etat = { v: 'ok' as 'ok' | 'reseau' | 'refus_entete' };
    wire([porteIdentite(m, porte, etat), ...m.routes]);
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisser(screen);
    etat.v = 'reseau';
    await surPersonnaliser(screen);
    await phrase(screen, 'Phrase hors ligne');
    await fermerK(screen, 1);
    await screen.press('Annuler les changements');
    // PIN EVOLVED (REDESIGN-R4 R60): her shop's kept changes are asked about first;
    // « Garder en attente » would keep them, her answer lets them go.
    expect(screen.shows('Abandonner cet envoi ?')).toBe(true);
    expect(screen.shows('Les changements de votre boutique')).toBe(true);
    await screen.press('Abandonner cet envoi');
    await laisser(screen);
    expect(screen.shows('Annulé. Cet envoi ne partira pas.')).toBe(true);
    expect(screen.shows('1 envoi attend sur votre téléphone')).toBe(false);
    await surPersonnaliser(screen);
    expect(screen.shows('Phrase hors ligne')).toBe(false);
    expect(screen.shows('Ancienne phrase')).toBe(true);
    etat.v = 'ok';
    await laisser(screen, 6);
    expect(porte.envois.filter((e) => e['tagline'] === 'Phrase hors ligne'), 'only the failed attempt, never a replay').toHaveLength(1);
    screen.unmount();
  });

  it('REDESIGN-R4 R60 — a question the send itself closed never comes back by itself over her next kept change', async () => {
    const porte: Porte = { mode: 'ok', envois: [] };
    const m = monde(porte);
    const etat = { v: 'ok' as 'ok' | 'reseau' | 'refus_entete' };
    wire([porteIdentite(m, porte, etat), ...m.routes]);
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisser(screen);
    etat.v = 'reseau';
    await surPersonnaliser(screen);
    await phrase(screen, 'Phrase hors ligne');
    await fermerK(screen, 1);
    await screen.press('Annuler les changements');
    await laisser(screen, 2);
    expect(screen.shows('Abandonner cet envoi ?')).toBe(true);
    // The network is back and her phone comes to the front: the kept change leaves while she reads the question.
    etat.v = 'ok';
    const { AppState } = await import('./doubles/react-native');
    AppState.simuler('active');
    await laisser(screen, 12);
    expect(screen.shows('Abandonner cet envoi ?'), 'nothing left to abandon').toBe(false);
    expect(m.stocke.sf.tagline).toBe('Phrase hors ligne');
    // A new change, kept with no network: the old question must not open over it.
    etat.v = 'reseau';
    await surPersonnaliser(screen);
    await phrase(screen, 'Deuxième phrase');
    await laisser(screen);
    expect(screen.texts().some((x) => x.includes('gardés') && x.includes('téléphone')), JSON.stringify(screen.texts())).toBe(true);
    expect(screen.shows('Abandonner cet envoi ?'), JSON.stringify(screen.texts())).toBe(false);
    screen.unmount();
  });

  it('MINOR 7 — a second tap while the theme is still sending sends nothing twice', async () => {
    const porte: Porte = { mode: 'retenue', envois: [] };
    wire(monde(porte).routes);
    const screen = await mountApp();
    await screen.press('Boutique');
    await screen.settle();
    await surPersonnaliser(screen);
    // PIN EVOLVED (REDESIGN-R4 R26): the row reads « Apparence ».
    await screen.press('Apparence');
    await screen.settle();
    // PIN EVOLVED (REDESIGN-R4 R34): the palette leaves from « Appliquer cette
    // palette »; while it is out the button says « Envoi en cours… » and cannot
    // be pressed, and the palettes cannot be changed under it.
    await screen.press('Changer les couleurs');
    await screen.press('Indigo', 1);
    await screen.press('Appliquer cette palette');
    await screen.settle();
    expect(screen.shows('Envoi en cours…'), 'the button says the send is out').toBe(true);
    expect(screen.canPress('Envoi en cours…'), 'a second send cannot be pressed').toBe(false);
    expect(screen.shows('Dan Fani'), 'the palettes are still drawn').toBe(true);
    expect(screen.canPress('Dan Fani'), 'nor another palette chosen under it').toBe(false);
    expect(porte.envois, 'one save in flight, never two').toHaveLength(1);
    porte.relacher!();
    await laisser(screen);
    screen.unmount();
  });
});

describe('A-01 — the signed price reaches every card and the share screen without waiting for the whole shop', () => {
  it('MAJOR 4 — each round of reads lands as it answers; Partager on a card still unread reads its price before quoting it', async () => {
    const pids = Array.from({ length: 14 }, (_, i) => (i === 0 ? PV : `pv-${i + 1}`));
    const porte: Porte = { mode: 'ok', envois: [] };
    const m = monde(porte, { curated: pids });
    const tenus: (() => void)[] = [];
    let lus = 0;
    const lent: Route = (path) => {
      if (!/^\/listings\/by-pid\//.test(path)) return null;
      lus += 1;
      const pid = path.split('/')[4]!;
      const rep = { status: 200, json: { listing: { id: `lst-${SF_ID}-${pid}`, productVersionId: pid, markup: (12_000) - 10_000, version: 1, status: 'published' }, customerPriceFcfa: 12_000, resellerCommission: 1_000 } };
      if (lus <= 6) return rep; // the first round answers; the next is slow (2G)
      return new Promise((resolve) => {
        tenus.push(() => resolve(rep));
      });
    };
    wire([lent, ...m.routes]);
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisser(screen, 10);
    // PIN EVOLVED (REDESIGN-R4 phase 3): rows carry no field, so « took its signed price » is read off each row's gain (signed: 3 000; unread: 1 000); the eighth product is opened from its row and its page — still unread, and saying so — shares it with « Partager ce produit ».
    expect(screen.texts().filter((t) => t === `Votre gain : ${formatFcfa(3_000)}`), 'the six read cards took their signed price at once').toHaveLength(6);
    // PIN EVOLVED (REDESIGN-R4 phase 3, review): a row whose signed price is still on the road names no gain at all (the old arithmetic, 1 000, was a figure the phone could not vouch for).
    expect(screen.texts().filter((t) => t.startsWith('Votre gain : ')), 'the eight still on the road name no gain').toHaveLength(6);
    expect(screen.texts().filter((t) => t === `Votre gain : ${formatFcfa(1_000)}`), 'no arithmetic gain on an unread row').toHaveLength(0);
    // the eighth card: its round is still on the road when she taps Partager
    await screen.press('Ouvrir Article 8');
    expect(screen.shows('Le prix signé de ce produit n’est pas connu ici'), 'its page knows it is unread').toBe(true);
    await screen.press('Partager ce produit');
    await laisser(screen);
    expect(screen.shows('Article 8'), 'the share screen is the eighth card’s').toBe(true);
    tenus.forEach((r) => r());
    await laisser(screen, 10);
    // PIN EVOLVED (REDESIGN-R4 R45): the share page says « Prix actuel » over the figure (the pack's words), so her price is read as the line under that label.
    expect(screen.texts().join(' | ')).toContain(`Prix actuel | ${formatFcfa(12_000)}`);
    screen.unmount();
  });
});
