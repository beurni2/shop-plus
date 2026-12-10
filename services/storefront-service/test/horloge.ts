import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Miniflare } from 'miniflare';

/**
 * ═══ STATED STAND-IN — the runtime's clock, moved from outside the app ═══
 *
 * The shipped bundle is loaded AS IS, behind a thin entry module that
 * re-exports every class and its default handler unchanged, and adds one door
 * for the test, `/__horloge`. No app code is replaced: only the runtime's own
 * `Date` is swapped, on the isolate's global, for a subclass that reads the
 * real clock plus a shift (the Worker and its Durable Objects share one
 * isolate, so the objects see the same clock).
 *
 * Its bound, written here: it moves the time the runtime reports, and nothing
 * else. The clock keeps running at its real pace from wherever it is set;
 * `Date.parse`, `new Date(x)` and every method are the real ones. It cannot
 * reach a timer, an alarm or a storage expiry — none of which the accounts
 * book uses.
 */

const ENTREE = `
const VraieDate = Date;
const etat = { decalageMs: 0 };
class DateDecalee extends VraieDate {
  constructor(...args) {
    if (args.length === 0) super(VraieDate.now() + etat.decalageMs);
    else super(...args);
  }
  static now() {
    return VraieDate.now() + etat.decalageMs;
  }
}
globalThis.Date = DateDecalee;
import produit from './worker.mjs';
export * from './worker.mjs';
export default {
  ...produit,
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname === '/__horloge') {
      if (request.method === 'POST') etat.decalageMs = VraieDate.parse((await request.json()).a) - VraieDate.now();
      return Response.json({ maintenant: new Date().toISOString() });
    }
    return produit.fetch(request, env, ctx);
  },
};
`;

/** The Miniflare module options for the bundle behind the clock entry. */
export function modulesAvecHorloge(script: string): { modulesRoot: string; modules: { type: 'ESModule'; path: string; contents: string }[] } {
  const bundle = resolve(script);
  const racine = dirname(bundle);
  if (!bundle.endsWith('/worker.mjs')) throw new Error(`modulesAvecHorloge: expected the worker.mjs bundle, got ${bundle}`);
  return {
    modulesRoot: racine,
    modules: [
      { type: 'ESModule', path: join(racine, '__entree-horloge.mjs'), contents: ENTREE },
      { type: 'ESModule', path: bundle, contents: readFileSync(bundle, 'utf8') },
    ],
  };
}

/** Set the runtime's clock to `iso`; it runs on from there. Answers the time the runtime now reads. */
export async function reglerHorloge(mf: Miniflare, iso: string): Promise<string> {
  const res = await mf.dispatchFetch('http://c/__horloge', { method: 'POST', body: JSON.stringify({ a: iso }) });
  const { maintenant } = (await res.json()) as { maintenant: string };
  const ecart = Date.parse(maintenant) - Date.parse(iso);
  if (!(ecart >= 0 && ecart < 5_000)) throw new Error(`reglerHorloge: asked ${iso}, the runtime reads ${maintenant}`);
  return maintenant;
}
