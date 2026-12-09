import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { Miniflare } from 'miniflare';
import { afterAll, describe, expect, it } from 'vitest';
import { OPS_SECRET, boutiqueDe, cleC, seance } from './seance';

/**
 * A CREATE SENT AGAIN FOR THE SHOP IT ALREADY MADE GETS THAT SHOP BACK.
 *
 * Her app may send the same create twice (an answer lost on the way, a retry).
 * For the shop that very command made, the answer is the shop as it stands —
 * never a refusal from rules written after it was made. Another command for
 * that shop keeps its own answer.
 *
 * The shop is one an earlier release made: its name, « Awa 7012 3456 », was
 * accepted then and is refused now. No door of today's Worker stores that
 * name, so the walk puts it where that release left it: the shop's own stored
 * record and its directory row, on disk, between two runs of the real built
 * Worker over the same storage. Everything else crosses the real doors.
 */

const SCRIPT = 'dist/worker/worker.mjs';
const persist = mkdtempSync(join(tmpdir(), 'creation-rejouee-'));
const NOM_ANCIEN = 'Awa 7012 3456';
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');

const monde = () =>
  new Miniflare({
    modules: true,
    scriptPath: SCRIPT,
    durableObjects: { STOREFRONT: 'StorefrontDO', LISTING: 'ListingDO', COMPTES: 'ResellerAccountsDO' },
    durableObjectsPersist: persist,
    bindings: { CHECKOUT_OPS_SECRET: OPS_SECRET },
  });
afterAll(() => rmSync(persist, { recursive: true, force: true }));

const sqlites = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sqlites(join(dir, e.name)) : e.name.endsWith('.sqlite') ? [join(dir, e.name)] : [],
  );
/** Every stored value under `cle` in the shop objects' own files. */
function lire(cle: string): { fichier: string; valeur: unknown }[] {
  const out: { fichier: string; valeur: unknown }[] = [];
  for (const fichier of sqlites(join(persist, '-StorefrontDO'))) {
    const db = new DatabaseSync(fichier);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_cf_KV'").all();
    const ligne = tables.length === 0 ? undefined : (db.prepare('SELECT value FROM _cf_KV WHERE key = ?').get(cle) as { value: Uint8Array } | undefined);
    if (ligne !== undefined) out.push({ fichier, valeur: deserialize(Buffer.from(ligne.value)) });
    db.close();
  }
  return out;
}
function ecrire(fichier: string, cle: string, valeur: unknown): void {
  const db = new DatabaseSync(fichier);
  db.prepare('UPDATE _cf_KV SET value = ? WHERE key = ?').run(serialize(valeur), cle);
  db.close();
}

type Entree = { createCommandId: string; storefront: { id: string; name: string } };
type Ligne = { id: string; slug: string; name: string };

describe('a create sent again for the shop it made', () => {
  it('gets that shop back as it stands, even when today’s rules would refuse its name; another command keeps its own answer', async () => {
    // ── her shop is made on the real doors (today's take only an allowed name)…
    const avant = monde();
    const S = await seance(avant, 'rejoue');
    const B = boutiqueDe(S, 'AWA');
    const commande = {
      commandId: 'cmd-rejoue-1', id: B.id, resellerId: S.accountId, shortCode: B.shortCode, name: NOM_ANCIEN,
      zone: 'Ouagadougou', category: 'Général', correlationId: 'corr-rejoue-1',
    };
    const cree = await avant.dispatchFetch('http://c/storefronts', { method: 'POST', headers: S.bearer, body: JSON.stringify({ ...commande, name: 'Chez Awa' }) });
    expect(cree.status, await cree.text()).toBe(200);
    await avant.dispose();

    // …then given the name the earlier release accepted, in its record and its directory row.
    const [entree] = lire('storefront-entry').filter((e) => (e.valeur as Entree).storefront.id === B.id);
    expect(entree, 'her shop’s stored record').toBeDefined();
    const stockee = { ...(entree!.valeur as Entree), storefront: { ...(entree!.valeur as Entree).storefront, name: NOM_ANCIEN } };
    ecrire(entree!.fichier, 'storefront-entry', stockee);
    const [index] = lire('index-list');
    ecrire(index!.fichier, 'index-list', (index!.valeur as Ligne[]).map((l) => (l.id === B.id ? { ...l, name: NOM_ANCIEN } : l)));

    // ── today's release, over the same storage
    const mf = monde();
    try {
      const encore = await mf.dispatchFetch('http://c/storefronts', { method: 'POST', headers: S.bearer, body: JSON.stringify(commande) });
      const corps = (await encore.json()) as { status?: string; storefront?: unknown };
      expect({ http: encore.status, status: corps.status }, JSON.stringify(corps)).toEqual({ http: 200, status: 'idempotent' });
      expect(corps.storefront, 'the shop as it stands').toEqual(stockee.storefront);

      // CONTROL — another command for that shop keeps its own answer: today's rules on what it carries.
      const autre = await mf.dispatchFetch('http://c/storefronts', { method: 'POST', headers: S.bearer, body: JSON.stringify({ ...commande, commandId: 'cmd-rejoue-2' }) });
      expect({ http: autre.status, corps: await autre.json() }).toEqual({ http: 422, corps: { status: 'refused', reason: 'name_carries_contact' } });

      // The shop object's own create-command read has no public road: the Worker
      // answers it as any path it does not know (its health handler's not-found).
      const publique = await mf.dispatchFetch('http://c/entry/create-command', { headers: S.bearer });
      expect({ http: publique.status, corps: await publique.json() }, 'no public road to the create command').toEqual({
        http: 404,
        corps: { service: 'storefront-service', status: 'not_found' },
      });

      const annuaire = (await (await mf.dispatchFetch('http://c/storefronts', { headers: cleC })).json()) as Ligne[];
      expect(annuaire.filter((l) => l.id === B.id).map((l) => l.name), 'her directory row').toEqual([NOM_ANCIEN]);
    } finally {
      await mf.dispose();
    }
    // THE LEDGER: her stored record is exactly what that release left.
    expect(lire('storefront-entry').find((e) => (e.valeur as Entree).storefront.id === B.id)?.valeur, 'her stored shop, unchanged').toEqual(stockee);
  }, 60_000);
});
