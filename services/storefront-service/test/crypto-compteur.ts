import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Miniflare } from 'miniflare';

/**
 * ═══ STATED STAND-IN — the runtime's WebCrypto, watched from outside the app ═══
 *
 * The shipped bundle is loaded AS IS, behind a thin entry module that
 * re-exports every class and its default handler unchanged, and adds one door
 * for the test, `/__crypto`. No app code is replaced: only the runtime's own
 * `crypto.subtle.deriveBits` and `crypto.subtle.digest` are wrapped, on their
 * prototype (the Worker and its Durable Objects share one isolate, so the
 * objects see the same wrap).
 *
 * Its bound, written here: it never changes a result. It counts each call,
 * and, when given a pause, hands back each result only after a real timer of
 * that many ms — a pause a busy runtime may take. Local workerd derives on
 * the calling thread with no pause at all, so without it two requests to one
 * object never interleave around this work; with it they can, as they may
 * live. Nothing else is touched.
 */

export interface CompteCrypto {
  readonly deriveBits: number;
  readonly digest: number;
  readonly pauseMs: number;
}

const ENTREE = `
const proto = Object.getPrototypeOf(crypto.subtle);
const vrais = { deriveBits: proto.deriveBits, digest: proto.digest };
const etat = { deriveBits: 0, digest: 0, pauseMs: 0 };
for (const nom of ['deriveBits', 'digest']) {
  proto[nom] = async function (...args) {
    etat[nom] += 1;
    const resultat = await vrais[nom].apply(this, args);
    if (etat.pauseMs > 0) await new Promise((ok) => setTimeout(ok, etat.pauseMs));
    return resultat;
  };
}
import produit from './worker.mjs';
export * from './worker.mjs';
export default {
  ...produit,
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname === '/__crypto') {
      if (request.method === 'POST') etat.pauseMs = (await request.json()).pauseMs;
      return Response.json(etat);
    }
    return produit.fetch(request, env, ctx);
  },
};
`;

/** The Miniflare module options for the bundle behind the watching entry. */
export function modulesAvecCrypto(script: string): { modulesRoot: string; modules: { type: 'ESModule'; path: string; contents: string }[] } {
  const bundle = resolve(script);
  const racine = dirname(bundle);
  if (!bundle.endsWith('/worker.mjs')) throw new Error(`modulesAvecCrypto: expected the worker.mjs bundle, got ${bundle}`);
  return {
    modulesRoot: racine,
    modules: [
      { type: 'ESModule', path: join(racine, '__entree-crypto.mjs'), contents: ENTREE },
      { type: 'ESModule', path: bundle, contents: readFileSync(bundle, 'utf8') },
    ],
  };
}

export async function compteCrypto(mf: Miniflare): Promise<CompteCrypto> {
  return (await (await mf.dispatchFetch('http://c/__crypto')).json()) as CompteCrypto;
}

export async function pauseCrypto(mf: Miniflare, pauseMs: number): Promise<void> {
  const res = await mf.dispatchFetch('http://c/__crypto', { method: 'POST', body: JSON.stringify({ pauseMs }) });
  if (((await res.json()) as CompteCrypto).pauseMs !== pauseMs) throw new Error('pauseCrypto: the pause was not set');
}
