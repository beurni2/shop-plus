import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { unstable_readConfig } from 'wrangler';
import { afterAll, describe, expect, it } from 'vitest';
import { RESELLER_ACCOUNTS_NAME } from '../worker/reseller-accounts-do';
import { MOT_DE_PASSE, OPS_SECRET } from './seance';

/**
 * The fresh start is over (founder's card 2026-12-13, « Yes, remove them »):
 * the erase door, its run and its driver are gone. Asked of the REAL bundle
 * under workerd: even with the old one-run key set on the Worker, the door's
 * address answers exactly what an address that never existed answers, from
 * outside and inside every book (the reseller book that holds the account
 * included), with every key the Worker knows; a reseller account and a photo
 * stay.
 */

const LIMITE = 90_000;
const ANCIENNE = 'test-retiree-ancienne-cle';
const CLES = {
  PROGRESS_WRITE_SECRET: 'test-retiree-progress',
  SERA_PROGRESS_SECRET: 'test-retiree-sera-progress',
  PAYMENT_WEBHOOK_SECRET: 'test-retiree-webhook',
  SANDBOX_CONFIRM_SECRET: 'test-retiree-sandbox',
  RESTAURATION_CLE: 'test-retiree-restauration',
};
const ACTIONS = ['effacer', 'redemarrer', 'lire'] as const;
const RACINE = join(import.meta.dirname, '..', '..', '..');
const PHOTO = 'storefronts/sf-0001/cover/p.png';

const cfg = unstable_readConfig({ config: 'wrangler.toml' });
const SQLITE = new Set((cfg.migrations ?? []).flatMap((m) => m.new_sqlite_classes ?? []));
const LIAISONS = cfg.durable_objects.bindings.filter((b) => SQLITE.has(b.class_name));
// Every book under a name nothing uses, and the reseller book under the name that holds her account.
const LIVRES: [string, string][] = [...LIAISONS.map((b): [string, string] => [b.name, 'livre']), ['COMPTES', RESELLER_ACCOUNTS_NAME]];

const dir = mkdtempSync(join(tmpdir(), 'remise-retiree-'));
const mf = new Miniflare({
  modules: true,
  scriptPath: 'dist/worker/worker.mjs',
  durableObjects: Object.fromEntries(LIAISONS.map((b) => [b.name, { className: b.class_name, useSQLite: true }])),
  durableObjectsPersist: dir,
  r2Buckets: ['BUCKET'],
  r2Persist: join(dir, 'r2'),
  bindings: { ...CLES, REMISE_A_ZERO_CLE: ANCIENNE, CHECKOUT_OPS_SECRET: OPS_SECRET, MEDIA_PUBLIC_BASE: 'https://storefront-service.example.workers.dev' },
});
afterAll(async () => {
  await mf.dispose().catch(() => undefined);
  rmSync(dir, { recursive: true, force: true });
}, LIMITE);

async function poste(chemin: string, entetes: Record<string, string>, corps?: unknown): Promise<{ status: number; text: string }> {
  const res = await mf.dispatchFetch(`http://c${chemin}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...entetes },
    ...(corps !== undefined ? { body: JSON.stringify(corps) } : {}),
  });
  return { status: res.status, text: await res.text() };
}

const COMPTE = { name: 'Awa Traoré retiree', email: 'retiree0001@example.bf', phone: '+226 70 00 01 00', password: MOT_DE_PASSE };
const connexion = async (): Promise<number> => (await poste('/reseller/login', {}, { email: COMPTE.email, password: COMPTE.password })).status;

describe('the fresh-start door is gone from storefront-service', () => {
  it(
    'with the old key still set, its address answers as an address that never existed, outside and inside every book, and nothing is emptied',
    async () => {
      await mf.ready;
      const inscrite = await poste('/reseller/signup', {}, COMPTE);
      expect(inscrite.status, inscrite.text).toBe(200);
      expect(await connexion()).toBe(200);
      const bucket = await mf.getR2Bucket('BUCKET');
      await bucket.put(PHOTO, new Uint8Array([1]));

      expect(LIAISONS.some((b) => b.name === 'COMPTES'), 'the reseller book is among the books asked').toBe(true);
      for (const cle of [ANCIENNE, OPS_SECRET, ...Object.values(CLES)]) {
        const entetes = { Authorization: `Bearer ${cle}` };
        for (const [liaison, nom] of LIVRES) {
          const ns = await mf.getDurableObjectNamespace(liaison);
          const id = ns.idFromName(nom).toString();
          for (const action of ACTIONS) {
            const corps = { classe: liaison, id, action };
            expect(await poste('/ops/remise-a-zero', entetes, corps), `${liaison} ${nom} ${action}`).toStrictEqual(
              await poste('/ops/porte-qui-n-a-jamais-existe', entetes, corps),
            );
          }
        }
        for (const action of ['vider-photos', 'compter-photos']) {
          expect(await poste('/ops/remise-a-zero', entetes, { action }), action).toStrictEqual(await poste('/ops/porte-qui-n-a-jamais-existe', entetes, { action }));
        }
        for (const action of ACTIONS) {
          expect(await poste(`/__remise-a-zero/${action}`, entetes), `/__remise-a-zero/${action}`).toStrictEqual(
            await poste(`/__porte-qui-n-a-jamais-existe/${action}`, entetes),
          );
        }
      }

      // Inside: each book is asked at the path the Worker used to forward, beside a path no book ever knew.
      for (const [liaison, nom] of LIVRES) {
        const ns = await mf.getDurableObjectNamespace(liaison);
        const objet = ns.get(ns.idFromName(nom));
        for (const action of ACTIONS) {
          const a = await objet.fetch(`http://o/__remise-a-zero/${action}`, { method: 'POST' });
          const b = await objet.fetch(`http://o/__porte-qui-n-a-jamais-existe/${action}`, { method: 'POST' });
          expect({ status: a.status, text: await a.text() }, `${liaison} ${nom} ${action}`).toStrictEqual({ status: b.status, text: await b.text() });
        }
      }

      expect(await connexion(), 'her account is still there').toBe(200);
      expect(await bucket.head(PHOTO), 'the photo is still there').not.toBeNull();
    },
    LIMITE,
  );

  it('its run and its driver are gone from the repository', () => {
    expect(existsSync(join(RACINE, '.github', 'workflows', 'remise-a-zero.yml'))).toBe(false);
    expect(existsSync(join(RACINE, 'scripts', 'remise-a-zero.mjs'))).toBe(false);
  });
});
