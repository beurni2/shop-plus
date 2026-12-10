import { estRestauration, restauration } from './restauration.js';
import { estRemise, remise } from './remise-a-zero.js';
import {
  decideAutoHide,
  decidePublish,
  margePerimee,
  type ListingEntry,
  type PublishListingCommand,
} from '../src/listing-core.js';
import { decodeSur } from '../src/decode-sur.js';

/**
 * ListingDO — the DURABLE listing authority (STOREFRONT-READ-PATH-1, "same
 * treatment" as the storefront DO). One DO instance per listing (idFromName(
 * listingId)); every command serializes through workerd's input gate. State
 * survives via DO storage; the decision logic is the pure core in
 * src/listing-core.ts, byte-shared with the in-memory registry. HER price is
 * carried in the event payload, never recomputed here — no arithmetic on money.
 */

const ENTRY_KEY = 'listing-entry';
const PID_POINTER_KEY = 'pid-pointer';

interface HideArgs {
  listingId: string;
  correlationId: string;
  at: string;
}

export class ListingDO {
  constructor(private readonly state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    if (estRestauration(request)) return restauration(request, this.state);
    if (estRemise(request)) return remise(request, this.state);
    const { pathname } = new URL(request.url);

    if (request.method === 'POST' && pathname === '/entry/publish') {
      let cmd: PublishListingCommand;
      try {
        cmd = (await request.json()) as PublishListingCommand;
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      const current = await this.state.storage.get<ListingEntry>(ENTRY_KEY);
      if (margePerimee(current, cmd.commandId)) return Response.json({ error: 'version_perimee' }, { status: 409 });
      const { decision, next } = decidePublish(current, cmd);
      if (next) await this.state.storage.put(ENTRY_KEY, next);
      return Response.json(decision);
    }
    if (request.method === 'POST' && pathname === '/entry/hide') {
      let args: HideArgs;
      try {
        args = (await request.json()) as HideArgs;
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      const current = await this.state.storage.get<ListingEntry>(ENTRY_KEY);
      const { decision, next } = decideAutoHide(current, args.correlationId, args.at);
      if (next) await this.state.storage.put(ENTRY_KEY, next);
      return Response.json(decision);
    }
    if (request.method === 'GET' && pathname === '/entry') {
      const entry = await this.state.storage.get<ListingEntry>(ENTRY_KEY);
      if (!entry) return Response.json({ error: 'not_found' }, { status: 404 });
      return Response.json(entry.listing);
    }
    // REAL-PRODUCT-RENDER-1 (a2) — the JOIN's read: the canon listing PLUS the
    // service-side signed price. Internal only (the /listings* surface is
    // key-gated at the composition root; the service reaches it through the shim).
    if (request.method === 'GET' && pathname === '/entry/full') {
      const entry = await this.state.storage.get<ListingEntry>(ENTRY_KEY);
      if (!entry) return Response.json({ error: 'not_found' }, { status: 404 });
      return Response.json({
        // AUTO-HIDE-WATCH-1 — the id rides along so the watcher can address the
        // hide without a second lookup (the entry already knows who it is).
        listingId: entry.listing.id,
        productVersionId: entry.listing.productVersionId,
        customerPriceFcfa: entry.customerPriceFcfa,
        status: entry.listing.status,
      });
    }
    // ═══ SP3.2a — THE WHOLE SIGNED ARTIFACT, FOR THE CHECKOUT DOMAIN ONLY ═══
    //
    // `/entry/full` above deliberately carries only what the BUYER JOIN needs
    // (pid, her price, status) — it feeds `GET /s/{slug}`, so adding economics to
    // it would put `markup` and `resellerCommission` one careless spread away
    // from a customer surface. Quoting needs strictly more: M and C, because
    // `decideIssueQuote` derives B = customerPriceFcfa − M and refuses outright
    // when C was never frozen. Hence a SEPARATE route, returning the entry as
    // stored — the authority record itself, not a projection of it.
    //
    // NOT A BUYER SURFACE, AND STRUCTURALLY CANNOT BECOME ONE: the whole
    // `/listings*` surface is key-gated at the composition root
    // (LISTING-READ-GATE-1) for exactly the reason this route exists — with her
    // displayed price in hand, M yields the supplier's base B by subtraction.
    // The checkout router reaches it IN-PROCESS through the same shim the buyer
    // join uses, and what it hands back to a browser is `toBuyerQuoteView`.
    if (request.method === 'GET' && pathname === '/entry/economics') {
      const entry = await this.state.storage.get<ListingEntry>(ENTRY_KEY);
      if (!entry) return Response.json({ error: 'not_found' }, { status: 404 });
      return Response.json(entry);
    }
    // ── pid-pointer role (idFromName('pid:{storefrontId}:{pid}')) ────────────
    // "WHICH LISTING SELLS THIS PID, IN THIS SHOP" — the operational lookup, and
    // the ONLY question the index is ever asked. It is not a second answer to
    // "what is in her shop": curatedItems is that, and is authoritative for the
    // buyer. Scoped by storefront because two resellers may list the same product.
    if (request.method === 'PUT' && pathname === '/pid-pointer') {
      let ptr: { listingId?: string };
      try {
        ptr = (await request.json()) as { listingId?: string };
      } catch {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      if (typeof ptr.listingId !== 'string') return Response.json({ error: 'malformed' }, { status: 400 });
      await this.state.storage.put(PID_POINTER_KEY, { listingId: ptr.listingId });
      return Response.json({ ok: true });
    }
    if (request.method === 'GET' && pathname === '/pid-pointer') {
      const ptr = await this.state.storage.get<{ listingId: string }>(PID_POINTER_KEY);
      if (!ptr) return Response.json({ error: 'not_found' }, { status: 404 });
      return Response.json(ptr);
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  }
}

interface Env {
  LISTING: DurableObjectNamespace;
}

const stub = (env: Env, listingId: string): DurableObjectStub =>
  env.LISTING.get(env.LISTING.idFromName(listingId));
/** The pid pointer instance for THIS shop's product (Shape C, same as slug). */
const pidStub = (env: Env, storefrontId: string, pid: string): DurableObjectStub =>
  env.LISTING.get(env.LISTING.idFromName(`pid:${storefrontId}:${pid}`));
const forward = async (res: Response): Promise<Response> =>
  new Response(await res.text(), { status: res.status, headers: { 'Content-Type': 'application/json' } });

/**
 * Router — the durable listing surface used by DurableListingStore:
 *   POST /listings                 publish (idempotent on command_id)
 *   POST /listings/:id/hide        auto-hide
 *   GET  /listings/:id             the raw canon ResellerListing (or 404)
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (request.method === 'POST' && pathname === '/listings') {
      const cmd = (await request.clone().json().catch(() => null)) as PublishListingCommand | null;
      if (cmd == null || typeof cmd.listingId !== 'string') {
        return Response.json({ error: 'malformed' }, { status: 400 });
      }
      // DURCISSEMENT-SERVICE-1 (AUDIT-SHOP-2 F-65) — the SERVER stamps the clock:
      // the event's `serverTime` used to be whatever the client wrote in `at`.
      const res = await stub(env, cmd.listingId).fetch(
        new Request('https://do/entry/publish', { method: 'POST', body: JSON.stringify({ ...cmd, at: new Date().toISOString() }) }),
      );
      const decision = (await res.clone().json().catch(() => null)) as { status?: string } | null;
      // PAYER-TIENT-1 — on the replay too: a publish whose pointer write was
      // lost (the decision saved, the next step never ran) is finished by her
      // retry, which the listing answers `idempotent`. The write is a PUT of
      // the same value, so writing it again changes nothing.
      if (decision?.status === 'published' || decision?.status === 'idempotent') {
        // The pid pointer is the LOOKUP that resolves a pid to its listing — same
        // namespace, so it belongs here. The MEMBERSHIP statement (appending the
        // pid to her canon curatedItems) is CROSS-AGGREGATE and is therefore made
        // at the composition root (worker/index.ts), which holds both namespaces;
        // this router deliberately depends on LISTING alone, so the standalone
        // listing worker keeps working.
        await pidStub(env, cmd.storefrontId, cmd.productVersionId).fetch(
          new Request('https://do/pid-pointer', { method: 'PUT', body: JSON.stringify({ listingId: cmd.listingId }) }),
        );
      }
      return forward(res);
    }

    let m = /^\/listings\/([^/]+)\/hide$/.exec(pathname);
    if (m && request.method === 'POST') {
      const listingId = decodeSur(m[1]!);
      if (listingId === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const args = (await request.clone().json().catch(() => ({}))) as Partial<HideArgs>;
      const res = await stub(env, listingId).fetch(
        new Request('https://do/entry/hide', { method: 'POST', body: JSON.stringify({ ...args, listingId, at: new Date().toISOString() }) }),
      );
      return forward(res);
    }

    m = /^\/listings\/by-pid\/([^/]+)\/([^/]+)$/.exec(pathname);
    if (m && request.method === 'GET') {
      const storefrontId = decodeSur(m[1]!);
      const pid = decodeSur(m[2]!);
      if (storefrontId === null || pid === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const ptrRes = await pidStub(env, storefrontId, pid).fetch(new Request('https://do/pid-pointer'));
      if (ptrRes.status === 404) return Response.json({ error: 'not_found' }, { status: 404 });
      const ptr = (await ptrRes.json()) as { listingId: string };
      const entryRes = await stub(env, ptr.listingId).fetch(new Request('https://do/entry/full'));
      // an orphaned pointer reads as the SAME honest not-found — the join then
      // OMITS the pid rather than papering over the inconsistency.
      if (entryRes.status === 404) return Response.json({ error: 'not_found' }, { status: 404 });
      return forward(entryRes);
    }

    // SP3.2a — the CHECKOUT read: pid pointer → the stored entry WITH its frozen
    // economics (M and C). Same pointer hop as `by-pid` above and the same
    // orphaned-pointer rule: an unresolvable pid is the honest not-found, which
    // the checkout core turns into the named `listing_unknown` refusal. Behind
    // the `/listings*` key gate like everything else on this surface.
    m = /^\/listings\/by-pid\/([^/]+)\/([^/]+)\/economics$/.exec(pathname);
    if (m && request.method === 'GET') {
      const storefrontId = decodeSur(m[1]!);
      const pid = decodeSur(m[2]!);
      if (storefrontId === null || pid === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const ptrRes = await pidStub(env, storefrontId, pid).fetch(new Request('https://do/pid-pointer'));
      if (ptrRes.status === 404) return Response.json({ error: 'not_found' }, { status: 404 });
      const ptr = (await ptrRes.json()) as { listingId: string };
      const entryRes = await stub(env, ptr.listingId).fetch(new Request('https://do/entry/economics'));
      if (entryRes.status === 404) return Response.json({ error: 'not_found' }, { status: 404 });
      return forward(entryRes);
    }

    m = /^\/listings\/([^/]+)$/.exec(pathname);
    if (m && request.method === 'GET') {
      const listingId = decodeSur(m[1]!);
      if (listingId === null) return Response.json({ error: 'not_found' }, { status: 404 });
      const res = await stub(env, listingId).fetch(new Request('https://do/entry'));
      return forward(res);
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  },
};
