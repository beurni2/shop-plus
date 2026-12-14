/**
 * WO-4.1 — the reseller journey as DATA. The App renders a stack over this
 * map; the spine test walks it (BFS from START must reach every screen except
 * exactly the six Cercle screens, which stay mounted with no door until SP9 —
 * CERCLE-FERME-1) so the walkable-world promise is asserted, not assumed. No
 * navigation library: a state stack keeps the bundle inside the E4 budgets.
 */

export type Screen =
  | 'accueil'
  | 'opportunites'
  | 'fiche'
  | 'vitrine'
  | 'personnaliser'
  | 'lien'
  | 'gains'
  | 'ventes'
  // LE CERCLE (SP9 — founder-override scoped to UI + certified mock, journaled)
  | 'cercle'
  | 'campnew'
  | 'campaign'
  | 'funding'
  | 'reput'
  | 'membres'
  // PROFIL-REVENDEUR-1 (founder order 2026-08-25) — her registration data and
  // her rayons, viewable and editable. A dock hub, reached by its tab
  // (REDESIGN-R4 phase 2 retired the accueil header that also led here).
  | 'profil'
  // PROFIL-PRO-1 (founder order 2026-09-12: « make it be like a real
  // professional and well structured profile screen ») — the profile is a
  // HUB with one leaf per task: her details, her rayons, her password. Each
  // leaf has one form, one « Enregistrer » and « Retour »; none goes onward.
  | 'profil-infos'
  | 'profil-rayons'
  | 'profil-mdp'
  // REDESIGN-R4 phase 5b — R59 « État de synchronisation »: her outbox, from the hub.
  | 'profil-envois'
  // REDESIGN-R4 phase 1 (R07) — « Votre première boutique »: the first-shop
  // checklist. Opened by itself right after her admission on this phone, and
  // from the accueil's « Reprendre » card while she has not hidden it. It
  // gates nothing; each of its rows reads a fact the app already holds.
  | 'premiere-boutique'
  // REDESIGN-R4 phase 3 (R23) — one of HER products, opened from its row on
  // Ma Vitrine: her gain, the price, whether it can sell today, its voice
  // note, « Partager ce produit », the amount she adds, and its removal.
  | 'mon-produit'
  // REDESIGN-R4 phase 4 (R43) — « Faites connaître votre boutique »: her live
  // shop's link and its sharing roads, with no product to pick first. Opened
  // from her shop's « Partager ma boutique ». (R44, the product to share, is a
  // sheet over it, not a screen.)
  | 'boutique-partage'
  // R46 — her shop's spoken code, its QR and its public link.
  | 'code-boutique'
  // R47 — her printable poster, opened in the browser.
  | 'affiche'
  // REDESIGN-R4 phase 5a (R50/R51) — one of her sales, from the row the feed
  // sent and nothing else: her gain, the facts the row proves, and why it
  // needs her attention when it does.
  | 'vente'
  // R54 — one held gain: the sale, the reason the order gave, where the check
  // stands, and her one sentence to contest it.
  | 'gain-retenu';

export const START: Screen = 'accueil';

/** Forward edges only — « Retour » pops the stack and is always available. */
export const JOURNEY: Record<Screen, readonly Screen[]> = {
  // accueil → gains and accueil → profil are the hub waypoints the dock's
  // tabs jump to (toHub): no in-content button walks them since the R4 home
  // (REDESIGN-R4 phase 2), and they stay so each hub is reachable from START.
  // CERCLE-FERME-1 (founder, 2026-11-26: hide the demo Cercle until it is
  // built) — no edge into the Cercle: its home card is gone with it.
  accueil: ['opportunites', 'gains', 'ventes', 'profil', 'premiere-boutique'],
  // WO-VITRINE-FLOW — Opportunités → Fiche (single product, add to vitrine) →
  // Ma vitrine → Partager.
  //
  // APERÇU-CLIENTE RETIRÉ (founder order 2026-08-03): `pubvitrine` was a replica
  // of the cliente view reachable from Ma vitrine AND from Personnaliser. Both
  // edges go with the screen — a journey map that still names a screen nobody
  // can reach is a map that lies about the app.
  // REDESIGN-R4 R13 — an empty list for HER rayons (or an empty chosen
  // rayon) offers « Modifier mes rayons », her rayons leaf; « Retour » brings
  // her back. R17 — « Partager ce produit » on the added receipt opens Partager.
  opportunites: ['fiche', 'profil-rayons'],
  fiche: ['vitrine', 'lien'],
  // REDESIGN-R4 R22 — each row opens that product's own page (R23), and the
  // page's « Partager ce produit » opens Partager.
  // REDESIGN-R4 R43 — her shop's « Partager ma boutique » opens its sharing
  // page; from there a product (R44 → R45), her code (R46), her poster (R47).
  vitrine: ['lien', 'personnaliser', 'mon-produit', 'boutique-partage'],
  'mon-produit': ['lien'],
  'boutique-partage': ['lien', 'code-boutique', 'affiche'],
  'code-boutique': ['affiche'],
  affiche: [],
  personnaliser: [],
  lien: ['gains'],
  // GAINS-OPP-1 — the `gains → opportunites` edge existed for ONE render site,
  // the « Les opportunités » button the founder found on this screen; with the
  // button gone nothing declares it, and the rule three lines above cuts both
  // ways — an edge no UI walks is the same lie as a screen nobody reaches. The
  // dock's own `toHub` does not travel this map.
  // REDESIGN-R4 R53 → R54 — a held sale's row opens its own page.
  gains: ['gain-retenu'],
  // WO-7.2a — S7: « Mes ventes » (the sales list). VENTE-DETAIL-RETIRÉ
  // (AUDIT-SHOP-2 F-42) removed a detail that rendered a demo sale on every
  // mount. REDESIGN-R4 R50 brings one back built from her real row only, and
  // each row walks to it. R52 — an empty list offers « Partager ma boutique ».
  ventes: ['vente', 'boutique-partage'],
  // R50 — « Voir mes gains »; R51 — a held sale's « Voir pourquoi ».
  vente: ['gains', 'gain-retenu'],
  // R54 — « Voir la vente concernée ».
  'gain-retenu': ['vente'],
  // CERCLE (HANDOFF §4): hub → wizard / campaign / funding / reputation /
  // members / share; the wizard and the campaign both exit into Partager
  // (« Pack de partage », campaign badge riding).
  cercle: ['campnew', 'campaign', 'funding', 'reput', 'membres', 'lien'],
  campnew: ['lien'],
  campaign: ['lien'],
  funding: [],
  reput: [],
  membres: [],
  // PROFIL-PRO-1 — the three leaves open from the hub's own rows.
  // CERCLE-FERME-1 (founder, 2026-11-26) — her page's Cercle row is closed
  // too: the six Cercle screens above stay mounted under the SP9 scoped
  // override, and no touch reaches them until the gate opens.
  profil: ['profil-infos', 'profil-rayons', 'profil-mdp', 'profil-envois'],
  'profil-infos': [],
  'profil-rayons': [],
  'profil-mdp': [],
  'profil-envois': [],
  // R07 — its one primary action opens the first step she has not done:
  // Personnaliser, then a product from Opportunités, then Partager.
  'premiere-boutique': ['personnaliser', 'opportunites', 'boutique-partage'],
};
