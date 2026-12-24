import { estRestauration, restauration } from './restauration.js';
import { CLE_SANS_ADRESSE } from '../src/limite.js';
import {
  ResellerAccessChangeSchema,
  type ResellerAccessActor,
  type ResellerAccessState,
} from '@platform/contracts';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * RESELLER-ACCOUNTS-1b — THE ACCOUNT BOOK (canon v3.8.0; founder order
 * 2026-08-04). One singleton DO holds every reseller account, which is what
 * makes email uniqueness and id minting race-free: the object IS the lock.
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * THE FLOW, exactly as the founder described it:
 *   1. She signs up herself — name, email, password, phone (founder override
 *      of the plan's phone-alias, logged). The account exists at once, id
 *      minted HERE, server-side — never on a handset — state `pending_access`.
 *   2. She is blocked on the admission screen until she enters the one-time
 *      access code the founder minted for HER account on his console.
 *   3. Admitted (`active`), nothing inside the app ever asks again.
 *   4. The founder can pause any account; paused means every authenticated
 *      read on this Worker refuses BY NAME — never a client-side hidden button.
 *   5. A forgotten password (MOT-DE-PASSE-OUBLIE-1): he mints a one-time code
 *      for her account and gives it by calling its number (`/recover`).
 *
 * ═══ CREDENTIALS NEVER LEAVE THIS OBJECT ═══
 *
 * The password is stored as PBKDF2-SHA-256 (CSPRNG salt, 100 000 iterations —
 * the Workers Free plan's ceiling; a record derived at the older 60 000 is
 * lifted at its next login, PBKDF2-HAUSSE-1 —
 * WebCrypto is the only primitive a Worker has; deterministic, allowed: the
 * Ten-Laws #5 ban is on learned/generative logic, not on cryptography).
 * Sessions and admission codes are stored ONLY as SHA-256, the same discipline
 * as every other code book on this Worker. The canon payload shape is strict,
 * so no credential can even be EXPRESSED on the audit trail (pinned in canon).
 *
 * ═══ THE ID IS MINTED HERE, AND IT IS rs-{4 digits} ON PURPOSE ═══
 *
 * The whole downstream world — storefront ownership, listing identity, the
 * locked Order.resellerId, the feed index, reputation linkage — speaks
 * `rs-{4 digits}` (`identityFromDigits`). Minting the SAME shape server-side
 * (uniqueness checked in this book) means an account plugs into everything
 * that exists without touching one money path. The 10 000-id ceiling is real
 * and journalled; it is a pilot-scale ceiling, not a forever one.
 */

export const RESELLER_ACCOUNTS_NAME = 'reseller-accounts';

/** COMPTES-PORTE-1 — the caller's address key (`cleAppelant`), set by the
 *  router on the request it builds for a login; never a client header. */
export const ENTETE_APPELANT = 'X-Appelant';

const ACCOUNT_PREFIX = 'account:'; // account:{accountId} → AccountRecord
const EMAIL_PREFIX = 'email:'; // email:{sha256(lowercased email)} → accountId
const SESSION_PREFIX = 'session:'; // session:{sha256(token)} → SessionRow (pre-slice: the bare accountId)
const SESSION_INDEX_PREFIX = 'sessions-of:'; // sessions-of:{accountId}:{sha256(token)} → issuedAt
const ECHECS_PREFIX = 'echecs:'; // echecs:{sha256(lowercased email)}:{sha256(caller)} → LoginFailures
const AUDIT_PREFIX = 'audit:'; // audit:{accountId}:{isoAt} → canon change row
const INSCRIPTIONS_PREFIX = 'inscriptions:'; // inscriptions:{YYYY-MM-DD, UTC} → the accounts that day took
const ATTENTE_PREFIX = 'attente:'; // attente:{effaceApres}:{accountId} → accountId, while she waits for admission
const CURSEUR_ATTENTE = 'attente-curseur'; // the last `account:` key the backfill read

/**
 * ═══ SESSION-VIE-1 (AUDIT-SHOP-2 F-07, F-32) — A SESSION HAS A LIFE ═══
 *
 * Before this slice a session row was `session:{hash} → accountId`: no clock,
 * no door out, and a password change rewrote the hash while every session
 * minted before it kept opening her shop — measured on the real bundle. The
 * session is the ONLY credential for every storefront write, every listing
 * read and the money feed, so a phone lost in the market kept its access for
 * ever, and the one recovery the app offered (« change my password ») cut
 * nothing off.
 *
 * Now a session row carries when it was minted and when it was last USED, and
 * three things end it: `/logout` (her own act, from the app), a password
 * change (every OTHER session of the account is deleted in the same act —
 * the phone she is holding stays in), and silence — a session not used for
 * `SESSION_IDLE_MS` is refused and swept the next time it is presented. The
 * idle clock, not an absolute one: a reseller who opens the app every week is
 * never thrown out; the phone in a drawer is. A pre-slice row (the bare id)
 * is adopted on first sight with the clock started THEN — nobody is logged
 * out by the deploy, because the book holds no evidence of their idle time.
 *
 * The per-account index makes « every other session of this account » a
 * prefix read of a few keys, never a scan of the whole book.
 *
 * `LOGIN_FAIL_*` — the login door counts refusals per email hash, existing or
 * not (so the counter is not an email oracle either), AND per caller address
 * (COMPTES-PORTE-1: the router hands the book the caller's key), and answers
 * the SAME 429 once the count is reached inside the window, BEFORE the PBKDF2
 * work: a flood is refused cheaply, on the singleton every reseller shares.
 * Counted per email and caller together, one caller still gets ten guesses at
 * her password, and his failures never refuse her right password from her
 * own address. The count resets on a successful login from that address and
 * after the window. The router's per-address login budget stands in front.
 */
export const SESSION_IDLE_MS = 90 * 24 * 60 * 60 * 1000;
/** `lastSeenAt` is rewritten at most this often — one storage write per hour
 *  of use, not per request. Bounded by a quarter of the idle life so a short
 *  test life still observes the touch. */
export const SESSION_TOUCH_MS = 60 * 60 * 1000;
export const LOGIN_FAIL_LIMIT = 10;
export const LOGIN_FAIL_WINDOW_MS = 15 * 60 * 1000;

/**
 * ═══ TWO BOUNDS ON ACCOUNTS NOBODY ADMITTED (the founder, 2026-12-09) ═══
 *
 * A HUNDRED NEW ACCOUNTS A UTC DAY, every caller together: the sign-up reads
 * the day's count before its password work and again before its write, and
 * the count is written in the same put as the account. Past it the door
 * answers `429 too_many_signups_today` until the next UTC day.
 *
 * AN ACCOUNT NEVER ADMITTED IS ERASED thirty days after her sign-up or after
 * the founder's last code for her, whichever is later (`effaceApres`, indexed
 * under `attente:` in time order). The book's own alarm runs on that day, so
 * no sign-up or code is needed; each sign-up and each code also sweeps. A
 * sweep takes up to fifty due keys; an account goes only if it is still pending and its time is
 * the one its key names. With it go her e-mail, her sessions and their index;
 * her history rows stay, and none is written (the canon `by` list has no word
 * for it). An admitted account is never erased. Records from before this rule
 * carry no time: each sign-up reads fifty account records from a cycling
 * cursor and gives a pending one now + thirty days — its last code's time is
 * not known, so the latest it can be.
 */
export const INSCRIPTIONS_PAR_JOUR = 100;
export const DELAI_EFFACEMENT_MS = 30 * 24 * 60 * 60 * 1000;
/** What each sweep and the backfill read at a time. */
const LOT = 50;

/** MOT-DE-PASSE-OUBLIE-1 — how long the founder's code for a forgotten
 *  password works: a day, as the buyer's (the founder, 2026-09-24). */
export const RECUPERATION_VIE_MS = 24 * 60 * 60 * 1000;

interface SessionRow {
  readonly accountId: string;
  readonly issuedAt: string;
  readonly lastSeenAt: string;
}

interface LoginFailures {
  readonly n: number;
  readonly depuis: string;
}

/**
 * The idle life this object applies. `SESSION_IDLE_MS` in the env may only
 * SHORTEN it (the `FEED_FANOUT_MAX` idiom: a knob for the seam test, never a
 * way to lengthen a life past the constant); unset, malformed or larger reads
 * as the constant. Nothing in wrangler.toml sets it.
 */
export function idleMsDe(env: { SESSION_IDLE_MS?: string }): number {
  const raw = Number(env.SESSION_IDLE_MS);
  if (!Number.isInteger(raw) || raw < 1) return SESSION_IDLE_MS;
  return Math.min(raw, SESSION_IDLE_MS);
}

export interface AccountRecord {
  readonly accountId: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string;
  /**
   * RAYONS-REVENDEUR-1 (founder order 2026-08-23) — the up-to-five product
   * categories she chose to resell AT SIGNUP. Wire values verbatim (boutik's
   * French labels / the canon ids), her Opportunités screen filters on them.
   * ABSENT on every account that predates the slice — absent means « no
   * choice », which the app renders as « everything », the pre-slice screen.
   */
  readonly categories?: readonly string[];
  readonly state: ResellerAccessState;
  readonly createdAt: string;
  readonly passwordSaltHex: string;
  readonly passwordHashHex: string;
  /** SESSION-VIE-1 (F-32) — the PBKDF2 count THIS hash was derived with, so
   *  the constant can be raised at a later rotation while every older record
   *  still verifies with its own. Absent on pre-slice records = the constant
   *  as it stood then (60 000). */
  readonly passwordIterations?: number;
  /** While never admitted: when the book erases her (see INSCRIPTIONS_PAR_JOUR's
   *  note). Absent on a record from before the rule until the backfill reaches it. */
  readonly effaceApres?: string;
  /** SHA-256 of the one-time admission code, present only while one is live. */
  readonly accessCodeHash?: string;
  /** CODE-REVU (founder ruling 2026-08-09, all code desks): the plaintext,
   *  kept ONLY while the code is unconsumed so the founder can reread it —
   *  stripped in the same write that spends the hash. Founder-read only:
   *  `toView` never carries it. */
  readonly accessCode?: string;
  /** MOT-DE-PASSE-OUBLIE-1 — the founder's one-time code for a forgotten
   *  password, as SHA-256 only, and when it stops working. Absent when none is live. */
  readonly recoveryHash?: string;
  readonly recoveryExpiresAt?: string;
}

/** The roster row the console reads — NEVER the record itself: no salt, no
 *  hash, no code hash crosses even the founder's wire. */
export interface AccountView {
  readonly accountId: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string;
  /** RAYONS-REVENDEUR-1 — her chosen rayons, on the founder's roster row. */
  readonly categories?: readonly string[];
  readonly state: ResellerAccessState;
  readonly createdAt: string;
  /** TRUE while an unconsumed admission code exists for this account. */
  readonly accessCodePending: boolean;
  /** CODE-REVU: « Voir le code » can answer — false for pre-ruling codes. */
  readonly accessCodeRevelable: boolean;
}

function toView(a: AccountRecord): AccountView {
  return {
    accountId: a.accountId,
    name: a.name,
    email: a.email,
    phone: a.phone,
    ...(a.categories !== undefined ? { categories: a.categories } : {}),
    state: a.state,
    createdAt: a.createdAt,
    accessCodePending: a.accessCodeHash !== undefined,
    accessCodeRevelable: a.accessCode !== undefined,
  };
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * PBKDF2-HAUSSE-1 (founder, 2026-09-11: « go for … the PBKDF2 raise »). 100 000
 * is the Workers Free plan's documented ceiling for PBKDF2 iterations — a
 * platform fact from the runtime's docs, which the LOCAL workerd does not
 * enforce (it derives at 600 000 without complaint), so only the LIVE runtime
 * can prove the count is accepted: the deploy smoke asks `/health?pbkdf2=1`,
 * which derives once at this count, BEFORE any reseller's login can meet a
 * refusal. OWASP's 600 000 (AUDIT-SHOP-2 F-32) stays out of reach on this
 * plan. The count rides each record, so the next raise is again one line plus
 * the smoke.
 *
 * RECORDS DERIVED AT AN OLDER COUNT ARE LIFTED AT THEIR NEXT LOGIN: the
 * password is in hand at that moment and nowhere else, so the book re-derives
 * it at the current count with a fresh salt and stores the new hash in the
 * same commit as the session — nobody is asked to reset anything, and a record
 * that never logs in again simply keeps verifying at its own count.
 */
export const PBKDF2_ITERATIONS = 100_000;
/** What a record with no `passwordIterations` was derived with — the constant
 *  as it stood before SESSION-VIE-1 wrote the count onto each record. Verifying
 *  such a record at the raised count would refuse every one of them. */
const PBKDF2_ITERATIONS_HERITEES = 60_000;

export async function derivePassword(password: string, saltHex: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const salt = new Uint8Array(saltHex.match(/../g)!.map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * PBKDF2-HAUSSE-1 — the deploy smoke's probe: it derives over fixed bytes
 * FIRST at the inherited count, THEN at the current one — the exact work of
 * the heaviest path the raise creates, a LIFTING LOGIN (verify at 60 000,
 * re-derive at 100 000, one invocation), which is what every pre-raise
 * reseller's first login costs. So the LIVE runtime answers for the worst
 * case, not the light one, before any reseller meets a refusal (verifier,
 * MAJOR 2). The second digest's first bytes ride the answer and are pinned by
 * test: a probe that skipped a derivation could not produce them. Nothing
 * secret is derived or revealed.
 */
export interface SondePbkdf2 {
  readonly iterations: number;
  readonly ok: boolean;
  readonly digest?: string;
  readonly error?: string;
}
export const SONDE_PBKDF2_SEL_HEX = '00112233445566778899aabbccddeeff';
export async function sondePbkdf2(): Promise<SondePbkdf2> {
  try {
    await derivePassword('sonde-pbkdf2', SONDE_PBKDF2_SEL_HEX, PBKDF2_ITERATIONS_HERITEES);
    const digest = await derivePassword('sonde-pbkdf2', SONDE_PBKDF2_SEL_HEX);
    return { iterations: PBKDF2_ITERATIONS, ok: true, digest: digest.slice(0, 16) };
  } catch (e) {
    return { iterations: PBKDF2_ITERATIONS, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** The salt a refused login derives against when there is no account to
 *  prove, so an unknown e-mail costs the same derivation as a wrong password.
 *  The same fixed salt the buyer's own accounts use, copied. */
const SEL_FACTICE = '5a17fac71ce0000000000000a55e7b1e';

/** The two rows that make a session revocable by id: the row itself and its
 *  entry under the account's index. */
function lignesSession(accountId: string, hash: string): Record<string, unknown> {
  const now = new Date().toISOString();
  const row: SessionRow = { accountId, issuedAt: now, lastSeenAt: now };
  return {
    [`${SESSION_PREFIX}${hash}`]: row,
    [`${SESSION_INDEX_PREFIX}${accountId}:${hash}`]: now,
  };
}

/** A code he gave her — admission (SPA) or forgotten password (SPM) — as she
 *  heard it over the phone (the buyer book's own reading, copied): any case,
 *  any spaces or dashes, with or without its prefix, read back to the one
 *  written form, or `''` when it cannot be one. */
function lireCode(prefixe: 'SPA' | 'SPM', v: unknown): string {
  if (typeof v !== 'string') return '';
  const net = v.toUpperCase().replace(/[^A-Z2-7]/g, '');
  const corps = net.length === 19 && net.startsWith(prefixe) ? net.slice(3) : net;
  if (corps.length !== 16) return '';
  return `${prefixe}-${corps.slice(0, 4)}-${corps.slice(4, 8)}-${corps.slice(8, 12)}-${corps.slice(12)}`;
}

/** The day's sign-up count, keyed by its UTC date. */
const cleDuJour = (iso: string): string => `${INSCRIPTIONS_PREFIX}${iso.slice(0, 10)}`;

/** Constant-time hex compare — a mismatch costs the same as a match. */
export function egaleConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Base32 over CSPRNG, with its own prefix so one look says which door a code
 *  opens (SPA- admission · SPS- session · SPM- forgotten password; the old
 *  SP- feed codes are retired, CODES-RETIRES-1). */
export function mintToken(prefix: string): string {
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bytes = crypto.getRandomValues(new Uint8Array(10)); // 80 bits
  let bits = 0;
  let acc = 0;
  let out = '';
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(acc >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return `${prefix}-${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}-${out.slice(12, 16)}`;
}

export const MAX_FIELD = 191;

export function champ(v: unknown, max = MAX_FIELD): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t === '' || t.length > max ? null : t;
}

/**
 * ACCES-ARME-2 (a2b phase 2, founder « Seated » 2026-09-05) DELETED the a1
 * pilot ceiling that stood here (RESELLER-PILOTE-1: one seat, `plafond_pilote`
 * at the mint and at the door, `RESELLER_ADMISSION_CEILING`). The ceiling
 * existed because storefront writes rode ONE shared key that could not tell
 * one reseller from another; every write is now her session with ownership
 * and the key is gone, so the book seats every account the founder admits.
 */
export class ResellerAccountsDO {
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: { readonly SESSION_IDLE_MS?: string } = {},
  ) {}

  private async compte(accountId: string): Promise<AccountRecord | undefined> {
    return this.state.storage.get<AccountRecord>(`${ACCOUNT_PREFIX}${accountId}`);
  }

  /** One guess at a counted door: the counter is read and written with no
   *  other await between them, before any derivation; the caller deletes the
   *  key on success. `false` once ten refusals stand inside the quarter hour.
   *  Every call also sweeps up to fifty expired counters. (The login door
   *  keeps its own inline count.) */
  private async essai(cle: string): Promise<boolean> {
    const nowMs = Date.now();
    const echecs = await this.state.storage.get<LoginFailures>(cle);
    const dansLaFenetre = echecs !== undefined && nowMs - Date.parse(echecs.depuis) < LOGIN_FAIL_WINDOW_MS;
    if (dansLaFenetre && echecs.n >= LOGIN_FAIL_LIMIT) return false;
    await this.state.storage.put(cle, {
      n: dansLaFenetre ? echecs.n + 1 : 1,
      depuis: dansLaFenetre ? echecs.depuis : new Date(nowMs).toISOString(),
    } satisfies LoginFailures);
    const anciens = await this.state.storage.list<LoginFailures>({ prefix: ECHECS_PREFIX, limit: 50 });
    const expires = [...anciens].filter(([, v]) => nowMs - Date.parse(v.depuis) >= LOGIN_FAIL_WINDOW_MS).map(([k]) => k);
    if (expires.length > 0) await this.state.storage.delete(expires);
    return true;
  }

  /** SESSION-VIE-1 — mint a session and the two rows that make it revocable
   *  by id (`lignesSession`). Returned as the keys to write, so a login lands
   *  them in the SAME put as a lifted hash; signup mints its own before the
   *  e-mail is read again, and writes them with the account. */
  private async minterSession(accountId: string): Promise<{ session: string; ecritures: Record<string, unknown> }> {
    const session = mintToken('SPS');
    return { session, ecritures: lignesSession(accountId, await sha256Hex(session)) };
  }

  /** Delete one session by hash — the row and its index entry. Idempotent. */
  private async effacerSession(hash: string, accountId: string): Promise<void> {
    await this.state.storage.delete([`${SESSION_PREFIX}${hash}`, `${SESSION_INDEX_PREFIX}${accountId}:${hash}`]);
  }

  /** Every session of the account EXCEPT the one presented — how a password
   *  change cuts off every other phone while the one in her hand stays in.
   *  Two reads: the account's own index (every session minted or adopted
   *  since this slice), AND the bare pre-slice rows (`session:{hash} →
   *  accountId`, verifier finding): a row minted before the deploy has no
   *  index entry until the phone holding it is next USED, and the phone that
   *  was lost is exactly the one that is not — so the cut must walk the row
   *  prefix for its bare rows. A scan only legacy rows keep alive: each is
   *  either adopted (indexed) or swept at its next presentation. */
  private async effacerAutresSessions(accountId: string, sauf: string): Promise<number> {
    const index = await this.state.storage.list<string>({ prefix: `${SESSION_INDEX_PREFIX}${accountId}:` });
    const cles = new Set<string>();
    for (const cle of index.keys()) {
      const hash = cle.slice(`${SESSION_INDEX_PREFIX}${accountId}:`.length);
      if (hash === sauf) continue;
      cles.add(`${SESSION_PREFIX}${hash}`);
      cles.add(cle);
    }
    const lignes = await this.state.storage.list<SessionRow | string>({ prefix: SESSION_PREFIX });
    for (const [cle, valeur] of lignes) {
      if (typeof valeur === 'string' && valeur === accountId && cle !== `${SESSION_PREFIX}${sauf}`) cles.add(cle);
    }
    const liste = [...cles];
    // a delete takes at most 128 keys, and she may be signed in on many phones
    for (let i = 0; i < liste.length; i += 128) await this.state.storage.delete(liste.slice(i, i + 128));
    return cles.size;
  }

  /** Every failure count that is hers: her login's, from any address, and her
   *  password change's. */
  private async effacerEchecs(accountId: string, emailHash: string): Promise<void> {
    const comptes = await this.state.storage.list({ prefix: `${ECHECS_PREFIX}${emailHash}:` });
    const cles = [`${ECHECS_PREFIX}mdp:${accountId}`, ...comptes.keys()];
    for (let i = 0; i < cles.length; i += 128) await this.state.storage.delete(cles.slice(i, i + 128));
  }

  /** The audit trail IS the canon event payload, parsed before it is written —
   *  the founder-approved four fields and nothing else can land here. */
  private async consigner(accountId: string, state: ResellerAccessState, by: ResellerAccessActor): Promise<string> {
    const at = new Date().toISOString();
    const row = ResellerAccessChangeSchema.parse({ accountId, state, at, by });
    await this.state.storage.put(`${AUDIT_PREFIX}${accountId}:${at}`, row);
    return at;
  }

  /** Mint an UNUSED rs-{4 digits}. The book is the uniqueness lock. The 10 000
   *  ceiling is a pilot ceiling, journalled; refusal beats a silent collision. */
  private async minterId(): Promise<string | null> {
    for (let i = 0; i < 40; i += 1) {
      const n = crypto.getRandomValues(new Uint32Array(1))[0]! % 10_000;
      const id = `rs-${String(n).padStart(4, '0')}`;
      if ((await this.compte(id)) === undefined) return id;
    }
    return null;
  }

  /**
   * Up to fifty due `attente:` keys (they sort by time). An account goes only
   * if it is STILL pending and its time is the one its key names — a later
   * code moved it, an admission ended it, and then only the stale key goes.
   * With her go her e-mail, her sessions and their index, and the bare rows
   * from before SESSION-VIE-1 (an id is drawn again once freed, and must
   * never open with an old token). Her history rows stay. The e-mail's key
   * needs a digest — a non-storage await — so the digests come first and each
   * account is read AGAIN after them, with only storage awaits from that read
   * to the delete. Her record and her erase key go last, in one delete, after
   * everything else of hers: a run that stops between two deletes leaves
   * every account it did not finish still keyed for the next run.
   */
  private async effacerEnAttente(): Promise<void> {
    const maintenant = new Date().toISOString();
    const dus: { cle: string; accountId: string; effaceApres: string }[] = [];
    for (const [cle, accountId] of await this.state.storage.list<string>({ prefix: ATTENTE_PREFIX, limit: LOT })) {
      const effaceApres = cle.slice(ATTENTE_PREFIX.length, cle.length - accountId.length - 1);
      if (effaceApres > maintenant) break;
      dus.push({ cle, accountId, effaceApres });
    }
    if (dus.length === 0) return;
    const courriels = new Map<string, { email: string; cle: string }>();
    for (const d of dus) {
      const r = await this.compte(d.accountId);
      if (r !== undefined) courriels.set(d.accountId, { email: r.email, cle: `${EMAIL_PREFIX}${await sha256Hex(r.email)}` });
    }
    const effacer: string[] = [];
    const derniers: string[] = [];
    const effaces = new Set<string>();
    for (const d of dus) {
      const r = await this.compte(d.accountId);
      const courriel = courriels.get(d.accountId);
      if (r === undefined || r.state !== 'pending_access' || r.effaceApres !== d.effaceApres || courriel?.email !== r.email) continue;
      derniers.push(`${ACCOUNT_PREFIX}${d.accountId}`);
      if ((await this.state.storage.get(courriel.cle)) === d.accountId) effacer.push(courriel.cle);
      const index = `${SESSION_INDEX_PREFIX}${d.accountId}:`;
      for (const cle of (await this.state.storage.list({ prefix: index })).keys()) effacer.push(cle, `${SESSION_PREFIX}${cle.slice(index.length)}`);
      effaces.add(d.accountId);
    }
    if (effaces.size > 0) {
      for (const [cle, valeur] of await this.state.storage.list<SessionRow | string>({ prefix: SESSION_PREFIX })) {
        if (typeof valeur === 'string' && effaces.has(valeur)) effacer.push(cle);
      }
    }
    // a delete takes at most 128 keys; the records and the erase keys (fifty
    // of each at most) go together in the last one
    for (let i = 0; i < effacer.length; i += 128) await this.state.storage.delete(effacer.slice(i, i + 128));
    await this.state.storage.delete([...derniers, ...dus.map((d) => d.cle)]);
  }

  /** The backfill: fifty `account:` records from a cursor that cycles; a
   *  pending one with no time gets now + thirty days, and its key. */
  private async remplirAttente(): Promise<void> {
    const curseur = await this.state.storage.get<string>(CURSEUR_ATTENTE);
    const lot = await this.state.storage.list<AccountRecord>({ prefix: ACCOUNT_PREFIX, limit: LOT, ...(curseur !== undefined ? { startAfter: curseur } : {}) });
    const effaceApres = new Date(Date.now() + DELAI_EFFACEMENT_MS).toISOString();
    const ecritures: Record<string, unknown> = {};
    for (const [cle, r] of lot) {
      if (r.state !== 'pending_access' || r.effaceApres !== undefined) continue;
      ecritures[cle] = { ...r, effaceApres } satisfies AccountRecord;
      ecritures[`${ATTENTE_PREFIX}${effaceApres}:${r.accountId}`] = r.accountId;
    }
    const dernier = [...lot.keys()].at(-1);
    if (lot.size === LOT && dernier !== undefined) ecritures[CURSEUR_ATTENTE] = dernier;
    if (Object.keys(ecritures).length > 0) await this.state.storage.put(ecritures);
    if (lot.size < LOT && curseur !== undefined) await this.state.storage.delete(CURSEUR_ATTENTE);
  }

  /** The days before today, fifty at a time (the keys sort by date). */
  private async balayerJours(aujourdhui: string): Promise<void> {
    const passes = [...(await this.state.storage.list({ prefix: INSCRIPTIONS_PREFIX, limit: LOT })).keys()].filter((k) => k < aujourdhui);
    if (passes.length > 0) await this.state.storage.delete(passes);
  }

  /**
   * The book's one alarm, only ever moved EARLIER: an alarm already waiting
   * sooner (a sweep or backfill that must go on now) is never pushed back by
   * a later wish. The wish is now while the backfill is mid-pass, else the
   * first `attente:` time — already past when a full sweep left due keys, so
   * the alarm runs again at once. Nothing waiting, nothing set; nothing in
   * this book ever clears an alarm.
   */
  private async armer(bientot: boolean): Promise<void> {
    let quand: number | undefined;
    if (bientot) quand = Date.now();
    else {
      for (const [cle, accountId] of await this.state.storage.list<string>({ prefix: ATTENTE_PREFIX, limit: 1 })) {
        quand = Date.parse(cle.slice(ATTENTE_PREFIX.length, cle.length - accountId.length - 1));
      }
    }
    if (quand === undefined) return;
    const actuelle = await this.state.storage.getAlarm();
    if (actuelle === null || quand < actuelle) await this.state.storage.setAlarm(quand);
  }

  /**
   * The erase on its day, with no sign-up or code needed: the same sweep and
   * backfill the doors run, then the alarm again for what is left.
   *
   * ON A ROLLBACK the older release's class has no alarm(). When an alarm
   * this release set comes due under it, the runtime does not run it: the
   * workerd binary here (1.20260708.1) carries « Attempted to run a scheduled
   * alarm without a handler, did you remember to export an alarm() function? »,
   * and under Miniflare 4.20260708.1 that line was logged once, the alarm was
   * cleared (getAlarm() then null), every stored row was left as it was, and
   * it did not run again in the 28 s watched. How many times Cloudflare's own
   * scheduler retries a failing alarm is not in the sources here. Nothing is
   * lost either way: the alarm carries no fact — every erase time is in the
   * `attente:` keys — and under this release the next sign-up or code arms it
   * again.
   */
  async alarm(): Promise<void> {
    await this.effacerEnAttente();
    await this.remplirAttente();
    await this.armer((await this.state.storage.get<string>(CURSEUR_ATTENTE)) !== undefined);
  }

  async fetch(request: Request): Promise<Response> {
    if (estRestauration(request)) return restauration(request, this.state);
    const { pathname } = new URL(request.url);

    /* ── PUBLIC (routed through index.ts without a key, like checkout) ────── */

    if (request.method === 'POST' && pathname === '/signup') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (body === null) return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      for (const key of Object.keys(body)) {
        if (!['name', 'email', 'phone', 'password', 'categories'].includes(key)) {
          return Response.json({ ok: false, reason: 'unknown_field', field: key }, { status: 400 });
        }
      }
      const name = champ(body['name'], 120);
      const email = champ(body['email'])?.toLowerCase() ?? null;
      const phone = champ(body['phone'], 32);
      const password = typeof body['password'] === 'string' ? body['password'] : '';
      if (name === null) return Response.json({ ok: false, reason: 'bad_field', field: 'name' }, { status: 400 });
      if (email === null || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return Response.json({ ok: false, reason: 'bad_field', field: 'email' }, { status: 400 });
      }
      if (phone === null || phone.replace(/\D/g, '').length < 8) {
        return Response.json({ ok: false, reason: 'bad_field', field: 'phone' }, { status: 400 });
      }
      if (password.length < 8 || password.length > MAX_FIELD) {
        return Response.json({ ok: false, reason: 'bad_field', field: 'password' }, { status: 400 });
      }
      /**
       * RAYONS-REVENDEUR-1 — up to FIVE categories, OPTIONAL. Values are the
       * browse wire's own (boutik's French labels / canon ids), bounded and
       * deduped after trim; anything that is not a well-shaped small list of
       * short strings refuses BY NAME, like every field above. `[]` and
       * absent are the same « no choice ».
       */
      const rawCats = body['categories'];
      let categories: readonly string[] | undefined;
      if (rawCats !== undefined) {
        if (!Array.isArray(rawCats) || rawCats.length > 5) {
          return Response.json({ ok: false, reason: 'bad_field', field: 'categories' }, { status: 400 });
        }
        const nettoyees: string[] = [];
        for (const c of rawCats) {
          const v = champ(c, 64);
          if (v === null) return Response.json({ ok: false, reason: 'bad_field', field: 'categories' }, { status: 400 });
          if (!nettoyees.includes(v)) nettoyees.push(v);
        }
        categories = nettoyees.length > 0 ? nettoyees : undefined;
      }

      // Accounts past their time go first, so an e-mail whose account is due
      // is free for this very sign-up; then fifty records of the backfill.
      await this.effacerEnAttente();
      await this.remplirAttente();
      await this.armer(false);

      const emailKey = `${EMAIL_PREFIX}${await sha256Hex(email)}`;
      // Named, not an oracle problem: signup is where « this email already
      // has an account » is the USEFUL answer (login is where we stay mute).
      const prise = () => Response.json({ ok: false, reason: 'email_taken' }, { status: 409 });
      if ((await this.state.storage.get(emailKey)) !== undefined) return prise();
      // A full day is refused here, before any password work is spent on it.
      const complet = () => Response.json({ ok: false, reason: 'too_many_signups_today' }, { status: 429 });
      if (((await this.state.storage.get<number>(cleDuJour(new Date().toISOString()))) ?? 0) >= INSCRIPTIONS_PAR_JOUR) return complet();

      // ONE E-MAIL, ONE ACCOUNT, and one seat of the day's hundred, even if the
      // runtime pauses inside the password work: every non-storage await (the
      // derivation, the session's digest) runs FIRST; the e-mail and the day's
      // count are then READ AGAIN, the id minted and the account written with
      // only storage awaits between them — which the object's input gate
      // serialises, so a second sign-up reads the first one's rows.
      const saltHex = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
      const passwordHashHex = await derivePassword(password, saltHex);
      const session = mintToken('SPS');
      const hashSession = await sha256Hex(session);
      if ((await this.state.storage.get(emailKey)) !== undefined) return prise();
      const createdAt = new Date().toISOString();
      const cleJour = cleDuJour(createdAt);
      const duJour = (await this.state.storage.get<number>(cleJour)) ?? 0;
      if (duJour >= INSCRIPTIONS_PAR_JOUR) return complet();

      const accountId = await this.minterId();
      if (accountId === null) return Response.json({ ok: false, reason: 'ids_exhausted' }, { status: 503 });
      const effaceApres = new Date(Date.parse(createdAt) + DELAI_EFFACEMENT_MS).toISOString();
      const record: AccountRecord = {
        accountId, name, email, phone, ...(categories !== undefined ? { categories } : {}), state: 'pending_access', createdAt, passwordSaltHex: saltHex, passwordHashHex, passwordIterations: PBKDF2_ITERATIONS, effaceApres,
      };
      await this.state.storage.put({
        [`${ACCOUNT_PREFIX}${accountId}`]: record,
        [emailKey]: accountId,
        ...lignesSession(accountId, hashSession),
        [cleJour]: duJour + 1,
        [`${ATTENTE_PREFIX}${effaceApres}:${accountId}`]: accountId,
      });
      await this.consigner(accountId, 'pending_access', 'signup');
      await this.balayerJours(cleJour);
      await this.armer(false);
      // The session exists BEFORE admission so the admission call can prove
      // which account it is for; every other read refuses on the state.
      return Response.json({ ok: true, accountId, name, ...(categories !== undefined ? { categories } : {}), state: 'pending_access', session });
    }

    if (request.method === 'POST' && pathname === '/login') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      const email = champ(body?.['email'])?.toLowerCase() ?? null;
      const password = typeof body?.['password'] === 'string' ? body['password'] : '';
      // ONE refusal for every wrong way in — an unknown email and a wrong
      // password are indistinguishable, so the door is not an email oracle.
      if (email === null || password === '') {
        return Response.json({ ok: false, reason: 'bad_credentials' }, { status: 401 });
      }
      // SESSION-VIE-1 — the refusal counter, keyed on the email's hash whether
      // or not that email has an account, read BEFORE any password work.
      // COUNT FIRST, PROVE AFTER (verifier finding): the attempt is written as
      // a failure right after the read — only storage awaits between the two,
      // which the object's input gate serialises — and the row is DELETED on
      // success. Written after the PBKDF2 (a non-storage await) two concurrent
      // wrong tries both read nine and both wrote ten; the limit was « about
      // ten ». Now it is ten.
      const emailHash = await sha256Hex(email);
      // COMPTES-PORTE-1 — per email AND caller: both hashes are taken before
      // the count is read, so only storage awaits sit between read and write.
      const cleEchecs = `${ECHECS_PREFIX}${emailHash}:${await sha256Hex(request.headers.get(ENTETE_APPELANT) ?? CLE_SANS_ADRESSE)}`;
      const nowMs = Date.now();
      const echecs = await this.state.storage.get<LoginFailures>(cleEchecs);
      const dansLaFenetre = echecs !== undefined && nowMs - Date.parse(echecs.depuis) < LOGIN_FAIL_WINDOW_MS;
      if (dansLaFenetre && echecs.n >= LOGIN_FAIL_LIMIT) {
        return Response.json({ ok: false, reason: 'too_many_attempts' }, { status: 429 });
      }
      await this.state.storage.put(cleEchecs, {
        n: echecs !== undefined && dansLaFenetre ? echecs.n + 1 : 1,
        depuis: echecs !== undefined && dansLaFenetre ? echecs.depuis : new Date(nowMs).toISOString(),
      } satisfies LoginFailures);
      // The counters of a flood on invented addresses would otherwise stand
      // for ever (verifier finding): every login sweeps up to fifty expired
      // ones, so the table holds about one window of attempts, never a year.
      const anciens = await this.state.storage.list<LoginFailures>({ prefix: ECHECS_PREFIX, limit: 50 });
      const expires = [...anciens].filter(([, v]) => nowMs - Date.parse(v.depuis) >= LOGIN_FAIL_WINDOW_MS).map(([k]) => k);
      if (expires.length > 0) await this.state.storage.delete(expires);
      // ONE refusal for every wrong way in — an unknown email and a wrong
      // password are indistinguishable, so the door is not an email oracle;
      // both count the same against the same key.
      const refuse = () => Response.json({ ok: false, reason: 'bad_credentials' }, { status: 401 });
      const accountId = await this.state.storage.get<string>(`${EMAIL_PREFIX}${emailHash}`);
      const record = accountId === undefined ? undefined : await this.compte(accountId);
      if (accountId === undefined || record === undefined) {
        // The same password work as a wrong password (the buyer book's own
        // way), so how long a refusal takes never says the e-mail is known.
        await derivePassword(password, SEL_FACTICE);
        return refuse();
      }
      const iterations = record.passwordIterations ?? PBKDF2_ITERATIONS_HERITEES;
      const derived = await derivePassword(password, record.passwordSaltHex, iterations);
      if (!egaleConstante(derived, record.passwordHashHex)) return refuse();
      const { session, ecritures } = await this.minterSession(accountId);
      // PBKDF2-HAUSSE-1 — an older hash is lifted NOW, while the password is
      // in hand: a fresh salt, the current count, one commit with the session.
      let leve: { passwordSaltHex: string; passwordHashHex: string; passwordIterations: number } | null = null;
      if (iterations < PBKDF2_ITERATIONS) {
        const saltHex = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
        leve = { passwordSaltHex: saltHex, passwordHashHex: await derivePassword(password, saltHex), passwordIterations: PBKDF2_ITERATIONS };
      }
      // The derivations are non-storage awaits, so another request on this
      // account may have landed since the record was read: it is READ AGAIN (a
      // gated storage read), and she is let in only if the hash just verified
      // is still the hash on it. A password change ends every other session,
      // one still being opened included; a new name or number is kept.
      const frais = await this.compte(accountId);
      if (frais === undefined || frais.passwordHashHex !== record.passwordHashHex) return refuse();
      if (leve !== null) ecritures[`${ACCOUNT_PREFIX}${accountId}`] = { ...frais, ...leve } satisfies AccountRecord;
      await this.state.storage.put(ecritures);
      await this.state.storage.delete(cleEchecs);
      return Response.json({ ok: true, accountId, name: record.name, ...(record.categories !== undefined ? { categories: record.categories } : {}), state: record.state, session });
    }

    /**
     * ═══ MOT-DE-PASSE-OUBLIE-1 — HER WAY BACK IN ═══
     *
     * The code the founder gave her by calling the number on her account,
     * with her e-mail and a new password: every session she had ends, the old
     * password dies, the code is spent, and a new session opens as at login.
     * Unlike the buyer's recovery nothing starts clean: he admitted this
     * account and called its own number, so her shop, her name, her rayons
     * and her state stay. A paused account stays paused.
     */
    if (request.method === 'POST' && pathname === '/recover') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      for (const key of Object.keys(body)) {
        if (!['email', 'code', 'newPassword'].includes(key)) {
          return Response.json({ ok: false, reason: 'unknown_field', field: key }, { status: 400 });
        }
      }
      const nouveau = typeof body['newPassword'] === 'string' ? body['newPassword'] : '';
      if (nouveau.length < 8 || nouveau.length > MAX_FIELD) {
        return Response.json({ ok: false, reason: 'bad_field', field: 'newPassword' }, { status: 400 });
      }
      // ONE refusal for an unknown e-mail, a wrong code and a spent or expired
      // one. Nothing is counted ahead of the code, so a code he gave her always
      // opens: it is a one-time value of 80 bits, and the login's per-address
      // budget stands in front of this door.
      const refuse = () => Response.json({ ok: false, reason: 'bad_code' }, { status: 401 });
      const email = champ(body['email'])?.toLowerCase() ?? null;
      const code = lireCode('SPM', body['code']);
      if (email === null || code === '') return refuse();
      // Every hash and derivation comes first, for an unknown e-mail too, so
      // from the record's read to the code being spent only storage awaits
      // stand: one code opens once, and a pause that landed meanwhile is seen.
      const presente = await sha256Hex(code);
      const emailHash = await sha256Hex(email);
      const saltHex = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
      const passwordHashHex = await derivePassword(nouveau, saltHex);
      const session = mintToken('SPS');
      const hashSession = await sha256Hex(session);
      const accountId = await this.state.storage.get<string>(`${EMAIL_PREFIX}${emailHash}`);
      const record = accountId === undefined ? undefined : await this.compte(accountId);
      if (
        record?.recoveryHash === undefined ||
        record.recoveryExpiresAt === undefined ||
        Date.parse(record.recoveryExpiresAt) <= Date.now() ||
        !egaleConstante(presente, record.recoveryHash)
      ) {
        return refuse();
      }
      // Her sessions end and her failure counts go BEFORE the code is spent, in
      // one write with the new password and session: a recovery that stops
      // half-way leaves the code good for another try.
      await this.effacerAutresSessions(record.accountId, '');
      await this.effacerEchecs(record.accountId, emailHash);
      const { recoveryHash: _spent, recoveryExpiresAt: _fin, ...reste } = record;
      await this.state.storage.put({
        [`${ACCOUNT_PREFIX}${record.accountId}`]: { ...reste, passwordSaltHex: saltHex, passwordHashHex, passwordIterations: PBKDF2_ITERATIONS } satisfies AccountRecord,
        ...lignesSession(record.accountId, hashSession),
      });
      return Response.json({ ok: true, accountId: record.accountId, name: record.name, ...(record.categories !== undefined ? { categories: record.categories } : {}), state: record.state, session });
    }

    /** SESSION-VIE-1 — her own way out. The row and its index entry go; an
     *  unknown or already-gone session answers the same `ok` (idempotent, and
     *  never an existence oracle). */
    if (request.method === 'POST' && pathname === '/logout') {
      const body = (await request.json().catch(() => null)) as { session?: unknown } | null;
      const presented = body?.session;
      if (typeof presented === 'string' && presented !== '') {
        const hash = await sha256Hex(presented);
        const row = await this.state.storage.get<SessionRow | string>(`${SESSION_PREFIX}${hash}`);
        if (row !== undefined) {
          await this.effacerSession(hash, typeof row === 'string' ? row : row.accountId);
        }
      }
      return Response.json({ ok: true });
    }

    /** WHO AM I — the app's gate read. Bearer session in the body (the router
     *  passes it through; a DO fetch has no ambient auth). */
    if (request.method === 'POST' && pathname === '/session') {
      const body = (await request.json().catch(() => null)) as { session?: unknown } | null;
      const resolue = await this.resoudreSession(body?.session);
      if (resolue === null) return Response.json({ ok: false, reason: 'no_session' }, { status: 401 });
      const { record } = resolue;
      return Response.json({ ok: true, accountId: record.accountId, name: record.name, ...(record.categories !== undefined ? { categories: record.categories } : {}), state: record.state });
    }

    /** ADMISSION — her one-time code, against HER account, exactly once. */
    if (request.method === 'POST' && pathname === '/admission') {
      const body = (await request.json().catch(() => null)) as { session?: unknown; code?: unknown } | null;
      const resolue = await this.resoudreSession(body?.session);
      if (resolue === null) return Response.json({ ok: false, reason: 'no_session' }, { status: 401 });
      const { record } = resolue;
      if (record.state === 'active') return Response.json({ ok: true, state: 'active', deja: true });
      if (record.state === 'paused') {
        // A paused account does not re-admit itself with an old code — the
        // founder's cut-off outranks every credential she holds.
        return Response.json({ ok: false, reason: 'access_paused' }, { status: 403 });
      }
      const code = lireCode('SPA', body?.code);
      const presente = code === '' ? null : await sha256Hex(code);
      // ONE CODE, ONE ADMISSION, even if the runtime pauses inside the digest:
      // the account is READ AGAIN after it, so from this read to the seating
      // write the only awaits are storage's own, which the object's input gate
      // serialises. A twin admission that landed meanwhile is seen here, and
      // so is a code the founder minted again or a pause he set.
      const frais = await this.compte(record.accountId);
      if (frais?.state === 'active') return Response.json({ ok: true, state: 'active', deja: true });
      if (frais?.state === 'paused') return Response.json({ ok: false, reason: 'access_paused' }, { status: 403 });
      if (presente === null || frais?.accessCodeHash === undefined) {
        return Response.json({ ok: false, reason: 'code_refused' }, { status: 401 });
      }
      if (!egaleConstante(presente, frais.accessCodeHash)) {
        return Response.json({ ok: false, reason: 'code_refused' }, { status: 401 });
      }
      // CONSUMED: the hash is deleted in the same write that flips the state,
      // so the code cannot admit a second device later.
      const { accessCodeHash: _spent, accessCode: _clair, ...rest } = frais;
      await this.state.storage.put(`${ACCOUNT_PREFIX}${record.accountId}`, { ...rest, state: 'active' });
      await this.consigner(record.accountId, 'active', 'admission');
      return Response.json({ ok: true, state: 'active' });
    }

    /**
     * ═══ PROFIL-REVENDEUR-1 (founder order 2026-08-25) — HER OWN PAGE ═══
     *
     * « a profile tab and screen where resellers can view and modify their
     * registration data and their rayons as well. » One route carries both:
     * a body with only `session` READS the full profile (the one place email
     * and phone cross back to her — /session deliberately answers neither),
     * and any present field PATCHES it, per-section, with EXACTLY the signup
     * validators. ABSENT MEANS UNTOUCHED — a save that silently blanked what
     * it did not mention would lose her account the way a full-replace
     * Personnaliser would have lost her shop.
     *
     * ACTIVE ONLY, refused BY NAME: the founder's pause outranks every
     * credential she holds, and a pending account is still at the door.
     *
     * The one asymmetry with signup, deliberate: `categories: []` here means
     * « clear my rayons » (back to everything), because on an EDIT the empty
     * list is a choice she just made, not a field she skipped.
     */
    if (request.method === 'POST' && pathname === '/profile') {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (body === null) return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      for (const key of Object.keys(body)) {
        if (!['session', 'name', 'email', 'phone', 'categories', 'currentPassword', 'newPassword'].includes(key)) {
          return Response.json({ ok: false, reason: 'unknown_field', field: key }, { status: 400 });
        }
      }
      const resolue = await this.resoudreSession(body['session']);
      if (resolue === null) return Response.json({ ok: false, reason: 'no_session' }, { status: 401 });
      const { record, hash: sessionHash } = resolue;
      if (record.state !== 'active') {
        return Response.json(
          { ok: false, reason: record.state === 'paused' ? 'access_paused' : 'access_required' },
          { status: 403 },
        );
      }

      // Every present field is validated first; nothing is applied before the
      // proof below, so a refused save changes nothing.
      const patch: { name?: string; phone?: string; email?: string; categories?: string[] } = {};
      if (body['name'] !== undefined) {
        const name = champ(body['name'], 120);
        if (name === null) return Response.json({ ok: false, reason: 'bad_field', field: 'name' }, { status: 400 });
        patch.name = name;
      }
      if (body['phone'] !== undefined) {
        const phone = champ(body['phone'], 32);
        if (phone === null || phone.replace(/\D/g, '').length < 8) {
          return Response.json({ ok: false, reason: 'bad_field', field: 'phone' }, { status: 400 });
        }
        // The number her buyers write to — /contact-of answers the record, so
        // this save reaches her boutique's WhatsApp taps with no other write.
        patch.phone = phone;
      }
      if (body['email'] !== undefined) {
        const email = champ(body['email'])?.toLowerCase() ?? null;
        if (email === null || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return Response.json({ ok: false, reason: 'bad_field', field: 'email' }, { status: 400 });
        }
        patch.email = email;
      }
      if (body['categories'] !== undefined) {
        const rawCats = body['categories'];
        if (!Array.isArray(rawCats) || rawCats.length > 5) {
          return Response.json({ ok: false, reason: 'bad_field', field: 'categories' }, { status: 400 });
        }
        const nettoyees: string[] = [];
        for (const c of rawCats) {
          const v = champ(c, 64);
          if (v === null) return Response.json({ ok: false, reason: 'bad_field', field: 'categories' }, { status: 400 });
          if (!nettoyees.includes(v)) nettoyees.push(v);
        }
        patch.categories = nettoyees;
      }

      // Her number and her email are how she is reached and how her account
      // is recovered: a session alone (a phone left unlocked) must not move
      // them. A save that leaves both as they are asks for nothing.
      const nouveauContact =
        (patch.phone !== undefined && patch.phone !== record.phone) ||
        (patch.email !== undefined && patch.email !== record.email);
      let nouveauMotDePasse: { passwordSaltHex: string; passwordHashHex: string; passwordIterations: number } | null = null;
      const preuve = nouveauContact || body['currentPassword'] !== undefined || body['newPassword'] !== undefined;
      if (preuve) {
        const actuel = typeof body['currentPassword'] === 'string' ? body['currentPassword'] : '';
        if (actuel === '') return Response.json({ ok: false, reason: 'bad_field', field: 'currentPassword' }, { status: 400 });
        const nouveau = body['newPassword'] === undefined ? null : typeof body['newPassword'] === 'string' ? body['newPassword'] : '';
        if (nouveau !== null && (nouveau.length < 8 || nouveau.length > MAX_FIELD)) {
          return Response.json({ ok: false, reason: 'bad_field', field: 'newPassword' }, { status: 400 });
        }
        // The CURRENT password re-proves it is her — a stolen handset with a
        // live session must not be enough to lock her out of her own account.
        // Every guess is counted like the login door's, per ACCOUNT, before
        // any derivation; a success restarts the count.
        const cleEchecs = `${ECHECS_PREFIX}mdp:${record.accountId}`;
        if (!(await this.essai(cleEchecs))) return Response.json({ ok: false, reason: 'too_many_attempts' }, { status: 429 });
        const derive = await derivePassword(actuel, record.passwordSaltHex, record.passwordIterations ?? PBKDF2_ITERATIONS_HERITEES);
        if (!egaleConstante(derive, record.passwordHashHex)) {
          return Response.json({ ok: false, reason: 'bad_password' }, { status: 401 });
        }
        await this.state.storage.delete(cleEchecs);
        if (nouveau !== null) {
          const saltHex = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
          nouveauMotDePasse = { passwordSaltHex: saltHex, passwordHashHex: await derivePassword(nouveau, saltHex), passwordIterations: PBKDF2_ITERATIONS };
        }
      }

      // The email index keys, hashed BEFORE the re-read so that the re-read,
      // the taken-email lookup and the write below run with no other await
      // between them — the lookup only after the proof, so the door says
      // nothing about another account to a session that has not proved it is her.
      const changeEmail = patch.email !== undefined && patch.email !== record.email;
      const cleEmailNouvelle = changeEmail ? `${EMAIL_PREFIX}${await sha256Hex(patch.email!)}` : null;
      const cleEmailAncienne = changeEmail ? `${EMAIL_PREFIX}${await sha256Hex(record.email)}` : null;

      // The derivations above are non-storage awaits, so another save on this
      // account may have landed since the session read: the patch is applied
      // to a RE-READ record, and only if what was proved is still on it.
      const frais = await this.compte(record.accountId);
      if (frais === undefined) return Response.json({ ok: false, reason: 'no_session' }, { status: 401 });
      if (preuve && frais.passwordHashHex !== record.passwordHashHex) {
        return Response.json({ ok: false, reason: 'bad_password' }, { status: 401 });
      }
      if (changeEmail && frais.email !== record.email) {
        // Her email moved under this save: the old index key hashed above is no
        // longer hers to delete. Refused like a taken address; a retry re-reads.
        return Response.json({ ok: false, reason: 'email_taken' }, { status: 409 });
      }
      if (cleEmailNouvelle !== null && (await this.state.storage.get(cleEmailNouvelle)) !== undefined) {
        return Response.json({ ok: false, reason: 'email_taken' }, { status: 409 });
      }

      // A password she changed herself ends the code the founder may have given her.
      const { recoveryHash: _code, recoveryExpiresAt: _fin, ...sansCode } = frais;
      let maj: AccountRecord = {
        ...(nouveauMotDePasse !== null ? sansCode : frais),
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
        ...(changeEmail ? { email: patch.email! } : {}),
        ...(nouveauMotDePasse ?? {}),
      };
      if (patch.categories !== undefined) {
        if (patch.categories.length > 0) {
          maj = { ...maj, categories: patch.categories };
        } else {
          const { categories: _retirees, ...reste } = maj;
          maj = reste;
        }
      }

      const change = Object.keys(patch).length > 0 || nouveauMotDePasse !== null;
      if (change) {
        // SESSION-VIE-1 — a new password is the moment a lost phone is cut
        // off: every session but the one that just proved the CURRENT password
        // is gone, in the same act. The list read is the account's own index.
        // They end BEFORE the new password is saved, so a change that stops
        // half-way leaves the password she had.
        if (nouveauMotDePasse !== null) await this.effacerAutresSessions(record.accountId, sessionHash);
        // No await but storage ops from the re-read to here, so the record and
        // its email index land in ONE atomic commit, never separately.
        const ecritures: Record<string, unknown> = { [`${ACCOUNT_PREFIX}${record.accountId}`]: maj };
        if (cleEmailNouvelle !== null) ecritures[cleEmailNouvelle] = record.accountId;
        await this.state.storage.put(ecritures);
        if (cleEmailAncienne !== null) await this.state.storage.delete(cleEmailAncienne);
      }
      return Response.json({
        ok: true,
        accountId: maj.accountId,
        name: maj.name,
        email: maj.email,
        phone: maj.phone,
        ...(maj.categories !== undefined ? { categories: maj.categories } : {}),
        state: maj.state,
      });
    }

    /**
     * ═══ CONTACT-WHATSAPP-1 (founder order 2026-08-23) — THE CONTACT READ ═══
     *
     * « The reseller WhatsApp number will be the one he will put during the
     * registration » — and the registration ALREADY captures it: `phone`,
     * step 1 of the flow above. This route is the ONE internal question the
     * boutique's public read may ask this book: the phone of an ACTIVE
     * account, by id, for the buyer-facing WhatsApp tap. Nothing else
     * crosses: no email, no state detail, and never a salt/hash/code.
     *
     * REFUSE-CLOSED AND MUTE: pending, paused and absent all answer the
     * SAME 404 — a paused reseller's number leaves the boutique the moment
     * the founder pauses her, and the route cannot be used to probe which
     * ids exist or what state they are in. INTERNAL ONLY by construction:
     * no public router path forwards here (the `/entry/*` discipline).
     */
    if (request.method === 'POST' && pathname === '/contact-of') {
      const body = (await request.json().catch(() => null)) as { accountId?: unknown } | null;
      const accountId = champ(body?.['accountId']);
      if (accountId === null || Object.keys(body ?? {}).length !== 1) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const record = await this.state.storage.get<AccountRecord>(`${ACCOUNT_PREFIX}${accountId}`);
      if (record === undefined || record.state !== 'active') {
        return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
      }
      return Response.json({ ok: true, phone: record.phone });
    }

    /**
     * ═══ PAUSE-VENTE-1 (founder ruling 2026-09-17) — « paused resellers can
     * not sell anything until they are reactivated » ═══
     *
     * Two more internal questions, each carrying ONE field, INTERNAL ONLY by
     * construction like `/contact-of` (no public router path forwards here).
     *
     * `/state-of` — the account's state, for the buyer's three doors (her
     * page, the quote, the order): the founder's pause must reach the buyer,
     * not only her own app. Pending and absent are told apart from paused
     * here because the callers fail OPEN on anything but a positive
     * `paused` — a hiccup or a shop with no compte must never close a shop.
     *
     * `/contact-of-admitted` — her number for ANY admitted account (active
     * or paused), for §6.5's phone signal on the order: a sale that exists
     * was made while she was active (this slice refuses the others), and the
     * founder's pause is a cut on her ACCESS, not an erasure of her identity.
     * `/contact-of` stays ACTIVE-only for the buyer-facing WhatsApp tap.
     */
    if (request.method === 'POST' && (pathname === '/state-of' || pathname === '/contact-of-admitted')) {
      const body = (await request.json().catch(() => null)) as { accountId?: unknown } | null;
      const accountId = champ(body?.['accountId']);
      if (accountId === null || Object.keys(body ?? {}).length !== 1) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const record = await this.compte(accountId);
      if (record === undefined) return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
      if (pathname === '/state-of') return Response.json({ ok: true, state: record.state });
      if (record.state !== 'active' && record.state !== 'paused') {
        return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
      }
      return Response.json({ ok: true, phone: record.phone });
    }

    /* ── FOUNDER (index.ts gates these behind key C before forwarding) ────── */

    if (request.method === 'GET' && pathname === '/accounts') {
      const entries = await this.state.storage.list<AccountRecord>({ prefix: ACCOUNT_PREFIX });
      const accounts = [...entries.values()].map(toView).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return Response.json({ ok: true, accounts });
    }

    /** Mint the one-time admission code for ONE pending account. Re-mint
     *  replaces (which is also revocation-before-use). Plaintext appears in
     *  this response once; the book keeps only the hash. */
    if (request.method === 'POST' && pathname === '/access-code') {
      const body = (await request.json().catch(() => null)) as { accountId?: unknown } | null;
      const accountId = champ(body?.['accountId']);
      if (accountId === null || Object.keys(body ?? {}).length !== 1) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      // The code's digest is taken BEFORE the account is read, so from that
      // read to the write only storage awaits stand: an admission landing
      // meanwhile is seen, never written over.
      const code = mintToken('SPA');
      const accessCodeHash = await sha256Hex(code);
      const record = await this.compte(accountId);
      if (record === undefined) return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
      if (record.state !== 'pending_access') {
        // An active account has no use for an admission code, and minting one
        // for a paused account would let an old handout undo the founder's cut.
        return Response.json({ ok: false, reason: 'not_pending' }, { status: 409 });
      }
      // His code gives her thirty days from now — never fewer than she had.
      const dansTrenteJours = new Date(Date.now() + DELAI_EFFACEMENT_MS).toISOString();
      const effaceApres = record.effaceApres !== undefined && record.effaceApres > dansTrenteJours ? record.effaceApres : dansTrenteJours;
      await this.state.storage.put({
        [`${ACCOUNT_PREFIX}${accountId}`]: {
          ...record,
          accessCodeHash,
          // CODE-REVU: kept while unconsumed so /access-code/reveal can answer.
          accessCode: code,
          effaceApres,
        } satisfies AccountRecord,
        [`${ATTENTE_PREFIX}${effaceApres}:${accountId}`]: accountId,
      });
      if (record.effaceApres !== undefined && record.effaceApres !== effaceApres) {
        await this.state.storage.delete(`${ATTENTE_PREFIX}${record.effaceApres}:${accountId}`);
      }
      await this.effacerEnAttente();
      await this.armer(false);
      return Response.json({ ok: true, accountId, code });
    }

    /** CODE-REVU — the founder REREADS an unconsumed admission code. A spent
     *  code is gone (`no_code`); a pre-ruling one answers `code_anterieur`. */
    if (request.method === 'POST' && pathname === '/access-code/reveal') {
      const body = (await request.json().catch(() => null)) as { accountId?: unknown } | null;
      const accountId = champ(body?.['accountId']);
      if (accountId === null || Object.keys(body ?? {}).length !== 1) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const record = await this.compte(accountId);
      if (record === undefined) return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
      if (record.accessCodeHash === undefined) {
        return Response.json({ ok: false, reason: 'no_code' }, { status: 404 });
      }
      if (record.accessCode === undefined) {
        return Response.json({ ok: false, reason: 'code_anterieur' }, { status: 409 });
      }
      return Response.json({ ok: true, accountId, code: record.accessCode });
    }

    /**
     * MOT-DE-PASSE-OUBLIE-1 — mint the one-time code for ONE account whose
     * seller forgot her password; he gives it by CALLING the number on that
     * account. A new one replaces the last. In any state, and the state never
     * moves: a pause stays a pause, and only an admission code admits. The
     * plaintext is in this answer once and is never kept, as the buyer's: it
     * opens an account by itself, where an admission code opens nothing
     * without her session.
     */
    if (request.method === 'POST' && pathname === '/recovery-code') {
      const body = (await request.json().catch(() => null)) as { accountId?: unknown } | null;
      const accountId = champ(body?.['accountId']);
      if (accountId === null || Object.keys(body ?? {}).length !== 1) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const code = mintToken('SPM');
      const recoveryHash = await sha256Hex(code);
      const record = await this.compte(accountId);
      if (record === undefined) return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
      const recoveryExpiresAt = new Date(Date.now() + RECUPERATION_VIE_MS).toISOString();
      await this.state.storage.put(`${ACCOUNT_PREFIX}${accountId}`, { ...record, recoveryHash, recoveryExpiresAt } satisfies AccountRecord);
      return Response.json({ ok: true, accountId, code, expiresAt: recoveryExpiresAt });
    }

    if (request.method === 'POST' && (pathname === '/pause' || pathname === '/resume')) {
      const body = (await request.json().catch(() => null)) as { accountId?: unknown } | null;
      const accountId = champ(body?.['accountId']);
      if (accountId === null || Object.keys(body ?? {}).length !== 1) {
        return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
      }
      const record = await this.compte(accountId);
      if (record === undefined) return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
      const cible: ResellerAccessState = pathname === '/pause' ? 'paused' : 'active';
      // pause: active→paused only. resume: paused→active only. pending stays
      // pending — admission is the ONLY road out of it, or the state machine
      // would have a founder-shaped bypass around the access code.
      const legal = pathname === '/pause' ? record.state === 'active' : record.state === 'paused';
      if (!legal) return Response.json({ ok: false, reason: 'wrong_state', state: record.state }, { status: 409 });
      await this.state.storage.put(`${ACCOUNT_PREFIX}${record.accountId}`, { ...record, state: cible });
      await this.consigner(record.accountId, cible, 'founder');
      return Response.json({ ok: true, accountId, state: cible });
    }

    /** The audit trail for one account — the canon rows, newest first. */
    if (request.method === 'GET' && pathname.startsWith('/audit/')) {
      const accountId = decodeURIComponent(pathname.slice('/audit/'.length));
      const entries = await this.state.storage.list({ prefix: `${AUDIT_PREFIX}${accountId}:` });
      return Response.json({ ok: true, changes: [...entries.values()].reverse() });
    }

    return Response.json({ ok: false, reason: 'not_found' }, { status: 404 });
  }

  /**
   * SESSION-VIE-1 — the resolution every session-bearing call makes. A row is
   * refused and swept once it has gone unused for the idle life; a live row
   * has its `lastSeenAt` refreshed (at most every `SESSION_TOUCH_MS`, so use
   * costs one write an hour, not one per request); a pre-slice row (the bare
   * account id) is adopted with its clock started now. The hash rides back so
   * a password change can spare the session that proved it.
   */
  private async resoudreSession(presented: unknown): Promise<{ record: AccountRecord; hash: string } | null> {
    if (typeof presented !== 'string' || presented === '') return null;
    const hash = await sha256Hex(presented);
    const cle = `${SESSION_PREFIX}${hash}`;
    const brut = await this.state.storage.get<SessionRow | string>(cle);
    if (brut === undefined) return null;
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    let row: SessionRow;
    if (typeof brut === 'string') {
      row = { accountId: brut, issuedAt: now, lastSeenAt: now };
      await this.state.storage.put({ [cle]: row, [`${SESSION_INDEX_PREFIX}${brut}:${hash}`]: now });
    } else {
      row = brut;
      const idle = idleMsDe(this.env);
      if (nowMs - Date.parse(row.lastSeenAt) > idle) {
        await this.effacerSession(hash, row.accountId);
        return null;
      }
      if (nowMs - Date.parse(row.lastSeenAt) > Math.min(SESSION_TOUCH_MS, Math.floor(idle / 4))) {
        await this.state.storage.put(cle, { ...row, lastSeenAt: now } satisfies SessionRow);
      }
    }
    const record = await this.compte(row.accountId);
    return record === undefined ? null : { record, hash };
  }
}

/**
 * THE RESOLUTION EVERY AUTHENTICATED READ MAKES (index.ts): a Bearer that is a
 * SESSION resolves here to {accountId, state}. `undefined` = not a session
 * (no other credential opens her reads: the old feed codes are retired,
 * CODES-RETIRES-1); a resolved-but-not-
 * ACTIVE account is returned WITH its state so the route can refuse BY NAME
 * (`access_paused` / `access_required`) — the enforcement the founder approved.
 */
export async function resoudreCompte(
  env: { readonly COMPTES?: DurableObjectNamespace },
  bearer: string,
): Promise<{ accountId: string; state: ResellerAccessState } | undefined> {
  if (env.COMPTES === undefined || !bearer.startsWith('SPS-')) return undefined;
  const res = await env.COMPTES.get(env.COMPTES.idFromName(RESELLER_ACCOUNTS_NAME))
    .fetch(new Request('https://do/session', { method: 'POST', body: JSON.stringify({ session: bearer }) }))
    .catch(() => null);
  if (res === null) return undefined;
  const body = (await res.json().catch(() => null)) as
    | { ok?: boolean; accountId?: string; state?: ResellerAccessState }
    | null;
  if (body?.ok !== true || typeof body.accountId !== 'string' || typeof body.state !== 'string') return undefined;
  return { accountId: body.accountId, state: body.state };
}

/**
 * PAUSE-VENTE-1 — IS THIS RESELLER PAUSED? The one question the buyer's three
 * doors ask the accounts book (the page read, the quote, the order create).
 *
 * TRUE only when the book POSITIVELY answers `paused`. Everything else is
 * FALSE — the binding absent, the call failing, an unreadable body, an absent
 * or pending account — because the founder's cut must never be forged by an
 * outage: a book hiccup that closed every shop on the platform would be a
 * worse failure than one paused reseller selling for the length of the
 * hiccup (her own app refuses her by name regardless, and the next request
 * asks again). The supply-hiccup law, applied to access.
 *
 * A buyer's page and price hand in a `signal` with the buyer-path read's
 * ceiling, so a book busy with password work answers « not paused » in time
 * rather than holding the buyer; a wait cut short is one more hiccup. The
 * order create hands none: it keeps the full wait.
 */
export async function compteEnPause(
  env: { readonly COMPTES?: DurableObjectNamespace },
  accountId: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (env.COMPTES === undefined) return false;
  const res = await env.COMPTES.get(env.COMPTES.idFromName(RESELLER_ACCOUNTS_NAME))
    .fetch(new Request('https://do/state-of', { method: 'POST', body: JSON.stringify({ accountId }), ...(signal !== undefined ? { signal } : {}) }))
    .catch(() => null);
  if (res === null || res.status !== 200) return false;
  const body = (await res.json().catch(() => null)) as { ok?: boolean; state?: unknown } | null;
  return body?.ok === true && body.state === 'paused';
}
