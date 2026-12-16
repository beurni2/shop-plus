import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * ADRESSE-30-JOURS — the wake door and its callers, pinned by their CALL
 * SITES. A failed arm cannot be made to happen under Miniflare without
 * replacing app code, and the wake door has no key: being unreachable from
 * the public Worker is its whole protection. So both are asserted on the
 * source here, beside the behaviour the e2e worlds drive.
 */
const sansCommentaires = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
const racine = fileURLToPath(new URL('..', import.meta.url));
const source = (f: string): string => sansCommentaires(readFileSync(join(racine, f), 'utf8'));
const fichiersTs = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? fichiersTs(p) : p.endsWith('.ts') ? [p] : [];
  });

// One level of nested parentheses inside the call: `setAlarm(Date.now())`.
const appelArme = String.raw`setAlarm\((?:[^()]|\([^()]*\))*\)`;
const compte = (t: string, motif: string): number => (t.match(new RegExp(motif, 'g')) ?? []).length;
/** A class method's body, from its signature to its closing brace at the class's indent. */
const corps = (src: string, signature: string): string => {
  const debut = src.indexOf(signature);
  expect(debut, signature).toBeGreaterThanOrEqual(0);
  return src.slice(debut, src.indexOf('\n  }\n', debut));
};

describe('the walk that wakes every order once — its arms and its door', () => {
  it('no arm in the dispatch index is bare or swallowed: the first request’s arm writes its line, and inside the alarm a throw is the platform’s retry', () => {
    const src = source('worker/dispatch-index-do.ts');
    const coupe = src.indexOf('async alarm(): Promise<void> {');
    expect(coupe, 'the alarm handler was found').toBeGreaterThan(0);
    const avant = src.slice(0, coupe);
    const alarme = src.slice(coupe);

    expect(compte(src, `${appelArme}\\.catch\\(\\(\\) =>`), 'nothing swallows an arm').toBe(0);
    expect(compte(avant, appelArme)).toBe(1);
    expect(compte(avant, `${appelArme}\\.catch\\(\\(e\\) => this\\.rearmeEchoue\\(e\\)\\)`)).toBe(1);
    expect(src).toMatch(/private rearmeEchoue\(e: unknown\): void \{\s*journalService\(\)\.error\('alarm_rearm_failed', \{[^}]*error: nomErreur\(e\)/);

    // The alarm's one arm is its last act, awaited, at the instant REVEIL-2's rule picks (never the
    // running alarm's own); nothing in the alarm catches, so any fault fails the step.
    expect(compte(alarme, appelArme)).toBe(1);
    expect(alarme).toMatch(
      /const reveil = prochainReveil\(debut, await this\.state\.storage\.getAlarm\(\), fini \? \[\] : \[Date\.now\(\)\]\);\s*if \(reveil !== undefined\) await this\.state\.storage\.setAlarm\(reveil\);\s*\}\s*\}\s*$/,
    );
    expect(alarme).not.toMatch(/\btry\b|\.catch\(/);
  });

  it('the wake door is named only by the order (its door), the index (the walk) and the payment group (a door payment closed, a closed payment refunded): no route of the public Worker reaches it', () => {
    const lieux: Record<string, number> = {};
    const lus: string[] = [];
    for (const d of ['worker', 'src']) {
      for (const f of fichiersTs(join(racine, d))) {
        const nom = relative(racine, f);
        lus.push(nom);
        const n = compte(sansCommentaires(readFileSync(f, 'utf8')), String.raw`/entry/adresse-reveil\b`);
        if (n > 0) lieux[nom] = n;
      }
    }
    expect(lus, 'the Worker’s routes were read').toContain('worker/index.ts');
    expect(lieux).toEqual({ 'worker/dispatch-index-do.ts': 1, 'worker/order-do.ts': 1, 'worker/payment-group-do.ts': 1 });
    expect(source('worker/order-do.ts')).toMatch(/request\.method === 'POST' && pathname === '\/entry\/adresse-reveil'/);
    expect(source('worker/dispatch-index-do.ts')).toMatch(/\.fetch\(new Request\('https:\/\/do\/entry\/adresse-reveil', \{ method: 'POST' \}\)\)/);

    // The group asks each article of a collection it closes, and of a closed payment whose refund the provider confirmed.
    const groupe = source('worker/payment-group-do.ts');
    expect(corps(groupe, 'private async reveillerArticles(')).toMatch(/await this\.post\(orderId, '\/entry\/adresse-reveil', \{\}\)/);
    expect(compte(groupe, String.raw`this\.reveillerArticles\(`)).toBe(2);
    expect(corps(groupe, 'private async fermerPorte(')).toMatch(/\}\);\s*await this\.reveillerArticles\(collecte\.orderIds\);\s*return undefined;$/);
    expect(corps(groupe, 'private async onRetourEvent(')).toMatch(
      /await this\.majRetour\(r\.collectId, \(x\) => \(\{ \.\.\.x, rembourse: [^;]*;\s*await this\.reveillerArticles\(r\.orderIds\);\s*return Response\.json\(\{ ok: true, status: 'applied'/,
    );
  });

  it('the erase’s arm swallows nothing: at the wake door its fault is the door’s 500, on the refund road it is logged by name around the whole call', () => {
    const src = source('worker/order-do.ts');
    const arme = corps(src, 'private async armerEffacement(');
    expect(compte(arme, appelArme)).toBe(1);
    expect(arme).toMatch(new RegExp(`await this\\.state\\.storage\\.${appelArme};`));
    expect(arme).not.toMatch(/\.catch\(/);
    expect(compte(src, String.raw`this\.armerEffacement\(\)`)).toBe(2);
    expect(src).toMatch(/pathname === '\/entry\/adresse-reveil'\) \{\s*try \{\s*await this\.armerEffacement\(\);\s*\} catch \(e\) \{/);
    expect(corps(src, 'private async onRefundEvent(')).toMatch(/await this\.armerEffacement\(\)\.catch\(\(e\) => this\.rearmeEchoue\(e\)\);\s*return Response\.json\(\{ ok: true, status: 'applied'/);
  });
});
