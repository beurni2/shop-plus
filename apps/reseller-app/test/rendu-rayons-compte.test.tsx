import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route } from './rendu';
import { resetFiles } from './doubles/expo-file-system';
import { RAYONS } from '../src/vitrine/rayons';

/**
 * ═══ RENDU-RÉEL — RAYONS-REVENDEUR-1 (founder, 2026-08-23: « during reseller
 * registration the option for him to choose up to 5 categories products he
 * wants to resell and show those categories and products only on his
 * opportunités screen ») ═══
 *
 * Two roads, both driven on the mounted App:
 *   · RIGHT AFTER HER CODE (gate armed; REDESIGN-R4 phase 1, founder card
 *     2026-12-14 « Own step, right after the code » — it used to sit inside
 *     « Créer mon compte »): the picker offers the LIVE feed's rayons among
 *     the whole taxonomy, caps at five with a spoken sentence (never a dead
 *     tap), and the profile's save carries exactly what she chose. « Plus
 *     tard » sends nothing. She reaches her first-shop list.
 *   · OPPORTUNITÉS (gate disarmed, compte on disk): her selection narrows
 *     the whole screen — products outside her rayons never render, the chips
 *     row is HER rayons — ALL of them since RAYONS-CHIPS-CHOISIS-1, an empty
 *     one included — and a compte with no choice sees everything.
 */

const CAT = { A: 'Mode femme', B: 'Sacs', C: 'Poussette', D: 'Chaussures', E: 'Vase', F: 'Coiffeuse' } as const;
const FEED: readonly { pv: string; nom: string; cat: string }[] = [
  { pv: 'pv-af', nom: 'Bazin riche', cat: CAT.A },
  { pv: 'pv-bf', nom: 'Sac en cuir', cat: CAT.B },
  { pv: 'pv-cf', nom: 'Poussette double', cat: CAT.C },
  { pv: 'pv-df', nom: 'Escarpins', cat: CAT.D },
  { pv: 'pv-ef', nom: 'Vase émaillé', cat: CAT.E },
  { pv: 'pv-ff', nom: 'Coiffeuse dorée', cat: CAT.F },
];

function storefront() {
  return {
    id: 'SF', resellerId: 'RS', slug: 'boutique-0001', discoverable: true, curatedItems: [] as string[],
    name: 'Boutique test', zone: 'Ouagadougou', category: 'mode',
    createdAt: '2026-08-23T08:00:00.000Z', updatedAt: '2026-08-23T08:00:00.000Z',
    tagline: '', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite',
    sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
  };
}

function routes(): Route[] {
  return [
    (path) =>
      path === '/supply-projections'
        ? {
            status: 200,
            json: {
              offers: FEED.map((f) => ({
                productVersionId: f.pv, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000,
                available: 5, productName: f.nom, assetRefs: [], category: f.cat,
              })),
              diagnostic: { status: 'ok', refusals: [] },
            },
          }
        : null,
    (path, body) =>
      path === '/reseller/signup'
        ? {
            status: 200,
            json: {
              ok: true, accountId: 'rs-7777', name: (body?.['name'] as string) ?? '',
              ...(Array.isArray(body?.['categories']) ? { categories: body['categories'] } : {}),
              state: 'pending_access', session: 'SPS-AAAA-BBBB-CCCC-DDDD',
            },
          }
        : null,
    // The real door's answers (reseller-accounts-do.ts: admission `{ ok,
    // state }`, profile `{ ok, accountId, name, email, phone, categories?,
    // state }`), the profile echoing exactly the categories it was sent.
    (path) => (path === '/reseller/admission' ? { status: 200, json: { ok: true, state: 'active' } } : null),
    (path, body) =>
      path === '/reseller/profile'
        ? {
            status: 200,
            json: {
              ok: true, accountId: 'rs-7777', name: 'Awa Traoré', email: 'awa@example.bf', phone: '70112233',
              ...(Array.isArray(body?.['categories']) && (body['categories'] as unknown[]).length > 0 ? { categories: body['categories'] } : {}),
              state: 'active',
            },
          }
        : null,
    (path) => (path === '/storefronts' ? { status: 200, json: [] as never } : null),
    (path) => (/^\/storefronts\/[^/]+$/.test(path) ? { status: 200, json: storefront() as never } : null),
  ];
}

async function seedCompte(categories?: readonly string[]): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(
    JSON.stringify({ accountId: 'rs-7777', name: 'Awa', state: 'active', ...(categories !== undefined ? { categories } : {}) }),
  );
}

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
  delete process.env['EXPO_PUBLIC_ACCESS_GATE'];
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
  delete process.env['EXPO_PUBLIC_ACCESS_GATE'];
  vi.useRealTimers();
});

describe('R06 — right after her code, she chooses her rayons on their own screen (founder card 2026-12-14: « Own step, right after the code »)', () => {
  // PIN EVOLVED (REDESIGN-R4 phase 1): the picker left « Créer mon compte »
  // for its own screen after the access code. Its properties are the same
  // ones RAYONS-REVENDEUR-1 and RAYONS-CANON-1 pinned at the entrance — the
  // live rayons among the whole taxonomy, the cap with its sentence, exactly
  // her picks on the wire — and the wire is now the profile's own save.
  async function jusquAuxRayons(screen: Awaited<ReturnType<typeof mountApp>>): Promise<void> {
    await screen.press('Commencer');
    await screen.type('Awa Traoré', 'Votre nom');
    await screen.type('70 11 22 33', 'Votre numéro WhatsApp');
    await screen.type('awa@example.bf', 'Votre email');
    await screen.type('motdepasse', 'Votre mot de passe (8 lettres ou plus)');
    await screen.press('Créer mon compte');
    for (let i = 0; i < 8 && !screen.shows('Votre accès Shop+'); i += 1) await screen.settle();
    await screen.type('SPA-1111-2222-3333-4444', "Votre code d'accès");
    await screen.press('Valider mon accès');
    for (let i = 0; i < 12 && !screen.shows("Qu'aimeriez-vous vendre ?"); i += 1) await screen.settle();
  }

  it('the sign-up form asks no rayons and its POST carries NO categories field; the picker comes after the code', async () => {
    process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
    const fils = wire(routes());
    const screen = await mountApp();
    await screen.press('Commencer');
    expect(screen.shows('Créer mon compte'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    for (const c of Object.values(CAT)) expect(screen.canPress(c), `${c} must not be on the sign-up form`).toBe(false);
    await screen.type('Awa Traoré', 'Votre nom');
    await screen.type('70 11 22 33', 'Votre numéro WhatsApp');
    await screen.type('awa@example.bf', 'Votre email');
    await screen.type('motdepasse', 'Votre mot de passe (8 lettres ou plus)');
    await screen.press('Créer mon compte');
    const signup = fils.calls.find((c) => c.path === '/reseller/signup');
    expect(signup).toBeDefined();
    expect(signup!.body !== null && 'categories' in signup!.body).toBe(false);
    for (let i = 0; i < 8 && !screen.shows('Votre accès Shop+'); i += 1) await screen.settle();
    await screen.type('SPA-1111-2222-3333-4444', "Votre code d'accès");
    await screen.press('Valider mon accès');
    for (let i = 0; i < 12 && !screen.shows("Qu'aimeriez-vous vendre ?"); i += 1) await screen.settle();
    expect(screen.shows("Qu'aimeriez-vous vendre ?"), `after the code: ${JSON.stringify(screen.texts())}`).toBe(true);
    screen.unmount();
  });

  it('the picker offers the live rayons, caps at five WITH the sentence, and the save POST carries exactly her picks', async () => {
    process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
    const fils = wire(routes());
    const screen = await mountApp();
    await jusquAuxRayons(screen);
    for (const c of Object.values(CAT)) expect(screen.canPress(c), c).toBe(true);
    // Nothing chosen yet: the save waits, « Plus tard » does not.
    expect(screen.canPress('Enregistrer mes rayons')).toBe(false);
    expect(screen.canPress('Plus tard')).toBe(true);

    for (const c of [CAT.A, CAT.B, CAT.C, CAT.D, CAT.E]) await screen.press(c);
    // The SIXTH tap does not die silently: the maximum sentence speaks.
    await screen.press(CAT.F);
    expect(screen.shows('Vous avez déjà 5 rayons. Retirez-en un pour en choisir un autre.')).toBe(true);
    await screen.press(CAT.E);
    await screen.press(CAT.F);
    expect(screen.shows('Vous avez déjà 5 rayons. Retirez-en un pour en choisir un autre.')).toBe(false);

    await screen.press('Enregistrer mes rayons');
    for (let i = 0; i < 10 && !screen.shows('Les étapes de votre boutique'); i += 1) await screen.settle();
    const save = fils.calls.find((c) => c.path === '/reseller/profile');
    expect(save, 'the save must have been sent').toBeDefined();
    // EXACTLY her final picks, in pick order — and nothing else of her profile.
    expect(save!.body).toEqual({ categories: [CAT.A, CAT.B, CAT.C, CAT.D, CAT.F] });
    expect(save!.auth).toBe('Bearer SPS-AAAA-BBBB-CCCC-DDDD');
    // The phone's mirror follows the book, and she reached the NEXT step.
    const { expoAccessCodeStore } = await import('../src/sales/code-store');
    const disque = JSON.parse((await expoAccessCodeStore('reseller-compte.v1.txt').read()) ?? '{}') as { categories?: string[]; state?: string };
    expect(disque.categories).toEqual([CAT.A, CAT.B, CAT.C, CAT.D, CAT.F]);
    expect(disque.state).toBe('active');
    expect(screen.shows('Les étapes de votre boutique'), `after the save: ${JSON.stringify(screen.texts())}`).toBe(true);
    screen.unmount();
  });

  it('RAYONS-CANON-1 — the WHOLE taxonomy here too: on a feed with ZERO offers every shelf and category is pressable, « Maison » among them, and the save carries it', async () => {
    process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
    // The wire is quiet: no live offer at all.
    const muet: Route[] = [
      (path) =>
        path === '/supply-projections'
          ? { status: 200, json: { offers: [], diagnostic: { status: 'ok', refusals: [] } } }
          : null,
      ...routes().slice(1),
    ];
    const fils = wire(muet);
    const screen = await mountApp();
    await jusquAuxRayons(screen);
    // The walk follows the MIRROR, never a hand-picked three.
    for (const rayon of RAYONS) {
      expect(screen.shows(rayon.titre), rayon.titre).toBe(true);
      for (const c of rayon.categories) expect(screen.canPress(c), c).toBe(true);
    }
    expect(screen.shows('Autres rayons'), 'nothing on the wire the mirror does not know').toBe(false);
    expect(screen.shows('Vous pourrez changer ça plus tard, dans votre profil.')).toBe(true);

    await screen.press('Maison');
    await screen.press('Enregistrer mes rayons');
    for (let i = 0; i < 10 && !screen.shows('Les étapes de votre boutique'); i += 1) await screen.settle();
    const save = fils.calls.find((c) => c.path === '/reseller/profile');
    expect(save!.body).toEqual({ categories: ['Maison'] });
    expect(screen.shows('Les étapes de votre boutique')).toBe(true);
    screen.unmount();
  });

  it('choosing nothing is a real option: « Plus tard » sends nothing and goes on to her first-shop list', async () => {
    process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
    const fils = wire(routes());
    const screen = await mountApp();
    await jusquAuxRayons(screen);
    await screen.press('Plus tard');
    for (let i = 0; i < 6 && !screen.shows('Les étapes de votre boutique'); i += 1) await screen.settle();
    expect(fils.calls.some((c) => c.path === '/reseller/profile'), 'no save for a choice she did not make').toBe(false);
    expect(screen.shows('Les étapes de votre boutique'), `after « Plus tard »: ${JSON.stringify(screen.texts())}`).toBe(true);
    screen.unmount();
  });

  it('the save meets a dead wire: her picks stay, the sentence says so, and the save fires again', async () => {
    process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
    const coupe = { actif: true };
    const fils = wire([
      (path) => (path === '/reseller/profile' && coupe.actif ? { status: 503, json: { error: 'down' } } : null),
      ...routes(),
    ]);
    const screen = await mountApp();
    await jusquAuxRayons(screen);
    await screen.press(CAT.B);
    await screen.press('Enregistrer mes rayons');
    for (let i = 0; i < 6 && !screen.shows('Pas de réseau. Réessayez dès que ça revient.'); i += 1) await screen.settle();
    expect(screen.shows('Pas de réseau. Réessayez dès que ça revient.'), JSON.stringify(screen.texts())).toBe(true);
    expect(screen.shows("Qu'aimeriez-vous vendre ?"), 'the tree survived; she is still on her rayons').toBe(true);
    coupe.actif = false;
    expect(screen.canPress('Enregistrer mes rayons'), 'her pick is still held, so the save is armed').toBe(true);
    await screen.press('Enregistrer mes rayons');
    for (let i = 0; i < 10 && !screen.shows('Les étapes de votre boutique'); i += 1) await screen.settle();
    expect(fils.calls.filter((c) => c.path === '/reseller/profile').map((c) => c.body)).toEqual([{ categories: [CAT.B] }, { categories: [CAT.B] }]);
    expect(screen.shows('Les étapes de votre boutique')).toBe(true);
    screen.unmount();
  });

  it('the book says her session has ended (401, as the real door answers): the phone forgets it and opens on the sign-in, saying why', async () => {
    process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
    const fils = wire([
      (path) => (path === '/reseller/profile' ? { status: 401, json: { ok: false, reason: 'no_session' } } : null),
      ...routes(),
    ]);
    const screen = await mountApp();
    await jusquAuxRayons(screen);
    await screen.press(CAT.B);
    await screen.press('Enregistrer mes rayons');
    for (let i = 0; i < 10 && !screen.shows('Votre session est finie. Connectez-vous à nouveau pour continuer.'); i += 1) {
      expect(screen.canPress('Opportunités'), 'no frame of the app after the end').toBe(false);
      await screen.settle();
    }
    expect(screen.shows('Votre session est finie. Connectez-vous à nouveau pour continuer.'), JSON.stringify(screen.texts())).toBe(true);
    expect(screen.shows('Heureuse de vous revoir')).toBe(true);
    expect(fils.calls.filter((c) => c.path === '/reseller/profile')).toHaveLength(1);
    const { expoAccessCodeStore } = await import('../src/sales/code-store');
    expect(await expoAccessCodeStore('reseller-compte.v1.txt').read()).toBeNull();
    expect(await expoAccessCodeStore().read()).toBeFalsy();
    screen.unmount();
  });

  it('her access was paused meanwhile (403 access_paused): the pause screen, and not one frame of the app on the way', async () => {
    process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
    wire([
      (path) => (path === '/reseller/profile' ? { status: 403, json: { ok: false, reason: 'access_paused' } } : null),
      ...routes(),
    ]);
    const screen = await mountApp();
    await jusquAuxRayons(screen);
    await screen.press(CAT.B);
    await screen.press('Enregistrer mes rayons');
    for (let i = 0; i < 10 && !screen.shows('Votre accès est en pause'); i += 1) {
      expect(screen.canPress('Opportunités'), `no frame of the app before the pause screen (settle ${i})`).toBe(false);
      await screen.settle();
    }
    expect(screen.shows('Votre accès est en pause'), JSON.stringify(screen.texts())).toBe(true);
    for (let i = 0; i < 4; i += 1) {
      await screen.settle();
      expect(screen.canPress('Opportunités'), 'the app stays shut').toBe(false);
    }
    const { expoAccessCodeStore } = await import('../src/sales/code-store');
    expect(JSON.parse((await expoAccessCodeStore('reseller-compte.v1.txt').read()) ?? '{}')).toMatchObject({ accountId: 'rs-7777', state: 'paused' });
    screen.unmount();
  });
});

describe('OPPORTUNITÉS — her rayons narrow the whole screen', () => {
  it('only HER categories and their products render; « Tout » means all of HER rayons; the fiche still opens', async () => {
    await seedCompte([CAT.A, CAT.B]);
    wire(routes());
    const screen = await mountApp();
    await screen.press('Opportunités');

    // Her two rayons' products are there…
    expect(screen.shows('Bazin riche')).toBe(true);
    expect(screen.shows('Sac en cuir')).toBe(true);
    // …and NOTHING outside them, even under « Tout ».
    for (const dehors of ['Poussette double', 'Escarpins', 'Vase émaillé', 'Coiffeuse dorée']) {
      expect(screen.shows(dehors), dehors).toBe(false);
    }
    // The chips row is HER rayons only.
    expect(screen.canPress(CAT.A)).toBe(true);
    expect(screen.canPress(CAT.B)).toBe(true);
    expect(screen.canPress(CAT.C)).toBe(false);
    // Filtering within her selection still works, and the fiche still opens.
    await screen.press(CAT.B);
    expect(screen.shows('Bazin riche')).toBe(false);
    await screen.press('Sac en cuir');
    expect(screen.texts().join(' ')).not.toContain('Les opportunités');
    screen.unmount();
  });

  it('a compte with NO choice sees everything — the pre-slice screen, untouched; its chips row is still what the feed contains', async () => {
    await seedCompte();
    wire(routes());
    const screen = await mountApp();
    await screen.press('Opportunités');
    for (const f of FEED) expect(screen.shows(f.nom), f.nom).toBe(true);
    // RAYONS-CHIPS-CHOISIS-1 changes the row only for a compte WITH a choice:
    // here a feed-present category is a chip, as before (verifier MINOR 1).
    expect(screen.canPress(CAT.C), 'a feed-present category is a chip with no choice made').toBe(true);
    screen.unmount();
  });

  it('every rayon she chose can be EMPTY today — the honest empty state, never a blank; RAYONS-CHIPS-CHOISIS-1: its chip STANDS all the same', async () => {
    await seedCompte(['Bavoir']);
    wire(routes());
    const screen = await mountApp();
    await screen.press('Opportunités');
    // PIN EVOLVED (redesign R13): nothing in her rayons while the feed HAS
    // products elsewhere is now said as such, with her way out — « Modifier
    // mes rayons » — instead of the bare « Aucun produit à afficher ».
    expect(screen.shows('Pas encore de produits dans vos rayons.'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.canPress('Modifier mes rayons'), 'her way out').toBe(true);
    // Her one rayon is a chip although the feed has nothing in it (the
    // pre-slice row hid it: a chip only for a category PRESENT on the feed).
    expect(screen.canPress('Bavoir')).toBe(true);
    expect(screen.canPress('Tout')).toBe(true);
    await screen.press('Bavoir');
    // Nothing of hers at all ⇒ the whole-screen sentence, whichever chip.
    expect(screen.shows('Pas encore de produits dans vos rayons.')).toBe(true);
    await screen.press('Modifier mes rayons');
    await screen.settle();
    expect(screen.shows('Mes rayons'), `the way out reaches her rayons: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Pas encore de produits dans vos rayons.'), 'she left the list').toBe(false);
    screen.unmount();
  });

  it('RAYONS-CHIPS-CHOISIS-1 — a chosen rayon with nothing on the feed is a chip beside her full ones; behind it, the grid names the rayon; a rayon she did not choose is no chip', async () => {
    await seedCompte([CAT.A, 'Bavoir']);
    wire(routes());
    const screen = await mountApp();
    await screen.press('Opportunités');
    expect(screen.shows('Bazin riche')).toBe(true);
    expect(screen.canPress(CAT.A)).toBe(true);
    expect(screen.canPress('Bavoir'), 'the empty rayon is a chip').toBe(true);
    expect(screen.canPress(CAT.B), 'a rayon she did not choose is not').toBe(false);
    await screen.press('Bavoir');
    expect(screen.shows('Rien dans « Bavoir » pour l’instant.'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Bazin riche')).toBe(false);
    await screen.press(CAT.A);
    expect(screen.shows('Bazin riche')).toBe(true);
    expect(screen.shows('Rien dans « Bavoir » pour l’instant.')).toBe(false);
    screen.unmount();
  });
});

describe('RAYONS-HERITES-1 — a compte that chose « shoes » in the id era sees today’s « Chaussures » products, under ONE chip', () => {
  it('Escarpins (published as « Chaussures ») render for a `shoes` selection; the chips row carries « Chaussures » once even when the feed spells the rayon both ways', async () => {
    await seedCompte(['shoes']);
    const deuxOrthographes: Route[] = [
      (path) =>
        path === '/supply-projections'
          ? {
              status: 200,
              json: {
                offers: [
                  ...FEED.map((f) => ({
                    productVersionId: f.pv, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000,
                    available: 5, productName: f.nom, assetRefs: [], category: f.cat,
                  })),
                  {
                    productVersionId: 'pv-sh', offerVersion: 'ov-1', basePrice: 7_000, resellerCommission: 700,
                    available: 2, productName: 'Sandales anciennes', assetRefs: [], category: 'shoes',
                  },
                ],
                diagnostic: { status: 'ok', refusals: [] },
              },
            }
          : null,
      ...routes().slice(1),
    ];
    wire(deuxOrthographes);
    const screen = await mountApp();
    await screen.press('Opportunités');

    expect(screen.shows('Escarpins'), `on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    expect(screen.shows('Sandales anciennes')).toBe(true);
    for (const dehors of ['Bazin riche', 'Sac en cuir', 'Poussette double', 'Vase émaillé', 'Coiffeuse dorée']) {
      expect(screen.shows(dehors), dehors).toBe(false);
    }
    // ONE chip for the rayon — `press` would refuse two controls with one label.
    expect(screen.canPress('Chaussures')).toBe(true);
    await screen.press('Chaussures');
    expect(screen.shows('Escarpins')).toBe(true);
    expect(screen.shows('Sandales anciennes')).toBe(true);
    screen.unmount();
  });
});
