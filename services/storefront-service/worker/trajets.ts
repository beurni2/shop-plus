/**
 * ═══ TRAJETS-1 — HOW LONG A REQUEST WAITS FOR ITS RECORDS ═══
 *
 * This Worker runs in the data centre nearest the caller; its records (the
 * Durable Objects) live where Cloudflare placed each one, which may be another
 * continent. Every call to one is a trip, and trips made one after another add
 * up. This counts them, per request, on the request's own log line — so the
 * real distance is read off a normal day instead of guessed:
 *
 *   objectCalls   calls made to records
 *   objectTrips   trips in a row: calls in flight together are one
 *   objectMinMs   the quickest call — the closest figure to the bare distance
 *   objectMaxMs   the slowest
 *   objectWaitMs  the time spent with at least one call in flight
 *
 * It asks nothing and adds no call. On the platform the clock moves only while
 * a request waits, which is exactly what is measured here. A record's own
 * calls to other records are not seen: they are its time, inside its call.
 */
interface EspaceObjets {
  idFromName(nom: string): unknown;
  get(...args: never[]): object;
}
interface Stub {
  fetch(...args: unknown[]): Promise<Response>;
}

export type BilanTrajets =
  | Record<string, never>
  | { objectCalls: number; objectTrips: number; objectMinMs: number; objectMaxMs: number; objectWaitMs: number };

/**
 * Read on the prototype: a service binding answers ANY property asked of it with
 * a callable (a remote method it might have), `idFromName` included.
 */
const estEspace = (v: unknown): v is EspaceObjets =>
  typeof v === 'object' && v !== null && 'idFromName' in Object.getPrototypeOf(v);

/** The same bindings, with every call to a record timed; `bilan` is what the request cost so far. */
export function mesurerTrajets<E extends object>(env: E): { env: E; bilan: () => BilanTrajets } {
  let appels = 0;
  let trajets = 0;
  let min = Infinity;
  let max = 0;
  let attente = 0;
  let enVol = 0;
  let depart = 0;

  const chronometrer = async (appel: () => Promise<Response>): Promise<Response> => {
    const debut = Date.now();
    appels += 1;
    if (enVol === 0) {
      trajets += 1;
      depart = debut;
    }
    enVol += 1;
    try {
      return await appel();
    } finally {
      const fin = Date.now();
      min = Math.min(min, fin - debut);
      max = Math.max(max, fin - debut);
      enVol -= 1;
      if (enVol === 0) attente += fin - depart;
    }
  };
  // The runtime's handles refuse a method called on anything but themselves.
  const objet = (stub: object): object =>
    new Proxy(stub, {
      get: (cible, cle) =>
        cle === 'fetch'
          ? (...args: Parameters<Stub['fetch']>) => chronometrer(() => (cible as Stub).fetch(...args))
          : Reflect.get(cible, cle, cible),
    });
  const espace = (ns: EspaceObjets): EspaceObjets =>
    new Proxy(ns, {
      get: (cible, cle) => {
        if (cle === 'get') return (...args: never[]) => objet(cible.get(...args));
        const v: unknown = Reflect.get(cible, cle, cible);
        return typeof v === 'function' ? v.bind(cible) : v;
      },
    });

  const mesure = Object.fromEntries(Object.entries(env).map(([nom, v]) => [nom, estEspace(v) ? espace(v) : v])) as E;
  return {
    env: mesure,
    bilan: () =>
      appels === 0
        ? {}
        : {
            objectCalls: appels,
            objectTrips: trajets,
            objectMinMs: min === Infinity ? 0 : min,
            objectMaxMs: max,
            // One failed call ends the request while others may still be out.
            objectWaitMs: enVol === 0 ? attente : attente + Date.now() - depart,
          },
  };
}

/** The data centre that took the request, in its three-letter form or not at all. */
export function centreDe(request: Request): { colo?: string } {
  const colo = (request as { cf?: { colo?: unknown } | null }).cf?.colo;
  return typeof colo === 'string' && /^[A-Z]{3}$/.test(colo) ? { colo } : {};
}
