import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { formatFcfa } from '../src/earnings';

/**
 * ═══ RENDU-RÉEL — CHANGER-MARGE-1 (founder « go 1 and 2 », 2026-10-01): she
 * can change the price of a product she already sells ═══
 *
 * Canon SP-I19: « markup changes expire old cards (never silent edits) and
 * require regeneration; the signed page remains the live price/stock truth ».
 * The service already signs a new VERSION for a new command (listing-core:
 * « REPUBLISH IS A NEW VERSION, NEVER A MUTATION »); the app pinned every
 * publish to one command, so her price could never change. Walked here:
 *   · her card states the marge the service SIGNED and the commission frozen
 *     with it — not « signed price − today's base » (which lied once the
 *     supplier's base moved);
 *   · « Changer ma marge » → the control, the warning about messages already
 *     sent, the new price → « Signer ce nouveau prix » sends a command of its
 *     own (never the pinned one) and the card then reads the price the
 *     service signed;
 *   · no network → said, nothing kept; a refusal → its own sentence; a second
 *     tap while sending sends nothing twice; « Annuler » sends nothing.
 * Only `fetch` is faked, certified to the Worker's answers: `GET
 * /listings/by-pid/{sf}/{pid}/economics` → the listing as stored (`{ listing:
 * { id, productVersionId, markup, version, status }, customerPriceFcfa,
 * resellerCommission }`) or 404; `POST /listings` → `{ status }` or
 * `{ error, cap? }`. The walk claims nothing about appearance.
 */

const PV = 'pv-bazin';
const SF_ID = 'sf-0258';
const SLUG = 'boutique-0001';
const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';
const LISTING = `lst-${SF_ID}-${PV}`;

type Porte = { mode: 'ok' | 'reseau' | 'plafond' | 'retenue' | 'session'; relacher?: () => void; envois: Record<string, unknown>[] };
type Signe = { markup: number; version: number; prix: number; commission: number } | null;

/**
 * `baseServeur`: the base the SERVICE signs against — the supply can move
 * between her preview and the signing, so the walk can tell « the card took
 * the service's price » from « the card did its own sum ». `lecturesEnPanne`:
 * how many signed-listing reads fail (500) after a signing.
 */
function monde(
  porte: Porte,
  opts: { base?: number; signe?: Signe; baseServeur?: number; lecturesEnPanne?: number } = {},
): { routes: Route[]; etat: { signe: Signe; enPanne: number } } {
  const base = opts.base ?? 10_000;
  const baseServeur = opts.baseServeur ?? base;
  const etat = { signe: opts.signe === undefined ? { markup: 2_000, version: 1, prix: 12_000, commission: 1_000 } : opts.signe, enPanne: 0 };
  const routes: Route[] = [
    (path) =>
      path === '/supply-projections'
        ? {
            status: 200,
            json: {
              offers: [{ productVersionId: PV, offerVersion: 'ov-1', basePrice: base, resellerCommission: 1_000, available: 5, productName: 'Bazin riche', assetRefs: [] as string[], category: 'mode' }],
              diagnostic: { status: 'ok', refusals: [] },
            },
          }
        : null,
    (path) => (path === '/storefronts' ? { status: 200, json: [{ id: SF_ID, slug: SLUG, name: 'Boutique test' }] as never } : null),
    (path) =>
      /^\/storefronts\/[^/]+$/.test(path)
        ? {
            status: 200,
            json: {
              id: SF_ID, resellerId: 'RS', slug: SLUG, discoverable: true, curatedItems: [PV], name: 'Boutique test', zone: 'Ouagadougou', category: 'mode',
              createdAt: '2026-08-15T08:00:00.000Z', updatedAt: '2026-08-15T08:00:00.000Z', tagline: '', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' },
              theme: 'laterite', sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
            } as never,
          }
        : null,
    (path) => {
      if (!/^\/listings\/by-pid\/[^/]+\/[^/]+\/economics$/.test(path)) return null;
      if (etat.enPanne > 0) {
        etat.enPanne -= 1;
        return { status: 500, json: { error: 'internal' } };
      }
      const s = etat.signe;
      if (s === null) return { status: 404, json: { error: 'not_found' } };
      return {
        status: 200,
        json: {
          listing: { id: LISTING, resellerId: 'RS', productVersionId: PV, offerVersion: 'ov-1', markup: s.markup, version: s.version, variants: [], status: 'published' },
          storefrontId: SF_ID, publishCommandId: 'publish-x', customerPriceFcfa: s.prix, resellerCommission: s.commission,
        } as never,
      };
    },
    (path, body) => {
      if (path !== '/listings') return null;
      porte.envois.push(body ?? {});
      if (porte.mode === 'reseau') throw new TypeError('Network request failed');
      if (porte.mode === 'plafond') return { status: 400, json: { error: 'markup_over_cap', cap: 5_000 } };
      if (porte.mode === 'session') return { status: 401, json: { error: 'unauthorized' } };
      const signer = () => {
        const m = Number(body?.['markup']);
        etat.signe = { markup: m, version: (etat.signe?.version ?? 0) + 1, prix: baseServeur + m, commission: 1_000 };
        etat.enPanne = opts.lecturesEnPanne ?? 0;
        return { status: 200, json: { status: 'published' } };
      };
      if (porte.mode === 'retenue') {
        return new Promise((resolve) => {
          porte.relacher = () => resolve(signer());
        });
      }
      return signer();
    },
  ];
  return { routes, etat };
}

const margeChamps = (screen: Awaited<ReturnType<typeof mountApp>>) =>
  screen.tree.root.findAllByType('TextInput' as never).filter((i) => String(i.props['accessibilityLabel'] ?? '').includes('Vous ajoutez'));

async function laisser(screen: Awaited<ReturnType<typeof mountApp>>, n = 8): Promise<void> {
  for (let i = 0; i < n; i += 1) await screen.settle();
}

async function surVitrine(routes: Route[]) {
  wire(routes);
  const screen = await mountApp();
  await screen.press('Boutique');
  await laisser(screen, 10);
  return screen;
}

/**
 * REDESIGN-R4 phase 3 — Ma Vitrine lists her products as rows (R22); the card
 * that carried the signed price and its editor is the product's own page
 * (R23), and the new amount is typed in the amount sheet (R16): « Changer le
 * montant ajouté » → « Vous ajoutez, en FCFA » → « Appliquer ce montant ».
 */
async function surMonProduit(routes: Route[]) {
  const screen = await surVitrine(routes);
  await screen.press('Ouvrir Bazin riche');
  await laisser(screen);
  return screen;
}

async function ouvrirLaFeuille(screen: Awaited<ReturnType<typeof mountApp>>, m?: string): Promise<void> {
  await screen.press('Changer le montant ajouté');
  await screen.settle();
  if (m !== undefined) {
    await screen.type(m, 'Vous ajoutez, en FCFA');
    await screen.settle();
  }
}

/** The sheet's own preview — what follows « Aperçu de votre choix » (the page behind it renders first). */
const apercu = (screen: Awaited<ReturnType<typeof mountApp>>): string[] => {
  const lignes = screen.texts();
  const i = lignes.indexOf('Aperçu de votre choix');
  expect(i, `the sheet's preview; on screen: ${JSON.stringify(lignes)}`).toBeGreaterThan(-1);
  return lignes.slice(i);
};

beforeEach(async () => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  await expoAccessCodeStore().write(SESSION);
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
});

describe('CHANGER-MARGE-1 — her card states what the service signed', () => {
  it('signed 12 500 at marge 2 500 with commission 1 200; since then the base moved to 10 500 and the live commission is 1 000: the card says marge 2 500 and net 3 700 — never 2 000 / 3 000', async () => {
    // PIN EVOLVED (REDESIGN-R4 phase 3): the card is her product's page now (R23); the same signed figures are read there, on exact lines.
    const screen = await surMonProduit(
      monde({ mode: 'ok', envois: [] }, { base: 10_500, signe: { markup: 2_500, version: 1, prix: 12_500, commission: 1_200 } }).routes,
    );
    // EXACT lines: `shows` matches inside a line, and « 2 500 FCFA » sits inside « 12 500 FCFA ».
    const ligne = (s: string) => screen.texts().includes(s);
    expect(ligne(formatFcfa(12_500)), `the signed price; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(ligne(formatFcfa(2_500)), 'her signed marge').toBe(true);
    // net = C + M (FRAIS-ZERO: the fee rate is 0) — the frozen C, the signed M
    expect(ligne(formatFcfa(3_700)), 'her net on the signed marge and the frozen commission').toBe(true);
    expect(ligne(formatFcfa(2_000)), 'signed price − today’s base is not her marge').toBe(false);
    expect(ligne(formatFcfa(3_000)), 'nor is a net on the live commission').toBe(false);
    screen.unmount();
  });

  it('a product with no signed listing keeps its marge control and offers no « Changer ma marge »', async () => {
    // PIN EVOLVED (REDESIGN-R4 phase 3): the inline field on an unsigned card is gone (the amount is set only in the sheet); the property kept is « nothing offers to re-sign a price the service has not signed »: the amount button sleeps and says why, and no field is on her page.
    const screen = await surMonProduit(monde({ mode: 'ok', envois: [] }, { signe: null }).routes);
    expect(margeChamps(screen), 'no amount field on her page').toHaveLength(0);
    expect(screen.shows('Changer le montant ajouté'), `the act is named; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.canPress('Changer le montant ajouté'), 'no signed price, nothing to re-sign').toBe(false);
    expect(screen.shows('Le prix signé de ce produit n’est pas connu ici, alors ce montant ne peut pas changer.'), 'she is told why').toBe(true);
    screen.unmount();
  });
});

describe('CHANGER-MARGE-1 — « Changer ma marge » signs a new price', () => {
  it('the control, the warning, the new price; « Signer » sends a command of its own; the card then reads the price the service signed — not her preview; Partager says it', async () => {
    const porte: Porte = { mode: 'ok', envois: [] };
    // the supply moved by 100 between her preview and the signing: only a read-back can know
    // PIN EVOLVED (REDESIGN-R4 phase 3): « Changer ma marge / Signer ce nouveau prix » became « Changer le montant ajouté » → the sheet → « Appliquer ce montant » on her product page; the new price is the sheet's preview; the same re-sign command, read-back and Partager quote are asserted.
    const screen = await surMonProduit(monde(porte, { baseServeur: 10_100 }).routes);
    expect(margeChamps(screen), 'no field before she asks').toHaveLength(0);
    await ouvrirLaFeuille(screen, '2400');
    expect(margeChamps(screen)).toHaveLength(1);
    expect(screen.shows('Les messages déjà envoyés gardent l’ancien prix')).toBe(true);
    expect(apercu(screen), 'the new price, previewed').toContain(formatFcfa(12_400));
    expect(porte.envois, 'nothing is sent while she types').toHaveLength(0);
    await screen.press('Appliquer ce montant');
    await laisser(screen);
    expect(porte.envois).toHaveLength(1);
    expect(porte.envois[0]?.['markup']).toBe(2_400);
    expect(porte.envois[0]?.['commandId'], 'never the pinned publish command').toBe(`marge-${LISTING}-v2-m2400`);
    expect('customerPriceFcfa' in (porte.envois[0] ?? {}), 'the app never sends a price').toBe(false);
    expect(screen.shows(`Nouveau prix signé : ${formatFcfa(12_500)}`), 'the price the SERVICE signed').toBe(true);
    expect(margeChamps(screen), 'the editor closes on the signed price').toHaveLength(0);
    expect(screen.texts().includes(formatFcfa(12_500)), 'her card reads the price read back').toBe(true);
    expect(screen.texts().includes(formatFcfa(12_400)), 'never her own sum').toBe(false);
    expect(screen.shows(formatFcfa(12_000)), 'the old price is gone from her card').toBe(false);
    await screen.press('Partager ce produit');
    await screen.settle();
    // PIN EVOLVED (REDESIGN-R4 R45): the share page says « Prix actuel » over the figure (the pack's words), so her price is read as the line under that label.
    expect(screen.texts().join(' | ')).toContain(`Prix actuel | ${formatFcfa(12_500)}`);
    screen.unmount();
  });

  it('no network: said plainly, nothing kept for later, her card keeps the signed price and the editor keeps what she typed', async () => {
    const porte: Porte = { mode: 'reseau', envois: [] };
    // PIN EVOLVED (REDESIGN-R4 phase 3): the new amount is applied from the sheet on her product page. The sheet STAYS OPEN on a refusal, with what she typed and the reason in it (a lane walk found the first cut closing it and losing her figure), so « the editor keeps what she typed » holds where the editor now is.
    const screen = await surMonProduit(monde(porte).routes);
    await ouvrirLaFeuille(screen, '2400');
    await screen.press('Appliquer ce montant');
    await laisser(screen);
    expect(screen.shows('Il faut du réseau pour changer un prix')).toBe(true);
    expect(screen.shows('envoi attend'), 'a price change is never kept on the phone').toBe(false);
    expect(screen.shows(formatFcfa(12_000))).toBe(true);
    expect(margeChamps(screen)[0]?.props['value']).toBe('2400');
    expect(screen.canPress('Appliquer ce montant'), 'she can send it again once the network is back').toBe(true);
    screen.unmount();
  });

  it('over the cap: the service’s own sentence, nothing changes', async () => {
    const porte: Porte = { mode: 'plafond', envois: [] };
    // PIN EVOLVED (REDESIGN-R4 phase 3): the new amount is applied from the sheet on her product page; the service's refusal and the unchanged price are the same assertions.
    const screen = await surMonProduit(monde(porte).routes);
    await ouvrirLaFeuille(screen, '2400');
    await screen.press('Appliquer ce montant');
    await laisser(screen);
    expect(screen.shows('Ce montant dépasse le plafond')).toBe(true);
    expect(screen.shows(formatFcfa(12_000))).toBe(true);
    screen.unmount();
  });

  it('while it is sending: « Envoi en cours… », and a second tap sends nothing twice', async () => {
    const porte: Porte = { mode: 'retenue', envois: [] };
    // PIN EVOLVED (REDESIGN-R4 phase 3): the sheet stays open while the service signs; its « Appliquer ce montant » reads « Envoi en cours… » asleep (so does the page's amount button behind it), « Annuler » is gone, nothing is sent twice, and the sheet closes on the signature.
    const screen = await surMonProduit(monde(porte).routes);
    await ouvrirLaFeuille(screen, '2400');
    await screen.press('Appliquer ce montant');
    await screen.settle();
    expect(screen.shows('Envoi en cours…')).toBe(true);
    expect(margeChamps(screen), 'the sheet is still open while it sends').toHaveLength(1);
    expect(screen.canPress('Appliquer ce montant'), 'no second apply while it sends').toBe(false);
    expect(screen.canPress('Envoi en cours…'), 'the button in flight cannot be pressed again').toBe(false);
    expect(screen.canPress('Annuler'), 'no « Annuler » that would do nothing while sending').toBe(false);
    expect(porte.envois).toHaveLength(1);
    porte.relacher!();
    await laisser(screen);
    expect(screen.shows(`Nouveau prix signé : ${formatFcfa(12_400)}`)).toBe(true);
    expect(margeChamps(screen), 'the sheet closes on the signature').toHaveLength(0);
    screen.unmount();
  });

  it('« Annuler » closes the editor and sends nothing; the same marge cannot be « signed » again', async () => {
    const porte: Porte = { mode: 'ok', envois: [] };
    // PIN EVOLVED (REDESIGN-R4 phase 3): the sheet's « Appliquer ce montant » stays pressable on her unchanged amount, so « cannot be signed again » is now « applying the same amount sends nothing »; « Annuler » still closes it with nothing sent.
    const screen = await surMonProduit(monde(porte).routes);
    await ouvrirLaFeuille(screen);
    expect(margeChamps(screen)[0]?.props['value'], 'the sheet opens on her signed marge').toBe('2000');
    await screen.press('Appliquer ce montant');
    await laisser(screen);
    expect(porte.envois, 'her signed marge is not a change: nothing is signed').toHaveLength(0);
    expect(screen.shows('Envoi en cours…')).toBe(false);
    await ouvrirLaFeuille(screen, '2400');
    await screen.press('Annuler');
    await screen.settle();
    expect(margeChamps(screen)).toHaveLength(0);
    expect(porte.envois).toHaveLength(0);
    screen.unmount();
  });
});

/** The ONE verifier pass on this slice; each written red first against `075efd8`. */
describe('CHANGER-MARGE-1 — the verifier’s findings, walked', () => {
  it('MAJOR 1 — an add still waiting on her phone: no « Changer ma marge » until it has gone (its replay would sign the old marge over the new)', async () => {
    const { expoFileAttenteStore } = await import('../src/offline/expoStore');
    await expoFileAttenteStore().write(JSON.stringify({
      version: 1,
      entries: [{ name: 'listing.publish', pid: PV, payload: { markup: 2_000, nom: 'Bazin riche' }, status: 'pending', attempts: 0, enqueuedAt: 1 }],
    }));
    const porte: Porte = { mode: 'reseau', envois: [] }; // the replay cannot land: the add keeps waiting
    // PIN EVOLVED (REDESIGN-R4 phase 3): this passed VACUOUSLY after the redesign (« Changer ma marge » exists nowhere). A waiting add's amount now moves INTO the kept intent (R23), so the replay signs the new one: no re-sign command leaves, and the file on her phone carries what she applied.
    const screen = await surVitrine(monde(porte).routes);
    expect(screen.shows('En attente d’envoi'), `the waiting chip; on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    await screen.press('Ouvrir Bazin riche');
    await laisser(screen);
    await ouvrirLaFeuille(screen, '2400');
    await screen.press('Appliquer ce montant');
    await laisser(screen);
    expect(
      porte.envois.filter((e) => String(e['commandId'] ?? '').startsWith('marge-')),
      'a product not on her shop yet is never re-signed',
    ).toHaveLength(0);
    const garde = JSON.parse((await expoFileAttenteStore().read()) ?? '{}') as { entries?: { pid: string; payload: Record<string, unknown> }[] };
    expect(garde.entries?.find((e) => e.pid === PV)?.payload['markup'], 'the kept add carries her new amount').toBe(2_400);
    screen.unmount();
  });

  it('MAJOR 2 — the editor says her new gain first (the new price takes today’s commission): 2 600 on today’s 1 000 → « Votre nouveau gain : 3 600 FCFA », before the new price', async () => {
    // PIN EVOLVED (REDESIGN-R4 phase 3): the editor is the amount sheet; its preview lists « Votre gain net » 3 600 (today's commission) before « Prix cliente hors livraison » 13 100 — net first, on the same figures.
    const screen = await surMonProduit(
      monde({ mode: 'ok', envois: [] }, { base: 10_500, signe: { markup: 2_500, version: 1, prix: 12_500, commission: 1_200 } }).routes,
    );
    await ouvrirLaFeuille(screen, '2600');
    const lignes = apercu(screen);
    const gain = lignes.indexOf(formatFcfa(3_600));
    const prix = lignes.indexOf(formatFcfa(13_100));
    expect(lignes[gain - 1], 'the figure is her gain').toBe('Votre gain net');
    expect(lignes[prix - 1], 'the figure is the cliente price').toBe('Prix cliente hors livraison');
    expect(gain, `on screen: ${JSON.stringify(lignes)}`).toBeGreaterThan(-1);
    expect(prix).toBeGreaterThan(-1);
    expect(gain, 'net first').toBeLessThan(prix);
    screen.unmount();
  });

  it('MAJOR 3 + MINOR 2 — signed, but the read-back fails: « Nouveau prix envoyé… », her card does not move on its own sum, and Partager reads the price before quoting it', async () => {
    // PIN EVOLVED (REDESIGN-R4 phase 3): applied from the sheet on her product page, shared with the page's « Partager ce produit »; the same sentences and quote.
    const screen = await surMonProduit(monde({ mode: 'ok', envois: [] }, { lecturesEnPanne: 1 }).routes);
    await ouvrirLaFeuille(screen, '2400');
    await screen.press('Appliquer ce montant');
    await laisser(screen);
    expect(screen.shows('Nouveau prix envoyé. Rouvrez « Boutique » pour le voir.')).toBe(true);
    expect(screen.texts().includes(formatFcfa(12_400)), 'no price the service has not been read for').toBe(false);
    await screen.press('Partager ce produit');
    await laisser(screen);
    // PIN EVOLVED (REDESIGN-R4 R45): the share page says « Prix actuel » over the figure (the pack's words), so her price is read as the line under that label.
    expect(screen.texts().join(' | ')).toContain(`Prix actuel | ${formatFcfa(12_400)}`);
    screen.unmount();
  });

  it('MINOR 1 — while the new price is being signed, « Retirer de ma vitrine » waits (a removal landing first would be undone by the signing)', async () => {
    const porte: Porte = { mode: 'retenue', envois: [] };
    // PIN EVOLVED (REDESIGN-R4 phase 3): the signing starts from the sheet's « Appliquer ce montant »; « Retirer de ma vitrine » on the same page still waits for it.
    const screen = await surMonProduit(monde(porte).routes);
    await ouvrirLaFeuille(screen, '2400');
    await screen.press('Appliquer ce montant');
    await screen.settle();
    expect(screen.shows('Envoi en cours…'), 'the signing is in flight').toBe(true);
    expect(screen.canPress('Retirer de ma boutique')).toBe(false);
    porte.relacher!();
    await laisser(screen);
    expect(screen.canPress('Retirer de ma boutique')).toBe(true);
    screen.unmount();
  });

  it('MINOR 1, the other way — while a removal is in flight, « Signer ce nouveau prix » waits (a signing landing after it would put the product back)', async () => {
    let relacherRetrait: (() => void) | undefined;
    const retrait: Route = (path) =>
      path.endsWith('/items/remove')
        ? new Promise((resolve) => { relacherRetrait = () => resolve({ status: 500, json: { error: 'boom' } }); })
        : null;
    // PIN EVOLVED (REDESIGN-R4 phase 3): the sheet is modal, so the door to a new amount is the page's « Changer le montant ajouté »; it sleeps while a confirmed removal (« Retirer ce produit ») is in flight and wakes when it answers.
    const screen = await surMonProduit([retrait, ...monde({ mode: 'ok', envois: [] }).routes]);
    expect(screen.canPress('Changer le montant ajouté')).toBe(true);
    await screen.press('Retirer de ma boutique');
    await screen.press('Retirer ce produit');
    await screen.settle();
    expect(screen.shows('Retrait…'), 'the removal is in flight').toBe(true);
    expect(screen.canPress('Changer le montant ajouté')).toBe(false);
    relacherRetrait!();
    await laisser(screen);
    expect(screen.canPress('Changer le montant ajouté'), 'the removal answered: she can sign again').toBe(true);
    screen.unmount();
  });

  it('MINOR 3 — a session the service no longer knows is sent to the session road, as every refused write is', async () => {
    const porte: Porte = { mode: 'session', envois: [] };
    wire(monde(porte).routes);
    const fils = wire(monde(porte).routes);
    const screen = await mountApp();
    await screen.press('Boutique');
    await laisser(screen, 10);
    // PIN EVOLVED (REDESIGN-R4 phase 3): the re-sign starts from her product page's sheet; the refused write still takes the session road.
    await screen.press('Ouvrir Bazin riche');
    await laisser(screen);
    await ouvrirLaFeuille(screen, '2400');
    await screen.press('Appliquer ce montant');
    await laisser(screen);
    expect(fils.calls.some((c) => c.path === '/reseller/session'), 'the session road is asked').toBe(true);
    screen.unmount();
  });

  it('MINOR 4 + MINOR 6 — no « new price » before she changes the marge; no « Annuler » that does nothing while sending', async () => {
    const porte: Porte = { mode: 'retenue', envois: [] };
    // PIN EVOLVED (REDESIGN-R4 phase 3): the sheet names no « new » price at all; before she changes the amount its preview quotes exactly the price she already has (12 000), and while the signing travels the sheet is closed, so no « Annuler » that does nothing is on screen.
    const screen = await surMonProduit(monde(porte).routes);
    await ouvrirLaFeuille(screen);
    expect(apercu(screen), 'her signed marge is not a new price').toContain(formatFcfa(12_000));
    expect(apercu(screen)).not.toContain(formatFcfa(12_400));
    await screen.type('2400', 'Vous ajoutez, en FCFA');
    await screen.settle();
    await screen.press('Appliquer ce montant');
    await screen.settle();
    expect(screen.shows('Envoi en cours…'), 'the signing is in flight').toBe(true);
    expect(screen.canPress('Annuler')).toBe(false);
    porte.relacher!();
    await laisser(screen);
    screen.unmount();
  });
});

describe('a price she signed but could not read back is never quoted', () => {
  it('the read-back and Partager’s own read both fail: the preview and the message carry the product and her link, no price; she is told to reopen Ma vitrine', async () => {
    const m = monde({ mode: 'ok', envois: [] }, { lecturesEnPanne: 2 });
    // PIN EVOLVED (REDESIGN-R4 phase 3): applied from the sheet on her product page and shared from its « Partager ce produit »; the share screen asserts the same: no unread price.
    const screen = await surMonProduit(m.routes);
    const rn = (await import('react-native')) as unknown as { Share: { shared: { message?: string }[] } };
    rn.Share.shared.length = 0;
    await ouvrirLaFeuille(screen, '2400');
    await screen.press('Appliquer ce montant');
    await laisser(screen);
    expect(m.etat.signe?.prix, 'the service now signs 12 400').toBe(12_400);
    await screen.press('Partager ce produit');
    await laisser(screen);
    const apercu = screen.texts().join(' | ');
    expect(apercu, 'no price the link no longer charges').not.toContain(formatFcfa(12_000));
    // PIN EVOLVED (REDESIGN-R4 R45): « Prix actuel » is followed by the unread sentence, never a figure; the share action reads « Partager le lien du produit ».
    expect(apercu, 'no price at all while it is unread').toContain('Prix actuel | Nouveau prix envoyé. Rouvrez « Boutique » pour le voir.');
    expect(apercu, 'no figure anywhere on the page while it is unread').not.toMatch(/\d\u202FFCFA/);
    expect(screen.shows('Nouveau prix envoyé. Rouvrez « Boutique » pour le voir.')).toBe(true);
    expect(screen.canPress('Partager le lien du produit'), 'she can still share the product').toBe(true);
    await screen.press('Partager le lien du produit');
    await laisser(screen);
    expect(rn.Share.shared, 'the message left').toHaveLength(1);
    expect(String(rn.Share.shared[0]?.message ?? '')).toMatch(/^Regardez « Bazin riche » dans ma boutique : \S+\/s\/boutique-0001\?pid=pv-bazin$/);
    screen.unmount();
  });
});
