import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, wire, wiredEnv, type Route, type Screen } from './rendu';
import { resetFiles } from './doubles/expo-file-system';

/**
 * ═══ RENDU-RÉEL — REDESIGN-R4 phase 1: her first minutes, from a phone that
 * has never held an account to her first-shop list ═══
 *
 * The R4 pack's journey J01, driven on the mounted App (only `fetch` faked,
 * native stores doubled, no app code stubbed):
 *   · R01 « Votre boutique. Votre avenir. » — what Shop+ is and how she gets
 *     in, before any field; « Commencer » and « J'ai déjà un compte ».
 *   · R02 — a field the book refuses BY NAME is named back to her.
 *   · R04/R05 « Votre accès Shop+ » — account created, access not active yet,
 *     where the code comes from, and « Me déconnecter » as a way out.
 *   · R06 is walked in rendu-rayons-compte; here: an account that already has
 *     rayons is never asked again.
 *   · R07 « Votre première boutique » — five rows, each a fact the app holds;
 *     an unanswered read is « À vérifier »; one primary action, the first step
 *     not done; « Passer pour le moment », the accueil's « Reprendre » card,
 *     « Masquer »; opening the share sheet is « Partage lancé », never a
 *     receipt; an account with no record on this phone never meets the list.
 *
 * Every fake answers as the real door does (reseller-accounts-do.ts: signup
 * `{ ok, accountId, name, state, session }`, 400 `{ reason: 'bad_field',
 * field }`; admission `{ ok, state }`; logout `{ ok }`); the shop reads as in
 * rendu-partager. WHAT IT MAY NEVER CLAIM: appearance — the colours, the ring,
 * the note's ground live with the token checks and on his phone.
 */

const SESSION = 'SPS-AAAA-BBBB-CCCC-DDDD';
const PV = 'pv-sac';
const SF = 'sf-7777';
const SLUG = 'boutique-7777';

function storefront() {
  return {
    id: SF, resellerId: 'rs-7777', slug: SLUG, discoverable: true, curatedItems: [PV],
    name: 'Chez Awa', zone: 'Ouagadougou', category: 'mode',
    createdAt: '2026-12-13T08:00:00.000Z', updatedAt: '2026-12-13T08:00:00.000Z',
    tagline: '', bio: '', cover: { status: 'none' }, avatar: { mode: 'monogram' }, theme: 'laterite',
    sections: [], featuredItems: [], headerStyle: 'classique', productNotes: {},
  };
}

type Boutique = 'aucune' | 'avec_produit' | 'panne';

function routes(boutique: Boutique, etat = { state: 'pending_access' }, rayons?: readonly string[]): Route[] {
  return [
    (path) =>
      path === '/supply-projections'
        ? {
            status: 200,
            json: {
              offers: [{ productVersionId: PV, offerVersion: 'ov-1', basePrice: 10_000, resellerCommission: 1_000, available: 5, productName: 'Sac en cuir', assetRefs: [], category: 'Sacs' }],
              diagnostic: { status: 'ok', refusals: [] },
            },
          }
        : null,
    (path, body) =>
      path === '/reseller/signup'
        ? { status: 200, json: { ok: true, accountId: 'rs-7777', name: (body?.['name'] as string) ?? '', state: 'pending_access', session: SESSION } }
        : null,
    // The real session reply carries her rayons when she has some.
    (path) => (path === '/reseller/session' ? { status: 200, json: { ok: true, accountId: 'rs-7777', name: 'Awa', ...(rayons !== undefined ? { categories: rayons } : {}), state: etat.state } } : null),
    (path) => {
      if (path !== '/reseller/admission') return null;
      etat.state = 'active';
      return { status: 200, json: { ok: true, state: 'active' } };
    },
    (path) => (path === '/reseller/logout' ? { status: 200, json: { ok: true } } : null),
    (path) => {
      if (path !== '/storefronts') return null;
      if (boutique === 'panne') return { status: 500, json: { error: 'down' } };
      return { status: 200, json: (boutique === 'avec_produit' ? [{ id: SF, slug: SLUG, name: 'Chez Awa' }] : []) as never };
    },
    (path) => {
      if (!/^\/storefronts\/[^/]+$/.test(path)) return null;
      if (boutique === 'panne') return { status: 500, json: { error: 'down' } };
      if (boutique === 'aucune') return { status: 404, json: { error: 'not_found' } };
      return { status: 200, json: storefront() as never };
    },
    (path) =>
      /^\/listings\/by-pid\/[^/]+\/[^/]+\/economics$/.test(path)
        ? { status: 200, json: { listing: { id: `lst-${SF}-${PV}`, productVersionId: PV, markup: 1_000, version: 1, status: 'published' }, customerPriceFcfa: 11_000, resellerCommission: 1_000 } }
        : null,
  ];
}

async function seedCompte(state: 'pending_access' | 'active', categories?: readonly string[]): Promise<void> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  await expoAccessCodeStore('reseller-compte.v1.txt').write(
    JSON.stringify({ accountId: 'rs-7777', name: 'Awa', state, ...(categories !== undefined ? { categories } : {}) }),
  );
  await expoAccessCodeStore().write(SESSION);
}

async function lireFichier(nom: string): Promise<string | null> {
  const { expoAccessCodeStore } = await import('../src/sales/code-store');
  return expoAccessCodeStore(nom).read();
}

async function attendre(screen: Screen, texte: string, n = 14): Promise<void> {
  for (let i = 0; i < n && !screen.shows(texte); i += 1) await screen.settle();
}

/** The code door → « Valider mon accès » → the next screen. */
async function valider(screen: Screen): Promise<void> {
  await attendre(screen, 'Votre accès Shop+');
  await screen.type('SPA-1111-2222-3333-4444', "Votre code d'accès");
  await screen.press('Valider mon accès');
}

const compter = (screen: Screen, texte: string): number => screen.texts().filter((x) => x === texte).length;

beforeEach(() => {
  vi.resetModules();
  wiredEnv();
  resetFiles();
  process.env['EXPO_PUBLIC_ACCESS_GATE'] = 'on';
});

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
  delete process.env['EXPO_PUBLIC_ACCESS_GATE'];
});

describe('R01 · R02 · R04/R05 — the way in', () => {
  it('R01 — a fresh phone meets the welcome first: what Shop+ is and how she gets in, no field and no amount; « Commencer » opens the sign-up, « J’ai déjà un compte » the sign-in', async () => {
    wire(routes('aucune'));
    const screen = await mountApp();
    expect(screen.shows('Votre boutique. Votre avenir.'), JSON.stringify(screen.texts())).toBe(true);
    expect(screen.shows('Vendez sans acheter de stock')).toBe(true);
    expect(screen.shows('Deux étapes pour entrer')).toBe(true);
    expect(screen.shows("Créez votre compte, puis entrez le code d'accès que l'équipe Shop+ vous donne.")).toBe(true);
    // Nothing is asked before she chooses to start, and no figure is promised.
    expect(screen.tree.root.findAllByType('TextInput' as never)).toHaveLength(0);
    expect(screen.texts().join(' ')).not.toMatch(/FCFA|gagne/i);
    expect(screen.canPress('Opportunités'), 'the app stays behind the door').toBe(false);

    expect(screen.canPress("J'ai déjà un compte")).toBe(true);
    await screen.press("J'ai déjà un compte");
    expect(screen.shows('Heureuse de vous revoir'), JSON.stringify(screen.texts())).toBe(true);
    expect(screen.canPress('Je suis nouvelle ici')).toBe(true);
    await screen.press('Je suis nouvelle ici');
    expect(screen.shows('Créons votre compte'), JSON.stringify(screen.texts())).toBe(true);
    screen.unmount();

    const encore = await mountApp();
    expect(encore.canPress('Commencer')).toBe(true);
    await encore.press('Commencer');
    expect(encore.shows('Créons votre compte'), JSON.stringify(encore.texts())).toBe(true);
    const champs = encore.tree.root.findAllByType('TextInput' as never).map((i) => i.props['accessibilityLabel'] as string);
    // R02's order: name, phone, email, password — and no rayons on this form.
    expect(champs).toEqual(['Votre nom', 'Votre numéro WhatsApp', 'Votre email', 'Votre mot de passe (8 lettres ou plus)']);
    expect(encore.canPress('Sacs')).toBe(false);
    encore.unmount();
  });

  it('R02 — the book refuses a field BY NAME: the sentence names that field, the tree stands, and the act fires again', async () => {
    const tour = { n: 0 };
    const fils = wire([
      (path) => {
        if (path !== '/reseller/signup' || tour.n > 0) return null;
        tour.n += 1;
        return { status: 400, json: { ok: false, reason: 'bad_field', field: 'phone' } };
      },
      ...routes('aucune'),
    ]);
    const screen = await mountApp();
    const { TextInput } = await import('./doubles/react-native');
    await screen.press('Commencer');
    await screen.type('Awa Traoré', 'Votre nom');
    await screen.type('7', 'Votre numéro WhatsApp');
    await screen.type('awa@example.bf', 'Votre email');
    await screen.type('motdepasse', 'Votre mot de passe (8 lettres ou plus)');
    const focusAvant = TextInput.focused.length;
    await screen.press('Créer mon compte');
    await attendre(screen, 'Vérifiez « Votre numéro WhatsApp », puis réessayez.');
    expect(screen.shows('Vérifiez « Votre numéro WhatsApp », puis réessayez.'), JSON.stringify(screen.texts())).toBe(true);
    // The cursor went to the field she must fix — once the field could take it
    // (a field still locked by the send refuses focus, as on a phone).
    for (let i = 0; i < 4 && TextInput.focused.length === focusAvant; i += 1) await screen.settle();
    expect(TextInput.focused.slice(focusAvant), 'the named field took focus').toEqual(['Votre numéro WhatsApp']);
    expect(screen.shows('Créons votre compte'), 'the tree survived; she is still on her form').toBe(true);

    await screen.type('70 11 22 33', 'Votre numéro WhatsApp');
    expect(screen.canPress('Créer mon compte')).toBe(true);
    await screen.press('Créer mon compte');
    await attendre(screen, 'Votre accès Shop+');
    expect(fils.calls.filter((c) => c.path === '/reseller/signup')).toHaveLength(2);
    expect(fils.calls.filter((c) => c.path === '/reseller/signup')[1]!.body?.['phone']).toBe('70 11 22 33');
    expect(screen.shows('Votre accès Shop+'), JSON.stringify(screen.texts())).toBe(true);
    screen.unmount();
  });

  it('R04/R05 — the code door says her account is created and her access not active yet, where the code comes from, and « Me déconnecter » takes her out', async () => {
    await seedCompte('pending_access');
    const fils = wire(routes('aucune'));
    const screen = await mountApp();
    await attendre(screen, 'Votre accès Shop+');
    for (const ligne of [
      'Votre accès Shop+',
      'Votre compte est créé',
      "Votre accès n'est pas encore activé.",
      'Où trouver mon code ?',
      "C'est l'équipe Shop+ qui vous le donne. Il commence par SPA-.",
    ]) {
      expect(screen.shows(ligne), `${ligne} — on screen: ${JSON.stringify(screen.texts())}`).toBe(true);
    }
    expect(screen.canPress('Opportunités'), 'nothing to sell before her access is active').toBe(false);
    expect(screen.canPress('Valider mon accès'), 'armed only once a code is typed').toBe(false);

    expect(screen.canPress('Me déconnecter')).toBe(true);
    await screen.press('Me déconnecter');
    await attendre(screen, 'Vous êtes bien déconnectée. Revenez quand vous voulez.');
    expect(screen.shows('Vous êtes bien déconnectée. Revenez quand vous voulez.'), JSON.stringify(screen.texts())).toBe(true);
    expect(screen.shows('Heureuse de vous revoir')).toBe(true);
    // The phone forgot her, and the book was told with her session.
    expect(await lireFichier('reseller-compte.v1.txt')).toBeNull();
    expect(await lireFichier('reseller-access-code.v1.txt')).toBeNull();
    for (let i = 0; i < 4 && !fils.calls.some((c) => c.path === '/reseller/logout'); i += 1) await screen.settle();
    expect(fils.calls.find((c) => c.path === '/reseller/logout')?.auth).toBe(`Bearer ${SESSION}`);
    screen.unmount();
  });
});

describe('R06 skip · R07 « Votre première boutique »', () => {
  it('an account that already has rayons is never asked again: the code goes straight to her first-shop list', async () => {
    await seedCompte('pending_access', ['Sacs']);
    const fils = wire(routes('aucune', undefined, ['Sacs']));
    const screen = await mountApp();
    await valider(screen);
    let vuRayons = false;
    // The LIST itself (its section title), not the title alone: the accueil's
    // resume card carries « Votre première boutique » too.
    for (let i = 0; i < 14 && !screen.shows('Les étapes de votre boutique'); i += 1) {
      if (screen.shows("Qu'aimeriez-vous vendre ?")) vuRayons = true;
      await screen.settle();
    }
    expect(vuRayons, 'the rayons screen must not show for an account that has rayons').toBe(false);
    expect(screen.shows('Les étapes de votre boutique'), JSON.stringify(screen.texts())).toBe(true);
    expect(screen.canPress('Reprendre'), 'the list itself, not the accueil card').toBe(false);
    expect(fils.calls.some((c) => c.path === '/reseller/profile')).toBe(false);
    screen.unmount();
  });

  it('no shop yet: account and access « Confirmé », three steps « À faire »; the ONE action opens Personnaliser and « Retour » comes back; « Passer pour le moment », the accueil card, « Reprendre », « Masquer » — and the choice outlives a relaunch', async () => {
    await seedCompte('pending_access', ['Sacs']);
    wire(routes('aucune', undefined, ['Sacs']));
    const screen = await mountApp();
    await valider(screen);
    await attendre(screen, 'Les étapes de votre boutique');
    for (const ligne of ['Compte créé', 'Accès activé', 'Personnaliser ma boutique', 'Ajouter un produit', 'Partager ma boutique']) {
      expect(screen.texts(), ligne).toContain(ligne);
    }
    for (let i = 0; i < 6 && compter(screen, 'À faire') < 3; i += 1) await screen.settle();
    expect(compter(screen, 'Confirmé'), JSON.stringify(screen.texts())).toBe(2);
    expect(compter(screen, 'À faire')).toBe(3);
    expect(screen.shows('Avancez à votre rythme. Les étapes suivent l\'état réel de votre boutique.')).toBe(true);

    // The primary action is the first step not done: Personnaliser.
    expect(screen.canPress('Personnaliser ma boutique')).toBe(true);
    await screen.press('Personnaliser ma boutique');
    await attendre(screen, 'Personnaliser');
    expect(screen.shows('Les étapes de votre boutique'), 'Personnaliser opened in its place').toBe(false);
    // Two « Retour » here: the App chrome's « ← Retour » chip (0) and the
    // Personnaliser screen's own (1); the chip is the journey's step back.
    await screen.press('Retour', 0);
    await attendre(screen, 'Les étapes de votre boutique');
    expect(screen.shows('Les étapes de votre boutique'), JSON.stringify(screen.texts())).toBe(true);

    // « Passer pour le moment » → the accueil, which offers the list back.
    await screen.press('Passer pour le moment');
    await screen.settle();
    expect(screen.canPress('Opportunités'), JSON.stringify(screen.texts())).toBe(true);
    expect(screen.shows('Votre première boutique')).toBe(true);
    expect(screen.shows('2 étapes sur 5')).toBe(true);
    await screen.press('Reprendre');
    await attendre(screen, 'Les étapes de votre boutique');
    expect(screen.shows('Les étapes de votre boutique')).toBe(true);
    await screen.press('Retour');
    await screen.settle();

    // « Masquer »: the card goes, the phone remembers it for HER account.
    expect(screen.canPress('Masquer')).toBe(true);
    await screen.press('Masquer');
    await screen.settle();
    expect(screen.canPress('Reprendre')).toBe(false);
    expect(JSON.parse((await lireFichier('premiere-boutique.v1.txt')) ?? '{}')).toEqual({ accountId: 'rs-7777', partage: false, masque: true });
    screen.unmount();

    const relance = await mountApp();
    for (let i = 0; i < 6 && !relance.canPress('Opportunités'); i += 1) await relance.settle();
    expect(relance.canPress('Opportunités')).toBe(true);
    expect(relance.canPress('Reprendre'), 'hidden stays hidden after a relaunch').toBe(false);
    relance.unmount();
  });

  it('a read that has not answered is « À vérifier », never « À faire »', async () => {
    await seedCompte('pending_access', ['Sacs']);
    wire(routes('panne', undefined, ['Sacs']));
    const screen = await mountApp();
    await valider(screen);
    await attendre(screen, 'Les étapes de votre boutique');
    for (let i = 0; i < 4; i += 1) await screen.settle();
    expect(compter(screen, 'Confirmé'), JSON.stringify(screen.texts())).toBe(2);
    expect(compter(screen, 'À vérifier')).toBe(2);
    expect(compter(screen, 'À faire')).toBe(1);
    // Opening the unknown step is how she finds out.
    expect(screen.canPress('Personnaliser ma boutique')).toBe(true);
    screen.unmount();
  });

  it('shop live with a product: both « Confirmé »; the action is « Partager ma boutique » on HER product; opening the sheet reads « Partage lancé » (an intent, never a receipt), and the list ends on « Aller à l’accueil »', async () => {
    await seedCompte('pending_access', ['Sacs']);
    wire(routes('avec_produit', undefined, ['Sacs']));
    const screen = await mountApp();
    await valider(screen);
    await attendre(screen, 'Les étapes de votre boutique');
    for (let i = 0; i < 8 && compter(screen, 'Confirmé') < 4; i += 1) await screen.settle();
    expect(compter(screen, 'Confirmé'), JSON.stringify(screen.texts())).toBe(4);
    expect(compter(screen, 'À faire')).toBe(1);

    await screen.press('Partager ma boutique');
    // PIN EVOLVED (REDESIGN-R4 R45): this step still opens the share page of her product, which
    // no longer carries her shop's link and its « Partager ma boutique » (they moved to her
    // shop's sharing page, R43). Its one action, « Partager le lien du produit », opens the
    // sheet — the same intent this list counts — with her product's link in her shop.
    await attendre(screen, 'Partager le lien du produit');
    expect(screen.shows('Sac en cuir'), `Partager opens on her product: ${JSON.stringify(screen.texts())}`).toBe(true);
    const { Share } = await import('./doubles/react-native');
    const avant = Share.shared.length;
    await screen.press('Partager le lien du produit');
    await screen.settle();
    expect(Share.shared.length, 'the OS sheet was opened').toBe(avant + 1);
    expect((Share.shared[Share.shared.length - 1] as { message?: string }).message).toContain(`/s/${SLUG}?pid=${PV}`);

    await screen.press('Retour');
    await attendre(screen, 'Partage lancé');
    expect(screen.shows('Partage lancé'), JSON.stringify(screen.texts())).toBe(true);
    expect(JSON.parse((await lireFichier('premiere-boutique.v1.txt')) ?? '{}')).toMatchObject({ accountId: 'rs-7777', partage: true });
    expect(screen.canPress('Passer pour le moment'), 'nothing left to skip').toBe(false);
    expect(screen.canPress("Aller à l'accueil")).toBe(true);
    await screen.press("Aller à l'accueil");
    await screen.settle();
    expect(screen.canPress('Opportunités')).toBe(true);
    expect(screen.canPress('Reprendre'), 'a finished list is not offered back').toBe(false);
    screen.unmount();
  });

  it('a share sheet that cannot open on this phone is no share: the step stays « À faire », the phone keeps partage false, and the page shows her link (R48)', async () => {
    await seedCompte('pending_access', ['Sacs']);
    wire(routes('avec_produit', undefined, ['Sacs']));
    const screen = await mountApp();
    await valider(screen);
    await attendre(screen, 'Les étapes de votre boutique');
    for (let i = 0; i < 8 && compter(screen, 'Confirmé') < 4; i += 1) await screen.settle();
    expect(compter(screen, 'À faire'), JSON.stringify(screen.texts())).toBe(1);

    await screen.press('Partager ma boutique');
    await attendre(screen, 'Partager le lien du produit');
    const { Share } = (await import('./doubles/react-native')) as unknown as { Share: { share: (c: unknown) => Promise<unknown> } };
    Share.share = async () => {
      throw new Error('Share is not available on this phone');
    };
    await screen.press('Partager le lien du produit');
    await attendre(screen, 'Le partage direct n’est pas disponible');
    expect(screen.shows('Le partage direct n’est pas disponible'), JSON.stringify(screen.texts())).toBe(true);

    await screen.press('Retour');
    await attendre(screen, 'Les étapes de votre boutique');
    for (let i = 0; i < 4; i += 1) await screen.settle();
    expect(screen.shows('Partage lancé'), JSON.stringify(screen.texts())).toBe(false);
    expect(compter(screen, 'À faire')).toBe(1);
    expect(JSON.parse((await lireFichier('premiere-boutique.v1.txt')) ?? '{}')).toMatchObject({ accountId: 'rs-7777', partage: false });
    expect(screen.canPress('Partager ma boutique'), 'she can try again').toBe(true);
    screen.unmount();
  });

  it('an account admitted before this screen existed — no record on this phone — never meets the list nor the card', async () => {
    await seedCompte('active');
    wire(routes('aucune', { state: 'active' }));
    const screen = await mountApp();
    for (let i = 0; i < 6 && !screen.canPress('Opportunités'); i += 1) await screen.settle();
    expect(screen.canPress('Opportunités'), JSON.stringify(screen.texts())).toBe(true);
    // Time for the phone's record read and the shop read to land.
    for (let i = 0; i < 4; i += 1) await screen.settle();
    expect(screen.shows('Votre première boutique')).toBe(false);
    expect(screen.canPress('Reprendre')).toBe(false);
    screen.unmount();
  });

  it('a stale copy on the phone: the book answers that her account was ALREADY active (`deja`), so no first-shop steps, no rayons screen, no record', async () => {
    await seedCompte('pending_access');
    const fils = wire([
      (path) => (path === '/reseller/admission' ? { status: 200, json: { ok: true, state: 'active', deja: true } } : null),
      ...routes('aucune'),
    ]);
    const screen = await mountApp();
    await valider(screen);
    for (let i = 0; i < 10 && !screen.canPress('Opportunités'); i += 1) {
      expect(screen.shows("Qu'aimeriez-vous vendre ?"), 'no rayons screen for an admission from before').toBe(false);
      await screen.settle();
    }
    expect(screen.canPress('Opportunités'), JSON.stringify(screen.texts())).toBe(true);
    for (let i = 0; i < 4; i += 1) await screen.settle();
    expect(fils.calls.some((c) => c.path === '/reseller/admission')).toBe(true);
    expect(screen.shows('Les étapes de votre boutique')).toBe(false);
    expect(screen.canPress('Reprendre')).toBe(false);
    expect(await lireFichier('premiere-boutique.v1.txt')).toBeNull();
    screen.unmount();
  });

  it('the card belongs to the account that earned it: another account on the same phone never sees it', async () => {
    // A shared phone: the record a first account left (not hidden) stays on
    // disk; the account now signed in is someone else.
    const { expoAccessCodeStore } = await import('../src/sales/code-store');
    await expoAccessCodeStore('premiere-boutique.v1.txt').write(JSON.stringify({ accountId: 'rs-1111', partage: false, masque: false }));
    await seedCompte('active');
    wire(routes('aucune', { state: 'active' }));
    const screen = await mountApp();
    for (let i = 0; i < 6 && !screen.canPress('Opportunités'); i += 1) await screen.settle();
    expect(screen.canPress('Opportunités'), JSON.stringify(screen.texts())).toBe(true);
    // Time for the phone's record read and the shop read to land.
    for (let i = 0; i < 4; i += 1) await screen.settle();
    expect(screen.shows('Votre première boutique')).toBe(false);
    expect(screen.canPress('Reprendre')).toBe(false);
    screen.unmount();
  });
});
