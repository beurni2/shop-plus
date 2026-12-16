import type { Miniflare } from 'miniflare';

/**
 * ═══ THE RIDER AT HER DOOR, AS SÉRA RECORDS IT ═══
 *
 * The door payment opens only once Séra has recorded the rider at her door
 * (the founder's choice A, 2026-12-16): before it, a door
 * charge is refused `rider_not_arrived`, for one article and for a package.
 *
 * This writes the arrival the way Séra's `/fulfillment/transit` door does:
 * the composition root checks Séra's credential and forwards `{stage, at}` to
 * the order's own `/entry/transit`, first fact wins. The route and its
 * credential are walked in their own tests (`cles-paiement`, `garde-route`,
 * `messages-partages`, `arrivee-porte`); a walk whose subject is the door
 * payment writes the arrival here, before her door, as Séra would.
 */
export async function arriveeALaPorte(mf: Miniflare, orderId: string, at: string = new Date().toISOString()): Promise<void> {
  const ns = await mf.getDurableObjectNamespace('ORDER');
  const res = await ns.get(ns.idFromName(orderId)).fetch('https://do/entry/transit', {
    method: 'POST',
    body: JSON.stringify({ stage: 'arrivee', at }),
  });
  const text = await res.text();
  if (res.status !== 200) throw new Error(`setup: arrivee ${orderId} ${res.status} ${text}`);
}
