import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpComptePort } from '../src/compte/port';
import { articlesDus, garderSession, liensDus } from '../src/compte/garde';
import { creerSynchroArticles } from '../src/compte/articles';
import { creerRattacheur } from '../src/compte/entree';

/**
 * ═══ WHEN HER ADDRESS HAS ASKED TOO MUCH IN ONE MINUTE ═══
 *
 * The service puts a per-address ceiling on every door that carries her
 * session; past it the door answers `429 {ok:false, reason:'too_many_requests'}`
 * and the ceiling lifts within the minute (certified to the real Worker:
 * storefront-service `plafond-sessions.e2e`). That answer decides nothing, so
 * what her phone owes her account stays owed: a heart or a panier change, and
 * the link of a paid order to « Mes commandes ». Once the minute passes, the
 * next try sends it. A refusal the book makes BY NAME still ends the debt.
 *
 * Through the REAL account port (`httpComptePort`); only `fetch` is faked.
 */

const memoire = (): Storage => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  } as Storage;
};

const SESSION = 'SPC-ABCD-EFGH-IJKL-MNOP';
const attendre = () => new Promise((ok) => setTimeout(ok, 0));
afterEach(() => vi.unstubAllGlobals());

const PLAFOND = () => Response.json({ ok: false, reason: 'too_many_requests' }, { status: 429, headers: { 'Retry-After': '60' } });

/** The account doors behind the ceiling: while `actif`, every call meets it. */
function service(reponse: (chemin: string) => Response) {
  const etat = { actif: false, appels: [] as { chemin: string; corps: unknown }[] };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const chemin = new URL(url).pathname;
    etat.appels.push({ chemin, corps: JSON.parse(init.body as string) as unknown });
    return etat.actif ? PLAFOND() : reponse(chemin);
  });
  return etat;
}
const port = httpComptePort('https://svc/api');

describe('her hearts and her panier: a change the ceiling turns back stays owed', () => {
  it('the ceiling answers: the change is still owed; after the minute the next try sends it and it is owed no more', async () => {
    const local = memoire();
    garderSession(local, { session: SESSION, prenom: 'Awa' });
    const svc = service(() => Response.json({ ok: true, panier: [], favoris: [] }));
    svc.actif = true;
    const s = creerSynchroArticles(port, local, memoire());
    s.noter('favoris', 'aicha-4821', 'pv-1', true);
    await attendre();
    expect(svc.appels.map((a) => a.chemin), 'the change reached the door').toEqual(['/api/buyer/articles']);
    expect(articlesDus(local, undefined).map((d) => d.pid), 'turned back by the ceiling: still owed').toEqual(['pv-1']);

    svc.actif = false;
    s.envoyer();
    await attendre();
    expect(svc.appels).toHaveLength(2);
    expect(svc.appels[1]!.corps).toEqual({ operations: [{ liste: 'favoris', action: 'ajouter', slug: 'aicha-4821', pid: 'pv-1' }] });
    expect(articlesDus(local, undefined)).toEqual([]);
  });

  it('control · a refusal the book makes by name still ends the debt', async () => {
    const local = memoire();
    garderSession(local, { session: SESSION, prenom: 'Awa' });
    service(() => Response.json({ ok: false, reason: 'bad_field', field: 'operations' }, { status: 400 }));
    creerSynchroArticles(port, local, memoire()).noter('panier', 'aicha-4821', 'pv-1', true);
    await attendre();
    expect(articlesDus(local, undefined)).toEqual([]);
  });
});

describe('« Mes commandes »: the link of a paid order the ceiling turns back stays owed', () => {
  it('the ceiling answers the « paid » link: still owed; the next « paid » after the minute sends it, and it is owed no more', async () => {
    const local = memoire();
    const onglet = memoire();
    garderSession(local, { session: SESSION, prenom: 'Awa' });
    const svc = service(() => Response.json({ ok: true, commandes: [] }));
    const rattacher = creerRattacheur(port, local, onglet);
    rattacher({ orderId: 'ord-1', buyerRef: 'r1' });
    svc.actif = true;
    rattacher({ orderId: 'ord-1', buyerRef: 'r1', payee: true });
    await attendre();
    expect(svc.appels.map((a) => a.chemin), 'the link reached the door').toEqual(['/api/buyer/orders']);
    expect(liensDus(local, onglet).map((l) => l.orderId), 'turned back by the ceiling: still owed').toEqual(['ord-1']);

    svc.actif = false;
    rattacher({ orderId: 'ord-1', buyerRef: 'r1', payee: true });
    await attendre();
    expect(svc.appels).toHaveLength(2);
    expect(svc.appels[1]!.corps).toEqual({ ajouter: [{ orderId: 'ord-1', buyerRef: 'r1' }] });
    expect(liensDus(local, onglet)).toEqual([]);
  });

  it('control · a refusal the book makes by name still ends the debt', async () => {
    const local = memoire();
    const onglet = memoire();
    garderSession(local, { session: SESSION, prenom: 'Awa' });
    service(() => Response.json({ ok: false, reason: 'bad_field', field: 'ajouter' }, { status: 400 }));
    const rattacher = creerRattacheur(port, local, onglet);
    rattacher({ orderId: 'ord-1', buyerRef: 'r1' });
    rattacher({ orderId: 'ord-1', buyerRef: 'r1', payee: true });
    await attendre();
    expect(liensDus(local, onglet)).toEqual([]);
  });
});
