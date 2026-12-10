import { estRestauration, restauration } from './restauration.js';
import { estRemise, remise } from './remise-a-zero.js';
import {
  decideAddItem,
  decideRemoveItem,
  decideCreate,
  decideDelete,
  decideSaveIdentity,
  decideSetMedia,
  decideRemoveVoiceNote,
  decideSetVoiceNote,
  decideToggle,
  refuseCreate,
  slugFromShortCode,
  type CreateDecision,
  type CreateStorefrontCommand,
  type DeleteDecision,
  type IdentityPatch,
  type StorefrontEntry,
} from '../src/storefront-core.js';
import { PACKAGE_ORDERS_MAX, PACKAGE_ORDERS_MIN } from '@platform/contracts';
import { decodeSur } from '../src/decode-sur.js';
import { fusionnerMemoire } from '../src/colis-source.js';
import { PAGE_DISPATCH } from './dispatch-index-do.js';

/**
 * StorefrontDO — the DURABLE storefront authority (STOREFRONT-READ-PATH-1). One
 * DO instance per storefront (addressed by idFromName(id)), so every command for
 * a storefront serializes through workerd's input gate — the same real mechanism
 * the attribution lock and the reservation DO use, not a shim. State survives via
 * DO storage; the decision logic is the pure core in src/storefront-core.ts
 * (`decideCreate` / `decideToggle`), byte-shared with the in-memory registry.
 *
 * SLUG INDEX — SHAPE C (founder ruling): a per-slug POINTER is its OWN instance
 * of this same class, addressed by idFromName('slug:'+slug), holding just
 * `{ storefrontId }`. CLAIMED ONCE (SLUG-UNIQUE-1, AUDIT-SHOP-2 F-01): the
 * first create to name a slug owns it, a later create naming ANOTHER id is
 * refused `slug_taken`, and only a DELETE frees it — the slug is immutable, no
 * second binding, no global-directory hotspot. The router resolves a read
 * GET /s/:slug by hitting the pointer instance, then the storefront instance —
 * two tiny hops.
 *
 * No money here: this is identity + discoverability only. The instance role
 * (storefront vs pointer) is chosen by the ROUTER's sub-path; the two never
 * collide because they are addressed by different names.
 */

const ENTRY_KEY = 'storefront-entry';
const POINTER_KEY = 'slug-pointer';
const INDEX_KEY = 'index-list';
/** COLIS-2 — which of this shop's products Boutik+ said leave together. */
const COLIS_MEMOIRE_KEY = 'colis-memoire';
/** Bounded like every stored list here: far above any boutique's catalogue. */
const COLIS_MEMOIRE_MAX_IDS = 500;

interface ToggleArgs {
  id: string;
  correlationId: string;
  at: string;
}
interface SlugPointer {
  storefrontId: string;
}
/** RESELLER-STOREFRONT-WRITE-1 — one immutable directory row per created
 * storefront. id/slug/name are set at create and never change on the service (no
 * rename route exists); the LIVE `discoverable` is read from the entry at list
 * time, so the index stays WRITE-ONCE like the slug pointer. */
interface IndexRow {
  id: string;
  slug: string;
  name: string;
}

/** The one setting the shop reads: this service's own media origin, from the
 * deploy's config — never from a request body. */
interface StorefrontEnv {
  readonly MEDIA_PUBLIC_BASE?: string;
}

export class StorefrontDO {
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: StorefrontEnv,
  ) {}

  async fetch(request: Request): Promise<Response> {
    if (estRestauration(request)) return restauration(request, this.state);
    if (estRemise(request)) return remise(request, this.state);
    const { pathname } = new URL(request.url);

    // ── storefront-instance ops (idFromName(id)) ─────────────────────────────
    /**
     * COLIS-2 — the shop's memory of its products' groupings (see
     * `src/colis-source.ts`). Internal only: reached through the composition
     * root's namespace, never through the public router below. Groups of
     * product ids, never a supplier; a new group joins the ones it touches.
     */
    if (pathname === '/entry/colis-memoire') {
      const connus = (await this.state.storage.get<string[][]>(COLIS_MEMOIRE_KEY)) ?? [];
      if (request.method === 'GET') return Response.json({ ok: true, groupes: connus });
      if (request.method === 'POST') {
        const body = (await request.json().catch(() => null)) as { groupes?: unknown } | null;
        const groupes = body?.groupes;
        if (
          !Array.isArray(groupes) ||
          !groupes.every(
            (g) =>
              Array.isArray(g) && g.length >= PACKAGE_ORDERS_MIN && g.length <= PACKAGE_ORDERS_MAX && new Set(g).size === g.length &&
              g.every((x) => typeof x === 'string' && x !== '' && x.length <= 191),
          )
        ) {
          return Response.json({ ok: false, reason: 'malformed' }, { status: 400 });
        }
        const suivants = fusionnerMemoire(connus, groupes as string[][]);
        if (suivants.flat().length > COLIS_MEMOIRE_MAX_IDS) return Response.json({ ok: false, reason: 'memoire_pleine' }, { status: 409 });
        await this.state.storage.put(COLIS_MEMOIRE_KEY, suivants);
        return Response.json({ ok: true });
      }
    }
    if (request.method === 'POST' && pathname === '/entry/create') {
      let cmd: CreateStorefrontCommand;
      try {
        cmd = (await request.json()) as CreateStorefrontCommand;
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      const current = await this.state.storage.get<StorefrontEntry>(ENTRY_KEY);
      const { decision, next } = decideCreate(current, cmd);
      if (next) await this.state.storage.put(ENTRY_KEY, next);
      // NOM-BOUTIQUE-1 — a refused name is a NAMED 422, like the identity route.
      return Response.json(decision, { status: decision.status === 'refused' ? 422 : 200 });
    }
    if (request.method === 'POST' && (pathname === '/entry/publish' || pathname === '/entry/unpublish')) {
      let args: ToggleArgs;
      try {
        args = (await request.json()) as ToggleArgs;
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      const current = await this.state.storage.get<StorefrontEntry>(ENTRY_KEY);
      const { decision, next } = decideToggle(current, pathname === '/entry/publish', args.correlationId, args.at);
      if (next) await this.state.storage.put(ENTRY_KEY, next);
      return Response.json(decision);
    }
    // REAL-PRODUCT-RENDER-1 (a2) — MEMBERSHIP: publishing a listing appends its
    // pid to curatedItems (append-if-absent; an existing pid keeps its position).
    if (request.method === 'POST' && pathname === '/entry/items/add') {
      let args: { pid?: string; at?: string };
      try {
        args = (await request.json()) as { pid?: string; at?: string };
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      if (typeof args.pid !== 'string' || args.pid === '') return Response.json({ error: 'malformed' }, { status: 400 });
      const current = await this.state.storage.get<StorefrontEntry>(ENTRY_KEY);
      const { decision, next } = decideAddItem(current, args.pid, args.at ?? new Date().toISOString());
      if (next) await this.state.storage.put(ENTRY_KEY, next);
      // `absent` is a 404, as it is on the remove route beside it. It answered
      // 200 before, which is how a membership write against a shop that does
      // not exist could look like a success to a caller that only reads status
      // codes (founder ruling 2026-08-11).
      return Response.json(decision, { status: decision.status === 'absent' ? 404 : 200 });
    }
    // VITRINE-RETRAIT (founder, 2026-08-11) — MEMBERSHIP, THE OTHER DIRECTION:
    // she takes a product OUT of her shop. Same shape as the add above, and the
    // decision (not this route) is what also clears the pin and the section rows
    // — one place, so the two can never disagree.
    if (request.method === 'POST' && pathname === '/entry/items/remove') {
      let args: { pid?: string; at?: string };
      try {
        args = (await request.json()) as { pid?: string; at?: string };
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      if (typeof args.pid !== 'string' || args.pid === '') return Response.json({ error: 'malformed' }, { status: 400 });
      const current = await this.state.storage.get<StorefrontEntry>(ENTRY_KEY);
      const { decision, next } = decideRemoveItem(current, args.pid, args.at ?? new Date().toISOString());
      if (next) await this.state.storage.put(ENTRY_KEY, next);
      return Response.json(decision, { status: decision.status === 'absent' ? 404 : 200 });
    }
    // PERSONNALISER-REAL-1 — save the presentation she owns. Absent → 404 (never
    // a phantom save); a bounds/canon refusal → 422 with its NAMED reason, so her
    // screen can say the true thing instead of « une erreur ».
    if (request.method === 'POST' && pathname === '/entry/identity') {
      let body: { patch?: IdentityPatch; at?: string };
      try {
        body = (await request.json()) as { patch?: IdentityPatch; at?: string };
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      if (body.patch === undefined || typeof body.patch !== 'object') {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      const current = await this.state.storage.get<StorefrontEntry>(ENTRY_KEY);
      const { decision, next } = decideSaveIdentity(current, body.patch, body.at ?? new Date().toISOString());
      if (next) await this.state.storage.put(ENTRY_KEY, next);
      const status = decision.status === 'absent' ? 404 : decision.status === 'refused' ? 422 : 200;
      return Response.json(decision, { status });
    }
    // PERSONNALISER-MEDIA-1 — the service writes HER media URL onto the shop, the
    // app never can (it has no such patch field). Reachable only from a completed
    // upload of validated bytes.
    if (request.method === 'POST' && pathname === '/entry/media') {
      let body: { kind?: 'cover' | 'avatar'; url?: string; at?: string };
      try {
        body = (await request.json()) as { kind?: 'cover' | 'avatar'; url?: string; at?: string };
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      if ((body.kind !== 'cover' && body.kind !== 'avatar') || typeof body.url !== 'string' || body.url === '') {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      const current = await this.state.storage.get<StorefrontEntry>(ENTRY_KEY);
      const { decision, next } = decideSetMedia(current, body.kind, body.url, body.at ?? new Date().toISOString(), this.env.MEDIA_PUBLIC_BASE);
      if (next) await this.state.storage.put(ENTRY_KEY, next);
      const mediaStatus = decision.status === 'absent' ? 404 : decision.status === 'refused' ? 422 : 200;
      return Response.json(decision, { status: mediaStatus });
    }
    // VOIX-PRODUIT — the same law, one field over: the service writes the note's
    // address onto her shop the moment it holds the bytes. Kept apart from
    // `/entry/media` because the body is a different shape (pid + durationMs)
    // and a shared route would have to guess which half of it is required.
    if (request.method === 'POST' && pathname === '/entry/voice') {
      let body: { pid?: string; url?: string; durationMs?: number; at?: string };
      try {
        body = (await request.json()) as { pid?: string; url?: string; durationMs?: number; at?: string };
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      if (typeof body.pid !== 'string' || typeof body.url !== 'string' || body.url === '' || typeof body.durationMs !== 'number') {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      const current = await this.state.storage.get<StorefrontEntry>(ENTRY_KEY);
      const { decision, next } = decideSetVoiceNote(
        current,
        body.pid,
        body.url,
        body.durationMs,
        body.at ?? new Date().toISOString(),
        this.env.MEDIA_PUBLIC_BASE,
      );
      if (next) await this.state.storage.put(ENTRY_KEY, next);
      const voiceStatus = decision.status === 'absent' ? 404 : decision.status === 'refused' ? 422 : 200;
      return Response.json(decision, { status: voiceStatus });
    }
    // VOIX-SUPPRIMER-1 — the founder's 2026-08-12 decision. « Supprimer » used
    // to remove the note from her phone alone while buyers kept hearing it;
    // this is the act that makes it true. `no_note` is 200, not 404: deleting
    // a note that is not there is not a failure, and the act must be safe to
    // repeat when a queued removal arrives twice.
    if (request.method === 'POST' && pathname === '/entry/voice/remove') {
      let body: { pid?: string; at?: string };
      try {
        body = (await request.json()) as { pid?: string; at?: string };
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      if (typeof body.pid !== 'string') return Response.json({ error: 'malformed' }, { status: 400 });
      const current = await this.state.storage.get<StorefrontEntry>(ENTRY_KEY);
      const { decision, next } = decideRemoveVoiceNote(current, body.pid, body.at ?? new Date().toISOString());
      if (next) await this.state.storage.put(ENTRY_KEY, next);
      const code = decision.status === 'absent' ? 404 : decision.status === 'refused' ? 422 : 200;
      return Response.json(decision, { status: code });
    }
    if (request.method === 'GET' && pathname === '/entry') {
      const entry = await this.state.storage.get<StorefrontEntry>(ENTRY_KEY);
      if (!entry) return Response.json({ error: 'not_found' }, { status: 404 });
      return Response.json(entry.storefront);
    }
    // Read by the router's create alone (through this object's own stub), so a
    // create sent again for a shop that exists reaches the core's idempotent
    // answer instead of today's name rule.
    if (request.method === 'GET' && pathname === '/entry/create-command') {
      const entry = await this.state.storage.get<StorefrontEntry>(ENTRY_KEY);
      if (!entry) return Response.json({ error: 'not_found' }, { status: 404 });
      return Response.json({ createCommandId: entry.createCommandId });
    }
    // STOREFRONT-DELETE-1 — erase this instance's entry. Absent → honest 404
    // (never a phantom success); deleted returns the slug so the ROUTER can
    // clear the pointer + index (cross-instance acts live where the stubs do).
    if (request.method === 'POST' && pathname === '/entry/delete') {
      const current = await this.state.storage.get<StorefrontEntry>(ENTRY_KEY);
      const { decision, erase } = decideDelete(current);
      if (erase) await this.state.storage.delete(ENTRY_KEY);
      return Response.json(decision, { status: decision.status === 'absent' ? 404 : 200 });
    }

    // ── slug-pointer-instance ops (idFromName('slug:'+slug)) — Shape C ───────
    // SLUG-UNIQUE-1 (AUDIT-SHOP-2 F-01) — CLAIM-OR-TELL, the checkout key
    // pointer's idiom: the read and the write are ONE act inside this object,
    // so two creates racing for one slug cannot both win. A pointer that
    // already names another id is TOLD, never overwritten — the unconditional
    // put this replaces let any admitted reseller re-point a rival's public
    // page to her own shop with a single create.
    if (request.method === 'POST' && pathname === '/pointer/claim') {
      let body: { storefrontId?: unknown };
      try {
        body = (await request.json()) as { storefrontId?: unknown };
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      if (typeof body.storefrontId !== 'string' || body.storefrontId === '') {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      const existing = await this.state.storage.get<SlugPointer>(POINTER_KEY);
      if (existing !== undefined) return Response.json({ storefrontId: existing.storefrontId, claimed: false });
      const ptr: SlugPointer = { storefrontId: body.storefrontId };
      await this.state.storage.put(POINTER_KEY, ptr);
      return Response.json({ storefrontId: ptr.storefrontId, claimed: true });
    }
    if (request.method === 'GET' && pathname === '/pointer') {
      const ptr = await this.state.storage.get<SlugPointer>(POINTER_KEY);
      if (!ptr) return Response.json({ error: 'not_found' }, { status: 404 });
      return Response.json(ptr);
    }
    // STOREFRONT-DELETE-1 — pointer cleanup, BY ID (verifier, SLUG-UNIQUE-1):
    // the pointer is released only while it still names the shop asking. A
    // slug freed by an interrupted DELETE and since claimed by ANOTHER shop is
    // that shop's, so a re-run of the first DELETE cannot leave the second
    // alive and invisible. Idempotent: an already-clear pointer, or one that
    // names someone else, answers `ok` with `released: false`.
    if (request.method === 'POST' && pathname === '/pointer/delete') {
      let body: { storefrontId?: unknown };
      try {
        body = (await request.json()) as { storefrontId?: unknown };
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      if (typeof body.storefrontId !== 'string' || body.storefrontId === '') {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      const held = await this.state.storage.get<SlugPointer>(POINTER_KEY);
      if (held === undefined || held.storefrontId !== body.storefrontId) {
        return Response.json({ ok: true, released: false });
      }
      await this.state.storage.delete(POINTER_KEY);
      return Response.json({ ok: true, released: true });
    }

    // ── directory-index-instance ops (idFromName('index')) — the admin list ───
    if (request.method === 'PUT' && pathname === '/index/add') {
      let row: IndexRow;
      try {
        row = (await request.json()) as IndexRow;
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      const list = (await this.state.storage.get<IndexRow[]>(INDEX_KEY)) ?? [];
      if (!list.some((r) => r.id === row.id)) {
        list.push({ id: row.id, slug: row.slug, name: row.name });
        await this.state.storage.put(INDEX_KEY, list);
      }
      return Response.json({ ok: true });
    }
    if (request.method === 'GET' && pathname === '/index') {
      const list = (await this.state.storage.get<IndexRow[]>(INDEX_KEY)) ?? [];
      return Response.json(list);
    }
    // STOREFRONT-DELETE-1 — the directory forgets a deleted shop. Idempotent.
    if (request.method === 'POST' && pathname === '/index/remove') {
      let row: { id?: string };
      try {
        row = (await request.json()) as { id?: string };
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      if (typeof row.id !== 'string') return Response.json({ error: 'malformed' }, { status: 400 });
      const list = (await this.state.storage.get<IndexRow[]>(INDEX_KEY)) ?? [];
      await this.state.storage.put(
        INDEX_KEY,
        list.filter((r) => r.id !== row.id),
      );
      return Response.json({ ok: true });
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  }
}

interface Env {
  STOREFRONT: DurableObjectNamespace;
}

const sfStub = (env: Env, id: string): DurableObjectStub =>
  env.STOREFRONT.get(env.STOREFRONT.idFromName(id));
const slugStub = (env: Env, slug: string): DurableObjectStub =>
  env.STOREFRONT.get(env.STOREFRONT.idFromName(`slug:${slug}`));
// The single directory-index instance (RESELLER-STOREFRONT-WRITE-1). ONE object,
// written only on create and read only by the founder's admin list — a contention
// profile utterly unlike the per-page slug pointers, so the single-object choice
// rejected for slugs is correct here (JOURNAL). A single index has a size ceiling
// (irrelevant at this scale, not infinite).
const indexStub = (env: Env): DurableObjectStub =>
  env.STOREFRONT.get(env.STOREFRONT.idFromName('index'));

const forward = async (res: Response, status = res.status): Promise<Response> =>
  new Response(await res.text(), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * DURCISSEMENT-SERVICE-1 (AUDIT-SHOP-2 F-65) — THE SERVER STAMPS THE CLOCK.
 *
 * Every write used to carry the CLIENT's `at` into `createdAt` / `updatedAt`
 * and the event's `serverTime`, so a reseller could set her shop's clock to
 * 2099 — the directory's ordering truth. This router overwrites `at` on every
 * write road it serves; whatever a body says about time is ignored. Not a
 * money field, not a shape change: who sets the field, not what it is.
 *
 * `horodate` re-stamps a body that crosses this router VERBATIM (identity,
 * media, voice): a body that will not parse, or is not an object, crosses
 * untouched so the object still names it `malformed` — the exact-key checks
 * downstream see the same keys they saw before, `at` included.
 */
const maintenant = (): string => new Date().toISOString();
const horodate = (body: string): string => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return body;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return body;
  return JSON.stringify({ ...(parsed as Record<string, unknown>), at: maintenant() });
};

/**
 * Router — the durable storefront surface used by DurableStorefrontStore:
 *   POST /storefronts                     create (claims the slug FIRST — `409 slug_taken` when another shop holds it)
 *   POST /storefronts/:id/publish|unpublish   discoverability toggle
 *   GET  /storefronts/:id                 the raw canon Storefront (or 404)
 *   GET  /s/:slug                         THE READ PATH — pointer → id → storefront (or 404)
 * The DO name IS the id (or 'slug:'+slug); one authority per storefront by construction.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (request.method === 'POST' && pathname === '/storefronts') {
      const cmd = (await request.clone().json().catch(() => null)) as CreateStorefrontCommand | null;
      if (cmd == null || typeof cmd.id !== 'string') {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      // SLUG-UNIQUE-1 (AUDIT-SHOP-2 F-01) — the slug is CLAIMED before the entry
      // exists, in the slug's own object (claim-or-tell). A pointer that names
      // another id refuses the create BY NAME, so a rival can never take a slug
      // that resolves; her own id (the idempotent replay, or a collision on her
      // own shop) passes. Derived here exactly as the core derives it, so the
      // two can never disagree; a short code the core would throw on is
      // refused by name before any object is touched.
      let slug: string;
      try {
        slug = slugFromShortCode(cmd.shortCode);
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      // NOM-BOUTIQUE-1 (SP5.2) — what a new shop must keep (its name, quartier
      // and category, and the letters of its code) is answered BEFORE the slug
      // is claimed: a refused create must leave no pointer behind. The core
      // applies the SAME function on the entry (one rule, two doors), so the
      // two can never disagree. A create sent AGAIN for a shop that exists
      // (same create command id) skips it: the core answers that replay
      // `idempotent` before any name rule, and a shop made under an older rule
      // must still get its own answer, never a 422 for a name it already has.
      const deja = await sfStub(env, cmd.id).fetch(new Request('https://do/entry/create-command'));
      const rejoue = deja.status === 200 && ((await deja.json()) as { createCommandId?: unknown }).createCommandId === cmd.commandId;
      const nomRefuse = rejoue ? undefined : refuseCreate(cmd);
      if (nomRefuse !== undefined) {
        return Response.json({ status: 'refused', reason: nomRefuse }, { status: 422 });
      }
      const claim = (await (
        await slugStub(env, slug).fetch(
          new Request('https://do/pointer/claim', { method: 'POST', body: JSON.stringify({ storefrontId: cmd.id }) }),
        )
      ).json()) as { storefrontId: string; claimed: boolean };
      if (claim.storefrontId !== cmd.id) return Response.json({ error: 'slug_taken' }, { status: 409 });
      const liberer = () =>
        slugStub(env, slug).fetch(
          new Request('https://do/pointer/delete', { method: 'POST', body: JSON.stringify({ storefrontId: cmd.id }) }),
        );
      let res: Response;
      try {
        res = await sfStub(env, cmd.id).fetch(
          new Request('https://do/entry/create', { method: 'POST', body: JSON.stringify({ ...cmd, at: maintenant() }) }),
        );
      } catch (err) {
        if (claim.claimed) await liberer();
        throw err;
      }
      const decision = (await res.clone().json()) as CreateDecision;
      // PAYER-TIENT-1 — her retry finishes what the create started: a shop
      // whose directory row was lost (the entry saved, the next step never ran)
      // gets it on the replay, which the entry answers `idempotent`. The row is
      // the stored shop's, and a row already listed is left as it is.
      if (decision.status === 'idempotent') {
        await indexStub(env).fetch(
          new Request('https://do/index/add', {
            method: 'PUT',
            body: JSON.stringify({ id: cmd.id, slug: decision.storefront.slug, name: decision.storefront.name }),
          }),
        );
      }
      if (decision.status === 'created') {
        // …and the immutable directory row, so the admin list can enumerate what exists.
        await indexStub(env).fetch(
          new Request('https://do/index/add', {
            method: 'PUT',
            body: JSON.stringify({ id: cmd.id, slug: decision.storefront.slug, name: decision.storefront.name }),
          }),
        );
      } else if (claim.claimed) {
        // A FRESH claim that no create followed is released — a collision on her
        // own id under a NEW short code, or a replay naming a slug other than the
        // shop's — or the slug would stay taken by a shop that does not exist.
        // Under the shop's OWN slug the claim stays whichever answer the entry
        // gave (verifier, SLUG-UNIQUE-1): it re-heals a pointer that had gone
        // missing for a shop that exists.
        const tenu =
          decision.status === 'collision' ? decision.existing.slug
          : decision.status === 'refused' ? undefined // unreachable past the pre-check above; releases if it ever is
          : decision.storefront.slug;
        if (tenu !== slug) await liberer();
      }
      return forward(res);
    }

    // THE ADMIN LIST (RESELLER-STOREFRONT-WRITE-1) — key-gated at the composition
    // root (a GET, so the write gate skips it). Reads the write-once index, then
    // the LIVE entry of each shop on the page, so the list never shows stale
    // state — its name included, since a rename changes the entry, not the row.
    //
    // ONE PAGE AT A TIME: one read of the index plus one per shop on the page,
    // under the platform's request budget however many shops exist. The page
    // size and its ceiling are the dispatch pages' own (PAGE_DISPATCH), the
    // shops in id order after `?cursor=`; the next page's cursor rides the
    // `X-Suite` header, so the body stays the bare list every reader parses.
    if (request.method === 'GET' && pathname === '/storefronts') {
      const params = new URL(request.url).searchParams;
      const limitRaw = params.get('limit');
      const limit = limitRaw === null ? PAGE_DISPATCH : Number(limitRaw);
      if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_DISPATCH) {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      const cursor = params.get('cursor');
      const idxRes = await indexStub(env).fetch(new Request('https://do/index'));
      const rows = ((await idxRes.json()) as IndexRow[])
        .filter((r) => cursor === null || r.id > cursor)
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const page = rows.slice(0, limit);
      const out = [];
      for (const r of page) {
        const eRes = await sfStub(env, r.id).fetch(new Request('https://do/entry'));
        const entry =
          eRes.status === 200 ? ((await eRes.json()) as { discoverable?: boolean; resellerId?: string; name?: string }) : {};
        // RESELLER-AUTH-1 — the owner rides the row.
        out.push({
          id: r.id,
          slug: r.slug,
          name: typeof entry.name === 'string' ? entry.name : r.name,
          discoverable: Boolean(entry.discoverable),
          ...(typeof entry.resellerId === 'string' ? { resellerId: entry.resellerId } : {}),
        });
      }
      const suite = rows.length > limit ? { 'X-Suite': page[page.length - 1]!.id } : undefined;
      return Response.json(out, suite !== undefined ? { headers: suite } : {});
    }

    let m = /^\/storefronts\/([^/]+)\/(publish|unpublish)$/.exec(pathname);
    if (m && request.method === 'POST') {
      const id = decodeSur(m[1]!);
      if (id === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const args = (await request.clone().json().catch(() => ({}))) as Partial<ToggleArgs>;
      const res = await sfStub(env, id).fetch(
        new Request(`https://do/entry/${m[2]}`, { method: 'POST', body: JSON.stringify({ ...args, id, at: maintenant() }) }),
      );
      return forward(res);
    }

    // PERSONNALISER-REAL-1 — POST /storefronts/:id/identity. A write, so the
    // composition root's key gate refuses it uncredentialled before this router
    // is reached (no new gate code, same as DELETE).
    m = /^\/storefronts\/([^/]+)\/identity$/.exec(pathname);
    if (m && request.method === 'POST') {
      const id = decodeSur(m[1]!);
      if (id === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const body = horodate(await request.clone().text());
      const res = await sfStub(env, id).fetch(
        new Request('https://do/entry/identity', { method: 'POST', body }),
      );
      return forward(res);
    }

    m = /^\/storefronts\/([^/]+)\/media$/.exec(pathname);
    if (m && request.method === 'POST') {
      const id = decodeSur(m[1]!);
      if (id === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const body = horodate(await request.clone().text());
      const res = await sfStub(env, id).fetch(new Request('https://do/entry/media', { method: 'POST', body }));
      return forward(res);
    }

    m = /^\/storefronts\/([^/]+)\/voice$/.exec(pathname);
    if (m && request.method === 'POST') {
      const id = decodeSur(m[1]!);
      if (id === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const body = horodate(await request.clone().text());
      const res = await sfStub(env, id).fetch(new Request('https://do/entry/voice', { method: 'POST', body }));
      return forward(res);
    }

    m = /^\/storefronts\/([^/]+)\/voice\/remove$/.exec(pathname);
    if (m && request.method === 'POST') {
      const id = decodeSur(m[1]!);
      if (id === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const body = horodate(await request.clone().text());
      const res = await sfStub(env, id).fetch(
        new Request('https://do/entry/voice/remove', { method: 'POST', body }),
      );
      return forward(res);
    }

    m = /^\/storefronts\/([^/]+)\/items$/.exec(pathname);
    if (m && request.method === 'POST') {
      const id = decodeSur(m[1]!);
      if (id === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const args = (await request.clone().json().catch(() => ({}))) as { pid?: string; at?: string };
      const res = await sfStub(env, id).fetch(
        new Request('https://do/entry/items/add', { method: 'POST', body: JSON.stringify({ ...args, at: maintenant() }) }),
      );
      return forward(res);
    }

    // VITRINE-RETRAIT — a SEPARATE route, deliberately, rather than a `remove`
    // flag on the add: « mettre dans ma vitrine » and « retirer de ma vitrine »
    // are two acts a reseller performs on purpose, and a body field that flips
    // one into the other is one typo away from emptying a shop.
    m = /^\/storefronts\/([^/]+)\/items\/remove$/.exec(pathname);
    if (m && request.method === 'POST') {
      const id = decodeSur(m[1]!);
      if (id === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const args = (await request.clone().json().catch(() => ({}))) as { pid?: string; at?: string };
      const res = await sfStub(env, id).fetch(
        new Request('https://do/entry/items/remove', { method: 'POST', body: JSON.stringify({ ...args, at: maintenant() }) }),
      );
      return forward(res);
    }

    m = /^\/storefronts\/([^/]+)$/.exec(pathname);
    if (m && request.method === 'GET') {
      const id = decodeSur(m[1]!);
      if (id === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const res = await sfStub(env, id).fetch(new Request('https://do/entry'));
      return forward(res);
    }

    // ═══ STOREFRONT-DELETE-1 — DELETE /storefronts/:id (operator cleanup) ═══
    //
    // Session-gated BY METHOD at the composition root (DELETE is not a safe
    // method, so the root refuses it without an active session, and with one
    // only on her own shop — ACCES-ARME-2 retired the key that used to open it).
    // ENTRY FIRST, then pointer, then index — the failure-safe order: the moment
    // the entry is erased, every buyer read is ALREADY the honest 404 (the
    // orphaned-pointer rule below), so a cleanup lost mid-flight can strand only
    // ADMIN residue, never a resolvable shop. The reverse order could leave a
    // shop that resolves for buyers but is absent from the operator's list:
    // alive and invisible, the disappearance family.
    //
    // RE-RUN CONVERGES (verifier finding, fixed): on `absent`, the entry cannot
    // name its slug — but the DIRECTORY ROW still can. The absent branch consults
    // the index for the id and finishes any leftover pointer/index cleanup, so
    // repeating an interrupted DELETE completes it instead of orphaning residue
    // forever. Fully-cleaned ⇒ no row ⇒ no-op; every step is idempotent.
    m = /^\/storefronts\/([^/]+)$/.exec(pathname);
    if (m && request.method === 'DELETE') {
      const id = decodeSur(m[1]!);
      if (id === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const res = await sfStub(env, id).fetch(new Request('https://do/entry/delete', { method: 'POST' }));
      const decision = (await res.clone().json().catch(() => null)) as DeleteDecision | null;
      if (decision?.status === 'deleted') {
        await slugStub(env, decision.slug).fetch(
          new Request('https://do/pointer/delete', { method: 'POST', body: JSON.stringify({ storefrontId: id }) }),
        );
        await indexStub(env).fetch(
          new Request('https://do/index/remove', { method: 'POST', body: JSON.stringify({ id }) }),
        );
      } else if (decision?.status === 'absent') {
        const rows = (await (await indexStub(env).fetch(new Request('https://do/index'))).json().catch(() => [])) as IndexRow[];
        const leftover = rows.find((r) => r.id === id);
        if (leftover !== undefined) {
          // BY ID: a slug another shop has claimed since stays that shop's.
          await slugStub(env, leftover.slug).fetch(
            new Request('https://do/pointer/delete', { method: 'POST', body: JSON.stringify({ storefrontId: id }) }),
          );
          await indexStub(env).fetch(
            new Request('https://do/index/remove', { method: 'POST', body: JSON.stringify({ id }) }),
          );
        }
      }
      return forward(res);
    }

    m = /^\/s\/([^/]+)$/.exec(pathname);
    if (m && request.method === 'GET') {
      const slug = decodeSur(m[1]!);
      if (slug === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const ptrRes = await slugStub(env, slug).fetch(new Request('https://do/pointer'));
      if (ptrRes.status === 404) return Response.json({ error: 'not_found' }, { status: 404 });
      const ptr = (await ptrRes.json()) as SlugPointer;
      const res = await sfStub(env, ptr.storefrontId).fetch(new Request('https://do/entry'));
      // an orphaned pointer (storefront gone) reads as the SAME honest not-found
      if (res.status === 404) return Response.json({ error: 'not_found' }, { status: 404 });
      return forward(res, 200);
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  },
};
