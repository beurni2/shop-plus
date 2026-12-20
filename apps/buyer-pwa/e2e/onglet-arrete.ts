import type { Page } from '@playwright/test';

/**
 * ENVOIS-BORNES-1 — THE PHONE STOPS HER TAB, AND SHE OPENS IT AGAIN.
 *
 * A cheap Android reclaims a tab in the background: no code of the page runs
 * after that moment. When she comes back, the browser brings the tab back with
 * its session notes exactly as they stood. `page.reload()` alone is not that:
 * the browser lets the page's code run while it leaves (a request on its way
 * is cut, and its handler may still write a note), which can hide a note that
 * was never written while the page was alive.
 *
 * So the notes are read as they stand now, and the reloaded page starts from
 * them, whatever the leaving page wrote. `adresse` opens another address in
 * the same tab instead of reloading (a host without deep-path restore).
 */
export async function rouvrirApresArret(page: Page, adresse?: string): Promise<void> {
  const notes = await page.evaluate(() => JSON.stringify(Object.entries(sessionStorage)));
  // Each stop restores once: its own mark, kept in the tab's notes, says it was done.
  const marque = `e2e:onglet-rouvert:${Date.now()}:${Math.random()}`;
  await page.addInitScript(({ n, m }: { n: string; m: string }) => {
    if (sessionStorage.getItem(m) !== null) return;
    sessionStorage.clear();
    for (const [k, v] of JSON.parse(n) as [string, string][]) sessionStorage.setItem(k, v);
    sessionStorage.setItem(m, '1');
  }, { n: notes, m: marque });
  if (adresse === undefined) await page.reload();
  else await page.goto(adresse);
}
