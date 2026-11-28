/**
 * RESTAURATION-1 — THE OBJECT SIDE OF THE REWIND, the same in every Durable
 * Object class this Worker hosts (Execution Contract §7.4: « Durable Object
 * recovery … A backup never restored in a drill does not count »).
 *
 * Each class checks `estRestauration` FIRST in its `fetch()`, before any of
 * its own routes, and nothing else in the class changes. Only the Worker's
 * `/ops/restauration` door builds these paths, behind the founder's one-run
 * key; the Worker answers 404 to any incoming path holding the prefix, so no
 * pass-through route can carry a caller here.
 *
 * It rewinds STORAGE only: it writes no money record, no custody fact and no
 * event (Ten Laws #2 and #3). Imports nothing, so the attribution-lock bundle
 * that also carries it stays exactly what it was plus this file.
 */

const PREFIXE = '/__restauration/';

export function estRestauration(request: Request): boolean {
  return new URL(request.url).pathname.startsWith(PREFIXE);
}

const introuvable = (): Response => Response.json({ ok: false, raison: 'introuvable' }, { status: 404 });
/** Local dev's storage has no point-in-time recovery: refused by name, never a made-up bookmark. */
const indisponible = (): Response => Response.json({ ok: false, raison: 'restauration_indisponible' }, { status: 501 });

export async function restauration(request: Request, state: DurableObjectState): Promise<Response> {
  const action = new URL(request.url).pathname.slice(PREFIXE.length);
  if (request.method !== 'POST' || (action !== 'regarder' && action !== 'restaurer' && action !== 'redemarrer')) {
    return introuvable();
  }
  if (action === 'redemarrer') {
    // The reset ends this call with no answer; the door reads the thrown call as done.
    state.abort('restauration');
    // Reached only if the runtime did not reset the object: say so, never « restarted ».
    return indisponible();
  }
  const corps = (await request.json().catch(() => null)) as { instant?: unknown; marque?: unknown } | null;
  try {
    if (action === 'regarder') {
      const maintenant = await state.storage.getCurrentBookmark();
      if (typeof corps?.instant !== 'string') return Response.json({ ok: true, maintenant });
      const aInstant = await state.storage.getBookmarkForTime(new Date(corps.instant));
      return Response.json({ ok: true, maintenant, aInstant });
    }
    // No abort here: the bookmark to undo with must reach the caller first.
    const retour = await state.storage.onNextSessionRestoreBookmark(typeof corps?.marque === 'string' ? corps.marque : '');
    return Response.json({ ok: true, retour });
  } catch {
    return indisponible();
  }
}
