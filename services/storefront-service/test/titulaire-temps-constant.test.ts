import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * ═══ TITULAIRE — the holder of a hold is compared in constant time ═══
 *
 * Wherever a caller's claim to a hold meets the stored one, the two holder
 * values meet in the house compare (`timingSafeEqual`, worker/auth.ts), never
 * in `===` or `!==`. Read from each file's syntax tree: an equality with
 * `holderRef` on one side and anything but a literal on the other is a
 * compare of two holders. An emptiness or type check of the caller's own
 * input (`=== ''`, `typeof … !== 'string'`) compares no holder and passes.
 *
 * BOUND: this reads the source; it cannot measure time. That the compare
 * decides is proven by the behaviour suites (a wrong holder is refused there).
 */
const RACINE = join(import.meta.dirname, '..');
const FICHIERS = ['worker/order-do.ts', 'worker/payment-group-do.ts', 'src/order-core.ts'] as const;
const EGALITES = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
]);

function nu(e: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) ? nu(e.expression) : e;
}
function nommeTitulaire(e: ts.Expression): boolean {
  const x = nu(e);
  if (ts.isIdentifier(x)) return x.text === 'holderRef';
  if (ts.isPropertyAccessExpression(x)) return x.name.text === 'holderRef';
  if (ts.isElementAccessExpression(x)) return ts.isStringLiteralLike(x.argumentExpression) && x.argumentExpression.text === 'holderRef';
  return false;
}
function litteral(e: ts.Expression): boolean {
  const x = nu(e);
  return (
    ts.isStringLiteralLike(x) ||
    ts.isNumericLiteral(x) ||
    ts.isTypeOfExpression(x) ||
    x.kind === ts.SyntaxKind.NullKeyword ||
    x.kind === ts.SyntaxKind.TrueKeyword ||
    x.kind === ts.SyntaxKind.FalseKeyword ||
    (ts.isIdentifier(x) && x.text === 'undefined')
  );
}

/** Every plain equality between two holder values, and every call of the house compare given a holder. */
function lire(nom: string, source: string): { plaines: string[]; comparesMaison: number } {
  const sf = ts.createSourceFile(nom, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const plaines: string[] = [];
  let comparesMaison = 0;
  const ligne = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const visiter = (n: ts.Node): void => {
    if (ts.isBinaryExpression(n) && EGALITES.has(n.operatorToken.kind)) {
      if ((nommeTitulaire(n.left) && !litteral(n.right)) || (nommeTitulaire(n.right) && !litteral(n.left))) {
        plaines.push(`${nom}:${ligne(n)}: ${n.getText(sf)}`);
      }
    }
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'timingSafeEqual') {
      const touche = (e: ts.Node): boolean => (ts.isExpression(e) && nommeTitulaire(e)) || ts.forEachChild(e, (c) => (touche(c) ? true : undefined)) === true;
      if (n.arguments.some((a) => touche(a))) comparesMaison += 1;
    }
    ts.forEachChild(n, visiter);
  };
  visiter(sf);
  return { plaines, comparesMaison };
}

describe('TITULAIRE — the holder of a hold is compared in constant time', () => {
  it('the reading sees what it must: a planted plain compare is found, an emptiness check is not', () => {
    const plante = lire(
      'plante.ts',
      "if (receipt.holderRef !== args.holderRef) x(); if (typeof b.holderRef !== 'string' || b.holderRef === '') y(); void timingSafeEqual(h, g?.holderRef ?? 'd');",
    );
    expect(plante.plaines).toEqual(["plante.ts:1: receipt.holderRef !== args.holderRef"]);
    expect(plante.comparesMaison).toBe(1);
  });

  it('no two holder values meet in === or !== in the order, the grouped payment or the order core', () => {
    const plaines = FICHIERS.flatMap((f) => lire(f, readFileSync(join(RACINE, f), 'utf8')).plaines);
    expect(plaines).toEqual([]);
  });

  it('the order and the grouped payment compare a holder through the house compare', () => {
    for (const f of ['worker/order-do.ts', 'worker/payment-group-do.ts'] as const) {
      expect(lire(f, readFileSync(join(RACINE, f), 'utf8')).comparesMaison, f).toBeGreaterThan(0);
    }
  });
});
