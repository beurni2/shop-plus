import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * scripts/site-answers.sh, the REAL script under the real bash and curl, against
 * a small site on this machine. Only `sleep` is stood in (the wait between two
 * tries). pwa-preview asks it of the rehearsal copy, then of the site: what it
 * passes is what buyers get, so each way a build can be wrong is asked here.
 */

const SCRIPT = join(import.meta.dirname, '../../../scripts/site-answers.sh');
const FACE = '<!doctype html><title>Shop+</title>';
const PERDUE = '<!doctype html><title>Shop+</title><script>restore()</script>';
const INCONNUE = '/v/adresse-inconnue-du-controle';

interface Reponse { statut: number; corps: string; entetes?: Record<string, string> }
type Site = (chemin: string, robot: boolean, essai: number) => Reponse;
/** This build, as the host serves it once the rollout is done. */
const bon: Site = (chemin, robot) =>
  chemin === '/' ? { statut: 200, corps: FACE } : { statut: 404, corps: PERDUE, ...(robot ? { entetes: { 'X-Apercu': 'inconnue' } } : {}) };

const ici = mkdtempSync(join(tmpdir(), 'site-answers-'));
let site: Site = bon;
let vus: string[] = [];
let essais = 0;
const serveur = createServer((req, res) => {
  const robot = /^WhatsApp\//.test(req.headers['user-agent'] ?? '');
  if (req.url === '/') essais += 1;
  vus.push(`${req.method} ${req.url}${robot ? ' (WhatsApp)' : ''}`);
  const r = site(req.url ?? '', robot, essais);
  res.writeHead(r.statut, { 'content-type': 'text/html; charset=utf-8', ...r.entetes });
  res.end(r.corps);
});
let adresse = '';

beforeAll(async () => {
  mkdirSync(join(ici, 'bin'));
  mkdirSync(join(ici, 'dist'));
  writeFileSync(join(ici, 'bin/sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  writeFileSync(join(ici, 'dist/index.html'), FACE);
  writeFileSync(join(ici, 'dist/404.html'), PERDUE);
  await new Promise<void>((r) => serveur.listen(0, '127.0.0.1', r));
  adresse = `http://127.0.0.1:${(serveur.address() as { port: number }).port}`;
});
afterAll(async () => {
  await new Promise((r) => serveur.close(r));
  rmSync(ici, { recursive: true, force: true });
});

function demander(s: Site, tries = '3'): Promise<{ code: number; sortie: string }> {
  site = s;
  vus = [];
  essais = 0;
  return new Promise((r) => {
    execFile('bash', [SCRIPT, adresse, join(ici, 'dist')], {
      env: { PATH: `${join(ici, 'bin')}:${process.env['PATH'] ?? ''}`, TRIES: tries, no_proxy: '127.0.0.1' },
    }, (err, stdout, stderr) => r({ code: err === null ? 0 : ((err as { code?: number }).code ?? 1), sortie: `${stdout}${stderr}` }));
  });
}

describe('site-answers — an address passes only when it serves this build, to a person and to a chat', () => {
  it('this build, whole: passes on the first try, with three plain reads', async () => {
    const r = await demander(bon);
    expect(r.code, r.sortie).toBe(0);
    expect(r.sortie).toContain(`ADDRESS OK — ${adresse} serves this build`);
    expect(vus).toEqual(['GET /', `GET ${INCONNUE}`, `GET ${INCONNUE} (WhatsApp)`]);
  });

  it('the rollout still on its way: waits, then passes', async () => {
    const r = await demander((c, robot, essai) => (essai < 3 ? { statut: 200, corps: 'the build before' } : bon(c, robot, essai)));
    expect(r.code, r.sortie).toBe(0);
    expect(r.sortie).toContain('attempt 2: HTTP 200, not yet this build');
  });

  it.each<[string, Site, string]>([
    ['the front page is another build', () => ({ statut: 200, corps: 'the build before' }), 'HTTP 200, not yet this build'],
    ['the front page is an error', () => ({ statut: 500, corps: FACE }), 'HTTP 500, not yet this build'],
    ['a shared link gets another page', (c, robot, e) => (c === '/' ? bon(c, robot, e) : { statut: 404, corps: 'the build before' }), 'the unknown path answered HTTP 404'],
    ['a shared link no longer gets the 404 page', (c, robot, e) => (c === '/' ? bon(c, robot, e) : { ...bon(c, robot, e), statut: 200 }), 'the unknown path answered HTTP 200'],
    ['the function did not run', (c, _robot, e) => bon(c, false, e), 'HTTP 404, x-apercu absent'],
    ['the function cannot reach the shop service', (c, robot, e) => (robot ? { statut: 200, corps: PERDUE, entetes: { 'X-Apercu': 'muette' } } : bon(c, robot, e)), 'HTTP 200, x-apercu muette'],
    ['the function changed the page of a shop that does not exist', (c, robot, e) => (robot ? { ...bon(c, robot, e), corps: 'other' } : bon(c, robot, e)), 'HTTP 404, x-apercu inconnue'],
  ])('%s: refused after its tries, and the log says what was seen', async (_quoi, s, dit) => {
    const r = await demander(s);
    expect(r.code).toBe(1);
    expect(r.sortie).not.toContain('ADDRESS OK');
    expect(r.sortie.split('\n').filter(Boolean)).toHaveLength(3);
    expect(r.sortie).toContain(`attempt 3: `);
    expect(r.sortie).toContain(dit);
  });

  it('nobody at that address: refused, never passed over', async () => {
    const vraie = adresse;
    adresse = 'http://127.0.0.1:9';
    const r = await demander(bon, '2');
    adresse = vraie;
    expect(r.code).toBe(1);
    expect(r.sortie).toContain('attempt 2: HTTP 000, not yet this build');
  });
});
