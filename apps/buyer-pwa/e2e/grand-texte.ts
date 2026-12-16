import type { Page } from '@playwright/test';

/**
 * R4 sizes — the two readers of the big-text walks (`texte-200-r4.spec.ts`,
 * and the panier road in `panier-payer.spec.ts`). These ARE layout claims:
 * they belong here, in the browser, never in the reseller app's walk harness.
 */

/**
 * Every font size (and pixel line height) on the page, doubled in place — the
 * way a browser that enlarges letters (and keeps the width) shows the page.
 * Safe to call again after the page changed: what an earlier call set is put
 * back first, so nothing is doubled twice and a new element inheriting from a
 * doubled parent is not doubled again.
 */
export async function lettresDoublees(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-lettres-x2]'))) {
      const [taille, ligne] = JSON.parse(el.getAttribute('data-lettres-x2')!) as [string, string];
      el.style.setProperty('font-size', taille);
      el.style.setProperty('line-height', ligne);
      el.removeAttribute('data-lettres-x2');
    }
    const els = Array.from(document.querySelectorAll<HTMLElement>('body *'));
    const avant = els.map((el) => { const s = getComputedStyle(el); return [parseFloat(s.fontSize), s.lineHeight] as const; });
    els.forEach((el, i) => {
      const [taille, ligne] = avant[i]!;
      el.setAttribute('data-lettres-x2', JSON.stringify([el.style.getPropertyValue('font-size'), el.style.getPropertyValue('line-height')]));
      el.style.setProperty('font-size', `${taille * 2}px`, 'important');
      if (ligne.endsWith('px')) el.style.setProperty('line-height', `${parseFloat(ligne) * 2}px`, 'important');
    });
  });
}

/** What breaks the screen, read on the live DOM (empty = the screen holds). */
export async function defauts(page: Page, sauf: readonly string[] = []): Promise<string[]> {
  return page.evaluate((sauf) => {
    const largeur = window.innerWidth;
    const res: string[] = [];
    if (document.documentElement.scrollWidth > largeur) res.push(`sideways scroll: ${document.documentElement.scrollWidth} > ${largeur}`);
    const deja = new Set<Element>();
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden') continue;
      if (el.closest('[aria-hidden="true"], svg') !== null) continue;
      if (sauf.some((sel) => el.matches(sel))) continue;
      const boite = el.getBoundingClientRect();
      if (boite.width === 0 || boite.height === 0) continue;
      const texte = Array.from(el.childNodes).some((c) => c.nodeType === 3 && (c.textContent ?? '').trim() !== '');
      const commande = el.matches('button, a[href], [role="button"], [role="radio"], input');
      if (!texte && !commande) continue;
      let encre = boite;
      if (texte) { const r = document.createRange(); r.selectNodeContents(el); encre = r.getBoundingClientRect(); }
      const cls = typeof el.className === 'string' ? el.className.split(' ')[0] : '';
      const nom = `${el.tagName.toLowerCase()}${cls !== '' ? '.' + cls : ''} «${(el.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 32)}»`;
      if (encre.right > largeur + 1) res.push(`past the screen's edge: ${nom} → ${Math.round(encre.right)}`);
      if (texte && s.overflowX === 'visible' && (encre.right > boite.right + 1.5 || encre.left < boite.left - 1.5)) res.push(`spills sideways out of its box: ${nom}`);
      // A label judged against the control that holds it (a line set solid, like
      // the big price figure, overshoots its own line box at every size: harmless).
      const controle = el.closest('button, a[href], [role="button"], [role="radio"]');
      if (texte && controle !== null) {
        const c = controle.getBoundingClientRect();
        if (encre.bottom > c.bottom + 1 || encre.top < c.top - 1) res.push(`spills out of its button: ${nom}`);
      }
      if (texte && (s.overflowX !== 'visible' || s.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1) res.push(`cut short inside its own box: ${nom}`);
      // Squeezed to a sliver: words cut into pieces, a few letters per line. A
      // hyphen may cut a long word once; more lines than twice the words is a
      // column too narrow to read (the old bill's labels went letter by letter).
      if (texte) {
        const r = document.createRange();
        r.selectNodeContents(el);
        const hauts: number[] = [];
        for (const t of Array.from(r.getClientRects()).filter((x) => x.width > 0).map((x) => x.top).sort((a, b) => a - b)) {
          if (hauts.length === 0 || t - hauts[hauts.length - 1]! > 2) hauts.push(t);
        }
        const mots = (el.textContent ?? '').split(/[\s  ]+/).filter((m) => m !== '').length;
        if (hauts.length > 2 * mots && hauts.length > 2) res.push(`squeezed to a sliver: ${nom} (${hauts.length} lines for ${mots} words)`);
      }
      // A figure cut in two: an amount's digit groups (joined by the narrow
      // no-break space) must sit on ONE line — « 1 262 50 / 0 » is a wrong amount.
      for (const c of Array.from(el.childNodes)) {
        if (c.nodeType !== 3) continue;
        for (const m of (c.textContent ?? '').matchAll(/\d{1,3}(?:\u202f\d{3})+/g)) {
          const r = document.createRange();
          r.setStart(c, m.index!);
          r.setEnd(c, m.index! + m[0].length);
          const lignes = new Set(Array.from(r.getClientRects()).filter((x) => x.width > 0).map((x) => Math.round(x.top / 3)));
          if (lignes.size > 1) res.push(`a figure cut in two: « ${m[0]} » in ${nom}`);
        }
      }
      for (let p = el.parentElement; p !== null && p !== document.body; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (ps.overflowX === 'visible' && ps.overflowY === 'visible') continue;
        const pb = p.getBoundingClientRect();
        const coupeEnBas = ps.overflowY !== 'visible' && ps.overflowY !== 'auto' && ps.overflowY !== 'scroll' && encre.bottom > pb.bottom + 1;
        if (!deja.has(el) && (encre.right > pb.right + 1 || encre.left < pb.left - 1 || coupeEnBas)) {
          const ou = typeof p.className === 'string' ? p.className.split(' ')[0] : p.tagName;
          res.push(`hidden by the box around it: ${nom} in ${ou} (text ${Math.round(encre.left)}→${Math.round(encre.right)} ↓${Math.round(encre.bottom)}, box ${Math.round(pb.left)}→${Math.round(pb.right)} ↓${Math.round(pb.bottom)})`);
          deja.add(el);
        }
      }
    }
    return res;
  }, sauf);
}
