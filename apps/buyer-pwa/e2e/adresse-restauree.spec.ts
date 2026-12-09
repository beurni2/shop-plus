import { expect, test } from '@playwright/test';

/**
 * THE ADDRESS THE HOST'S 404 PAGE HANDS BACK STAYS ON THE BUYER SITE.
 *
 * The buyer site's own host answers an unknown path with 404.html, which
 * hands the path back to the app as `/?/…`; the app restores it. A path that
 * would restore as `//another-host/…` is never restored as one: the address
 * stays the site's own, and every link the page then builds leads home.
 *
 * Driven on the Pages-root emulator (port 4174, the SAME built dist). The
 * other host is answered here and never contacted; any request to it is
 * recorded and fails the walk.
 */

const PAGES = 'http://127.0.0.1:4174';

test('a restored address never starts with two slashes, and nothing the page builds leads to another host', async ({ page }) => {
  const ailleurs: string[] = [];
  // A browser refuses to move the address to another host by throwing; the page catches that case itself, so nothing throws.
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(String(e.message ?? e)));
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === 'evil.example') {
      ailleurs.push(u.href);
      return r.fulfill({ status: 200, contentType: 'text/html', body: '<p id="ailleurs">ailleurs</p>' });
    }
    return r.continue();
  });
  for (const lien of [`/?/.//evil.example/v/aicha-4821`, `/?/.//evil.example/s/aicha-4821&pid=p2`, `/?//evil.example/v/aicha-4821`]) {
    await page.goto(`${PAGES}${lien}`, { waitUntil: 'load' });
    await expect(page.locator('main, .vt-root, [data-screen]').first()).toBeVisible({ timeout: 10_000 });
    const lieu = await page.evaluate(() => ({ host: location.host, chemin: location.pathname }));
    expect(lieu.host, lien).toBe('127.0.0.1:4174');
    expect(lieu.chemin.startsWith('//'), `${lien} restored as ${lieu.chemin}`).toBe(false);
    const hrefs = await page.locator('a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
    for (const h of hrefs) expect(new URL(h).host, `${lien}: a link to ${h}`).toBe('127.0.0.1:4174');
  }
  expect(ailleurs, 'no request ever went to another host').toEqual([]);
  expect(erreurs, 'no error on the page').toEqual([]);
});
