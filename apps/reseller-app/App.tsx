import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { AppState, BackHandler, FlatList, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
// R4 sizes (founder's card 2026-12-15 « Yes, add it »): React Native's own
// SafeAreaView pads on iOS only. Android draws edge to edge, so the app sat
// under the status bar and the buttons bar. This one pads on both.
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { File } from 'expo-file-system';
import { type as t2, radius } from '@platform/ui-tokens';
import { sharedColour, shopColour } from './src/ui/couleurs';
import { spacing, touch, interaction, dimension } from '@platform/ui-tokens/legacy';
import { DISPLAY_FAMILY, TEXT_FAMILY, TEXT_FAMILY_BOLD } from './src/ui/faso-fonts';
import { IconAccueil, IconChevron, IconProduits, IconGains, IconProfil, IconVitrine, IconCoche, IconVoix, IconTelephone, IconCle, IconOeil, IconHorloge } from './src/ui/icons';
import { formatFcfa } from './src/earnings';
import { IS_PREVIEW } from './src/preview';
import { t, tf } from './src/i18n';
import type { LigneRetenue } from './src/sales/gains-screen';
import { JOURNEY, START, type Screen } from './src/journey';
import { frenchDate } from './src/share/hub';
import { FeuilleProduits, type ProduitAPartager } from './src/share/feuille-produits';
import { RepliPartage } from './src/share/repli-partage';
import { QrCode } from './src/qr/QrCode';
import { afficheQrUrl, boutiqueShareUrl, productShareUrl } from './src/qr/identity';
import { FONTS_TO_LOAD } from './src/ui/fonts-load';
import { foldVitrine, type VitrineEvent } from './src/vitrine/collection';
import { marginBreakdown, markupCap, defaultMarkup } from './src/vitrine/margin';
import { PhotoGallery } from './src/ui/photo-gallery';
import { FeuilleMarge } from './src/ui/feuille-marge';
import { FeuilleFiltres } from './src/ui/feuille-filtres';
import { FiltresVitrine, LigneProduit } from './src/ui/ligne-produit';
import { FiltresVentes, LectureVentes, LigneVente, SwitchVentesGains } from './src/ui/ventes-r4';
import { comptesVentes, detailVente, filtrerVentes, ventesR4, type FiltreVentes } from './src/sales/ventes-r4';
import { CarteIndisponible, ConfirmRetrait } from './src/ui/produit-indisponible';
import { ConfirmAbandon, ConfirmDeconnexion, EcranEnvois, texteAction } from './src/ui/profil-r4';
import { envoisR4, resultatVerification, resumeEnvois } from './src/offline/envois-r4';
import { compterFiltres, dansFiltre, estIndisponible, etatProduit, type Dispo, type FiltreVitrine } from './src/vitrine/etat-produit';
import { affinerOffres, nombreFiltres, FILTRES_AUCUNS, type FiltresOpp } from './src/vitrine/recherche';
import { changementOffre, type ChangementOffre } from './src/vitrine/offre-changee';
import { ProductClip, ProductPhoto } from './src/ui/product-clip';
import { vignette, vignetteSaufHero } from './src/vitrine/vignette';
import { cadreRatio, CADRE_DEFAUT } from './src/ui/cadre';
import { choisirClipActif } from './src/ui/clip-actif';
import { DuotoneTile } from './src/ui/signature';
import { CustomizeStack } from './src/vitrine/customize/screens';
import { resolveStorefrontService, deriveShortCode, saveRefusalToastKey, publierRefusalToastKey, estSessionRefusee, raisonReseau, verdictReplay, type SaveIssue, type SignedListing, type StorefrontIdentityPatch } from './src/vitrine/service';
import { withFocus, type Storefront } from './src/vitrine/customize/storefront';
import { loadOrMintIdentity, remintIdentity } from './src/identity/store';
import { resolveOfferSource, type Offer, type OfferFeed } from './src/vitrine/offers';
import { categoriesPresentes, filtrerOffres, filtrerParSelection, labelCategorie, rayonsDuLivre, RAYONS, autresRayons } from './src/vitrine/rayons';
import type { ResellerIdentity } from './src/identity/mint';
import { expoIdentityStore, expoRandomBytes } from './src/identity/expoStore';
import { FileAttente, PID_BOUTIQUE, type Bilan, type QueueEntry, type Titulaire } from './src/offline/queue';
import { expoFileAttenteStore } from './src/offline/expoStore';
import { useVoiceNotes, VoiceCardRow, VoiceNoteSheet, voiceCardLabel, type VoiceNotesController, type VoiceRemover, type VoiceUploader } from './src/vitrine/customize/voice-sheet';
import { noteOf } from './src/vitrine/customize/voice';
import {
  useCercle, CercleHub, CampWizard, CampaignActive, CampaignFunding, CercleReputation,
  CercleMembres,
} from './src/cercle/screens';
import { produit as cercleProduit, partagerBadge } from './src/cercle/model';
import { useVentesReelles } from './src/sales/use-ventes-reelles';
import { expoAccessCodeStore } from './src/sales/code-store';
import { decideAcces, gateArme } from './src/access/gate';
import { departStoreSur, etapesBoutique, etapesFaites, prochaineEtape, type DepartBoutique, type EtatEtape } from './src/access/premiere-boutique';
import {
  compteStoreSur,
  resolveCompteService,
  type CompteLocal,
  type CompteServicePort,
  type ProfilCompte,
  type ProfilPatch,
} from './src/access/compte-service';
import { identityFromDigits } from './src/identity/mint';
import { ecranAccueil } from './src/sales/accueil-model';
import {
  AppHeader,
  Card,
  CountUpAmount,
  EmptyState,
  GhostButton,
  Overline,
  PrimaryButton,
  ScreenTransition,
  SecondaryButton,
  Skeleton,
  StatusChip,
  TabBar,
  WaxBand,
  type ChipTone,
} from './src/ui/kit';

/**
 * WO-FP-SHOP — FASO PREMIUM over WO-4.1's walkable world. Same screens, same
 * edges, same back law, same money from the same frozen seed — the visual layer
 * moves off Grand Teint onto the v2 API (colour → sharedColour + shopColour,
 * type → the Bricolage/Instrument scale, radius → the rounded v2 geometry,
 * motion via the kit's seven fp* curves); the /legacy geometry groups (spacing,
 * touch, dimension) stay verbatim per the v2 scope. The navigation SEMANTICS are
 * untouched — tabs are waypoint RESETS (they jump only to states already
 * reachable from START along declared edges); go() and its edge guard are
 * byte-identical to WO-4.1.
 */

/** Resolve a scale value canon may state as a range to its max (RN has no clamp
 * — the fuller legible value; the one documented rule). */
/** POLICE-MESURE — the CEILING on the first-paint font wait. Not a measurement
 *  of anything (ruling ① 2026-07-12: no device millisecond is invented here);
 *  past it the app paints in the fallback, as it did before this slice. */
export const PLAFOND_ATTENTE_POLICES_MS = 1500;
/** FILE-ATTENTE-1 — how often the outbox tries again WHILE something waits
 *  (never when nothing does): one cheap attempt every half minute on a phone
 *  that may find its network back at any moment; the launch, the return to
 *  the front and her own tap fire it too. A CEILING on the wait, not a
 *  measurement of anything. */
export const DELAI_REJEU_MS = 30_000;

const rmax = (v: number | { readonly min: number; readonly max: number }): number =>
  typeof v === 'number' ? v : v.max;
/** RN fontWeight wants a string; the token carries the number. */
const w = (n: number): '400' | '700' | '800' => String(n) as '400' | '700' | '800';
/** The caps tracking the canon states as an em fraction (`.1em`), resolved to
 *  RN's absolute letterSpacing at use: `size * CAPS_TRACK`. */
const CAPS_TRACK = parseFloat(t2.scale.caps.letterSpacing);

/** Bottom-nav glyph colour: active = accent deep, inactive = muted (matches label). */
const navColor = (active: boolean): string => (active ? shopColour.deep : sharedColour.sub);

/* The money lines (prototype `.ml`/`.mlTot`): gross and the honest 20 % fee
 * as calm muted lines, a dashed rule, then the net — the strongest line,
 * never gross-first (SP-I04/SP-I12). */

/* ACCUEIL-HONESTY-1 — `chipTone(row: SaleRow)` lived here and mapped a DEMO
 * sale's status onto a chip colour. Its only caller was the accueil preview,
 * which now paints real `VenteLigne`s in « ink » exactly as « Mes ventes »
 * does, so the mapping had no input left. Deleted with its caller rather than
 * left behind for a future screen to rediscover and trust. */

/** The dock hubs — Accueil · Opportunités · Ma Vitrine · Gains · Profil
 * (CERCLE-PROFIL-1, founder order 2026-08-25: the Cercle tab is retired;
 * CERCLE-FERME-1, founder 2026-11-26: the Cercle hub has no door at all — its
 * six screens stay mounted under the SP9 scoped override and no tab, row or
 * card opens them). Tabs are waypoint resets, never journey edges. */
// REDESIGN-R4 R49/R53 — « Mes ventes » and « Mes gains » are the two views of
// one dock tab: each is a hub, and the switch on top jumps between them.
const HUBS: readonly Screen[] = ['accueil', 'opportunites', 'vitrine', 'ventes', 'gains', 'profil'];
/**
 * R4 sizes — which edges of the phone the shell keeps clear. On a hub the
 * bottom edge is the TAB BAR's: it pads itself (kit.tsx), so its own fill runs
 * under Android's buttons bar instead of a strip of ground below it. Every
 * other screen has no bar there, so the shell keeps the bottom clear itself.
 */
const BORDS_SANS_BAS = ['top', 'left', 'right'] as const;
const BORDS_TOUS = ['top', 'left', 'right', 'bottom'] as const;

/** Screens whose frame renders a big 28/800 title IN-CONTENT (planche) — the
 * chrome header title is suppressed for these so it isn't a duplicate. */
// REDESIGN-R4 R43 — « Faites connaître votre boutique » is too long for the
// one-line header, so it is said in the page, where it wraps.
const IN_CONTENT_TITLE: readonly Screen[] = ['vitrine', 'personnaliser', 'cercle', 'campnew', 'campaign', 'funding', 'reput', 'membres', 'boutique-partage'];

/** REDESIGN-R4 phase 1 (R07) — each checklist row's words, by step and by
 *  state. « Partage lancé » because opening the sheet proves no delivery. */
const ETAPE_KEY: Record<'compte' | 'acces' | 'perso' | 'produit' | 'partage', string> = {
  compte: 'depart.etape_compte',
  acces: 'depart.etape_acces',
  perso: 'depart.etape_perso',
  produit: 'depart.etape_produit',
  partage: 'depart.etape_partage',
};
const ETAT_KEY: Record<EtatEtape, string> = {
  confirme: 'depart.confirme',
  a_faire: 'depart.a_faire',
  a_verifier: 'depart.a_verifier',
  lance: 'depart.lance',
};

const SCREEN_TITLE_KEY: Record<Screen, string> = {
  accueil: 'app.title',
  // Hub screens present like the planche: brand in the header, the big
  // screen title (Bricolage 800/28) lives IN-CONTENT so the display type
  // lands. `opportunites.title` moves to the in-content heading (frame L113).
  opportunites: 'app.title',
  fiche: 'fiche.title',
  vitrine: 'vitrine.title',
  personnaliser: 'k.title',
  cercle: 'ce.hub_titre',
  campnew: 'ce.w1_titre',
  campaign: 'ce.hub_titre',
  funding: 'ce.f_titre',
  reput: 'ce.r_titre',
  membres: 'ce.m_titre',
  lien: 'lien.title',
  // Hub — brand in the header; the big « Gains » title lands in-content (frame L644).
  gains: 'app.title',
  // REDESIGN-R4 R49 — a hub now: the brand in the header, « Mes ventes » in-content.
  ventes: 'app.title',
  // R50/R54 — leaves carry their own name in the header, as her profile's do.
  vente: 'ventes.detail_titre',
  'gain-retenu': 'gains.retenu_titre',
  // Hub — brand in the header; the big « Mon profil » title lands in-content.
  profil: 'app.title',
  // PROFIL-PRO-1 — each leaf carries its own name in the header (one task,
  // one title) and renders no second title in the body.
  'profil-infos': 'profil.infos_titre',
  'profil-rayons': 'profil.rayons_titre',
  'profil-mdp': 'profil.mdp_titre',
  'profil-envois': 'profil.envois_titre',
  'premiere-boutique': 'depart.titre',
  'mon-produit': 'mon_produit.titre',
  // REDESIGN-R4 phase 4 — her shop's sharing pages (R43, R46, R47).
  'boutique-partage': 'partager.faire_connaitre',
  'code-boutique': 'partager.code_titre',
  affiche: 'partager.affiche_titre',
};

// BANDEAUX-RETIRÉS (2026-08-14) — SEAM-ERROR-VISIBILITY-1 and SEAM-PRESENCE-1
// stood here. They surfaced the resolved storefront base, the write key's
// PRESENCE and the feed's true state in the bottom strip, because unconfigured,
// 401, unreachable and genuinely-empty all render as ONE identical card by
// design. The founder ordered the strip removed; those three diagnostics went
// with it, and that loss is recorded in JOURNAL.md rather than left implicit.

/**
 * MARGE-EXACTE (founder, 2026-08-15) and MARGE-EFFACÉE (2026-08-26) — she types
 * the figure, and an emptied field is zero. Both laws now live in the amount
 * sheet (`src/ui/feuille-marge.tsx`, R16), the one place she sets what she adds:
 * REDESIGN-R4 phase 3 retired the inline field Ma Vitrine's cards carried.
 */

/** RF-1c — module scope on purpose: a store recreated each render would
 *  restart the hook's mount effect on every keystroke. */
const accessCodeStore = expoAccessCodeStore();
/** RESELLER-ACCOUNTS-1d — what the device knows about HER account (id, name,
 *  last-known state). Durable beside the bearer; never a credential. */
const compteStore = compteStoreSur(expoAccessCodeStore('reseller-compte.v1.txt'));
/** REDESIGN-R4 phase 1 (R07) — her first-shop checklist record, per account,
 *  started at her admission on this phone (src/access/premiere-boutique.ts). */
const departStore = departStoreSur(expoAccessCodeStore('premiere-boutique.v1.txt'));

/** REDESIGN-R4 R10 — when a read answered, as she reads a clock (« 14 h 05 »),
 *  with the day too when it was not today: a phone left open overnight must
 *  not pass yesterday's figures off as this morning's. */
function quandLu(ms: number): { readonly heure: string; readonly jour: string | null } {
  const d = new Date(ms);
  const jour = frenchDate(d.toISOString());
  return {
    heure: `${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`,
    jour: jour === frenchDate(new Date().toISOString()) ? null : jour,
  };
}

/**
 * MARQUE-MOT-1 (AUDIT-SHOP-2 F-78) — the mark beside her shop's name SAYS ITS
 * WORD. It used to be a bare check icon on the accueil, on Ma Vitrine and on
 * the share card — charter §5: « icons always paired with text ». The word is
 * « En ligne », which is what the mark means (the service answered her shop
 * live) and all it means: nobody has verified anything (HUB-ASSURANCE-1).
 */
function MarqueEnLigne() {
  return (
    <View style={styles.enLigne}>
      <IconCoche size={dimension.iconSizePx.badge} color={shopColour.primary} />
      <Text style={styles.enLigneMot}>{t('vitrine.en_ligne')}</Text>
    </View>
  );
}

/**
 * ═══ OPPORTUNITES-LEGER-1 (AUDIT-SHOP-2 F-49) — THE TILE OWNS ITS OWN WORK ═══
 *
 * The grid used to be one inline expression inside App: every photograph that
 * loaded wrote an App-level map and re-rendered EVERY tile, every tile mounted
 * its own native video player (clip or no clip — the hook cannot be
 * conditional), and any App re-render at all redrew the whole grid. On a
 * one-gigabyte Android with forty products that is forty players and a redraw
 * per photograph.
 *
 * Now the tile is a memoized component that keeps ITS photograph's shape as
 * its own state, and only the ONE tile the grid names `actif` — the one in
 * view — carries a player; the rest are the photograph alone. Its props are
 * primitives and stable callbacks, so a re-render of App reaches a tile only
 * when something about THAT tile changed.
 */
export interface OppTileProps {
  readonly item: Offer;
  /** Her net at the markup the fiche opens on — computed by the parent, a number. */
  readonly net: number;
  readonly deja: boolean;
  /** REDESIGN-R4 R11 — in her vitrine only as an add WAITING for the network. */
  readonly attente: boolean;
  /** The ONE tile whose clip plays: the one in view (the first clip tile until a layout is known). */
  readonly actif: boolean;
  readonly onOuvrir: (pid: string) => void;
  /** Where this tile sits in its column (y, height), so the grid can tell which clip is in view. */
  readonly onMesure: (pid: string, y: number, height: number) => void;
}

export const OppTile = memo(function OppTile({ item, net, deja, attente, actif, onOuvrir, onMesure }: OppTileProps) {
  // CADRE — the photograph's own shape, measured once when it loads. Local to
  // the tile: a second load of the same bytes reports the same ratio and
  // writes nothing, and no other tile hears about it.
  const [cadre, setCadre] = useState<number>(CADRE_DEFAUT);
  const mesurerCadre = useCallback((w: number, h: number) => {
    const ratio = cadreRatio(w, h);
    setCadre((cur) => (cur === ratio ? cur : ratio));
  }, []);
  const clip = item.videoRef !== undefined && item.videoRef !== '' ? item.videoRef : undefined;
  return (
    // §4 L70 — a tappable product TILE → its FICHE (journey edge
    // opportunites→fiche). RESELLER-UX-3 (founder reference): the
    // marketplace tile — SQUARE photo edge-to-edge on top (cover; a
    // square frame barely trims, which is why the reference looks
    // professional), then the compact detail: 2-line name, « Gagnez ≈
    // {net} net » as the price position (NET FIRST in render order —
    // SP-I04/I12; gross never), the base as the quiet metadata line,
    // the source pill and the honest épuisé chip. The estimate reads
    // at the default markup (0 — founder override), same figure the
    // fiche opens on.
    <Pressable
      style={({ pressed }) => [styles.oppTile, pressed && styles.pressed]}
      onPress={() => onOuvrir(item.productVersionId)}
      // OPPORTUNITES-LEGER-1 — where this tile sits in its column,
      // so the grid can tell which clip is in view.
      onLayout={(e) => onMesure(item.productVersionId, e.nativeEvent.layout.y, e.nativeEvent.layout.height)}
      accessibilityRole="button"
    >
      {/* CADRE (founder order: « Drop the square rule ») — the frame
          takes THIS photograph's proportions, bounded by cadreRatio.
          Unmeasured ⇒ the neutral square, so nothing jumps on first
          paint; measured ⇒ tall stays tall, and it is this per-product
          height that finally makes the two columns fall out of step. */}
      <View style={[styles.oppTileArt, { aspectRatio: cadre }]}>
        {/* RESELLER-PHOTOS-1 — the REAL photograph when the wire carries
            one (absolute URL, absolutized server-side with the same base
            as the buyer wire). No ref ⇒ the designed glyph tile. */}
        {/* VIDEO-PARTOUT — a clip PLAYS here when the product has one
            (muted, looping, the photograph underneath as the resting
            state); no clip ⇒ ProductClip renders the photo alone, so
            this branch reads exactly as it did before. */}
        {item.assetRefs[0] || item.videoRef ? (
          // OPPORTUNITES-LEGER-1 (F-49) — ONE player for the grid: the
          // tile in view plays its clip; every other tile is the
          // photograph alone, with no player behind it.
          //
          // THE PHOTOGRAPH NEVER UNMOUNTS (verifier, minor): it renders on
          // its own, always, and the clip surface is laid OVER it only
          // while this tile is the one in view. Swapping the whole
          // component on the hand-over unmounted and remounted the
          // <Image> as she scrolled — a possible blink of the tile's
          // ground on a 1 GB Android whose image cache has been trimmed.
          // The overlay carries no photograph of its own (the one
          // underneath is the fallback), and its player is released the
          // moment it leaves. Two components, each with a constant hook
          // set — never a hook behind a prop.
          <>
            {/* VIGNETTE-OPPORTUNITES-1 — two tiles to a row, each about half the
                screen wide: the 320 px copy, never the full photograph per
                tile. The product page keeps the full one. */}
            <ProductPhoto photoUri={item.assetRefs[0] !== undefined ? vignette(item.assetRefs[0]) : undefined} style={styles.artPhoto} onAspect={mesurerCadre} />
            {clip !== undefined && actif ? <ProductClip videoRef={clip} style={styles.oppTileClip} /> : null}
          </>
        ) : (
          <>
            <View style={styles.artTileStripe} />
            <Text style={styles.ficheHeroGlyph}>{item.productName.slice(0, 1)}</Text>
          </>
        )}
      </View>
      <View style={styles.oppCardBody}>
        <Text style={styles.oppTileName} numberOfLines={2}>{item.productName}</Text>
        {/* NET FIRST, in RENDER ORDER (SP-I04/I12): gagnez holds the
            tile's price position; the base is the metadata whisper. */}
        <Text style={styles.oppNet}>{tf('opportunity.gagnez', { amount: formatFcfa(net) })}</Text>
        <View style={styles.margeHeadRow}>
          <Overline>{t('fiche.prix_base')}</Overline>
          {/* R4 sizes — the figure is one unbreakable word (its spaces do not
              break); in a half tile at a large text size it split mid-number.
              It shrinks to fit its line instead, like the gains hero. */}
          <Text style={styles.oppTileBase} numberOfLines={1} adjustsFontSizeToFit>{formatFcfa(item.basePrice)}</Text>
        </View>
        {/* THE SOURCE MARK (founder ruling) — a PROVENANCE mark, not a
            location: boutik strips zone deliberately (supplier-
            identifying). Same pill family as « livré par Séra »,
            deliberately quieter than « Vérifiée ». CONSTANT, never data.
            HARD GATE: a second supplier makes this line a LIE. */}
        <View style={styles.oppSourcePill}>
          <Text style={styles.oppSourcePillText}>{t('opportunites.source')}</Text>
        </View>
        {/* Honest stock: a zero-stock offer says so on the tile, before
            she invests a tap (the wire's `available`, stated not styled). */}
        {item.available === 0 && <StatusChip tone="muted" label={t('opportunites.epuise')} />}
        {/* DÉJÀ-DANS-MA-VITRINE — said on the TILE, before she spends
            a tap on a fiche that can only tell her the same thing.
            Same chip family as « épuisé »: a fact about this product,
            stated rather than styled. */}
        {/* REDESIGN-R4 R11 — the listing state is the true one: live in her
            vitrine, or an add still waiting for the network (not yet in her
            shop, so never told as « déjà »). */}
        {deja && (
          <StatusChip tone={attente ? 'muted' : 'ok'} label={t(attente ? 'opportunites.attente' : 'opportunites.deja')} />
        )}
      </View>
    </Pressable>
  );
});

/**
 * ═══ REDESIGN-R4 phase 3 (R23) — HER PRODUCT'S OWN PAGE ═══
 *
 * Ma Vitrine lists her products as rows (R22); each row opens this page. It
 * was the card Ma Vitrine drew for every product, with an amount field typed
 * in place; the field is gone (the amount sheet, R16, is the one place she
 * sets what she adds), so a keystroke no longer redraws anything here. Her
 * gain leads (his card « Keep her gain first »), the price the cliente pays
 * follows, then what the gain is made of. A product she cannot sell today
 * (R25) shows why instead of figures, and nothing to share.
 */
/** CHANGER-MARGE-1 — what the service signed for one of her products. */
interface PrixSigne {
  readonly prix: number;
  readonly marge: number;
  readonly version: number;
  readonly commission?: number;
}
function prixSigneDe(l: SignedListing): PrixSigne {
  return {
    prix: l.customerPriceFcfa,
    marge: l.markup,
    version: l.version,
    ...(l.resellerCommission !== undefined ? { commission: l.resellerCommission } : {}),
  };
}

export interface VitrineCardProps {
  readonly item: Offer;
  readonly markup: number;
  readonly net: number;
  readonly client: number;
  /** What the supply says of it today (src/vitrine/etat-produit.ts): never
   *  « retire » or « inconnu » here, because both mean there is no offer to draw.
   *  What waits on her phone is `attente`, a separate fact. */
  readonly etat: Dispo;
  readonly ctl: VoiceNotesController;
  /** Which product a removal is in flight for, or null. */
  readonly retiring: string | null;
  readonly onGalerie: (name: string, refs: readonly string[], startAt?: number) => void;
  readonly onVoix: (pid: string, name: string) => void;
  readonly onPartager: (pid: string) => void;
  /** Opens the R24 question; nothing is removed by this tap alone. */
  readonly onRetirer: (pid: string) => void;
  /** R25 — « Actualiser la disponibilité »: the supply is asked again. */
  readonly onActualiser: () => void;
  /** Opens the amount sheet (R16) for this product. */
  readonly onModifier: (pid: string) => void;
  /** FILE-ATTENTE-1 — the intent this product is waiting to send (kept on the
   *  phone, not yet on the service), or null when the page is the shop's word. */
  readonly attente: 'ajout' | 'retrait' | null;
  readonly onAnnulerAttente: (pid: string) => void;
  /** A replay pass is in flight: « Annuler » sleeps meanwhile (a send that
   *  lands after a cancel would make « Rien n'a été envoyé » false). */
  readonly rejeu: boolean;
  /** REVENDEUSE-VRAIE-1 (AUDIT-3 A-01) — the service SIGNED this product's
   *  price, and the price here is the one it signed. */
  readonly signe: boolean;
  /** CHANGER-MARGE-1 — a new amount for this product is being signed. */
  readonly signature: boolean;
  /** R25 — her « Actualiser » is being answered / did not reach the supply. */
  readonly enLecture: boolean;
  readonly perime: boolean;
}

export const VitrineCard = memo(function VitrineCard({
  item, markup, net, client, etat, ctl, retiring, onGalerie, onVoix, onPartager, onRetirer, onActualiser, onModifier, attente, onAnnulerAttente, rejeu, signe, signature, enLecture, perime,
}: VitrineCardProps) {
  const pid = item.productVersionId;
  const indisponible = estIndisponible(etat);
  // VOIX-CARTE — which state the voice block draws. A note in hand
  // (recorded | pending | ready) gets the player row; the no-note states keep
  // the plain invitation strip unchanged.
  const noteVocale = noteOf(ctl.notes, pid);
  const noteEnMain =
    noteVocale.status === 'recorded' || noteVocale.status === 'pending' || noteVocale.status === 'ready';
  // CHANGER-MARGE-1 — her amount moves only where it can land: on a price the
  // service signed (it signs the next version), or on an add still waiting on
  // the phone (the kept intent carries the new amount). A price not read back
  // yet has nothing to re-sign, so the button sleeps and says why; a removal
  // on its way, or waiting, leaves the amount alone.
  const peutModifier = attente === 'ajout' || (attente === null && signe);
  // Her gain and the cliente's price are figures this phone can vouch for only
  // once the service signed them, or while the add with her amount waits on
  // the phone; before that the page says « Pas encore lu » (SP-I04: no figure
  // recomputed here). Her opening the page asks for the signed price.
  const connu = signe || attente === 'ajout';
  return (
    <View style={styles.monProduit}>
      {/* RESELLER-UX-3 — a SQUARE cover photograph and the thumbnail strip
          under it — each capture a tap into the gallery ON that photo. Sans
          photo, the duotone tile and no affordance. */}
      {item.assetRefs.length > 0 ? (
        <>
          <Pressable
            style={({ pressed }) => [styles.vitrineCardArt, pressed && styles.pressed]}
            onPress={() => onGalerie(item.productName, item.assetRefs)}
            accessibilityRole="button"
            accessibilityLabel={t('galerie.ouvrir')}
          >
            <ProductClip videoRef={item.videoRef} photoUri={item.assetRefs[0]} style={styles.artPhoto} />
          </Pressable>
          {item.assetRefs.length > 1 && (
            <View style={styles.thumbRow}>
              {item.assetRefs.map((ref, i) => (
                <Pressable
                  key={`${i}-${ref}`}
                  style={styles.thumb}
                  onPress={() => onGalerie(item.productName, item.assetRefs, i)}
                  accessibilityRole="button"
                  accessibilityLabel={t('galerie.ouvrir')}
                >
                  {/* VIGNETTE — small render, small file; the hero is always
                      capture 0 here, so index 0 re-uses the hero's file. */}
                  <Image
                    source={{ uri: vignetteSaufHero(ref, i, 0) }}
                    style={styles.artPhoto}
                    resizeMode="cover"
                  />
                </Pressable>
              ))}
            </View>
          )}
        </>
      ) : (
        <View style={styles.vitrineCardArt}>
          <View style={styles.artTileStripe} />
          <Text style={styles.vitrineCardGlyph}>{item.productName.slice(0, 1)}</Text>
        </View>
      )}
      <Text style={styles.monProduitNom} numberOfLines={3}>{item.productName}</Text>
      {/* FILE-ATTENTE-1 (F-17b) — QUEUED IS PENDING, NEVER DONE (Law 7): a
          product whose intent is still on the phone SAYS so, first, before
          any figure. */}
      {attente !== null && (
        <View style={styles.attenteChipRow}>
          <StatusChip tone="warn" label={t(attente === 'ajout' ? 'attente.chip_ajout' : 'attente.chip_retrait')} />
        </View>
      )}
      {indisponible ? (
        // R25 — why it cannot sell, its last price as one that can change
        // (only a price the service signed is « known »), and her two acts.
        <CarteIndisponible
          raison={etat === 'epuise' ? 'epuise' : 'retire'}
          dernierGain={signe ? net : null}
          dernierPrix={signe ? client : null}
          enLecture={enLecture}
          perime={perime}
          dansBoutique={attente !== 'ajout'}
          onActualiser={onActualiser}
          onRetirer={() => onRetirer(pid)}
          retraitPossible={attente === null && retiring === null}
        />
      ) : (
        <>
          {/* NET-FIRST hero — her gain is the biggest, deepest figure on her
              product (SP-I04/I12; his card « Keep her gain first »). Then the
              price the cliente pays, then what the gain is made of, in the
              product page's own words (RESELLER-UX-2 item 3). */}
          <Overline>{t('opportunity.net_label')}</Overline>
          {connu ? (
            <Text style={styles.vitrineNetHero}>{formatFcfa(net)}</Text>
          ) : (
            <Text style={styles.message}>{t('vitrine.etat_inconnu')}</Text>
          )}
          <Card style={styles.ficheMoneyCard}>
            {connu && (
              <View style={styles.ficheLigne}>
                <Text style={styles.ficheLigneLibelle}>{t('fiche.prix_cliente')}</Text>
                <Text style={styles.ficheLigneMontant}>{formatFcfa(client)}</Text>
              </View>
            )}
            {signe && <Text style={styles.noteLine}>{t('vitrine.prix_fixe')}</Text>}
            <View style={styles.ficheLigne}>
              <Text style={styles.ficheLigneLibelle}>{t('fiche.prix_base')}</Text>
              <Text style={styles.ficheLigneMontant}>{formatFcfa(item.basePrice)}</Text>
            </View>
            {connu && (
              <View style={styles.ficheLigne}>
                <Text style={styles.ficheLigneLibelle}>{t('fiche.marge_titre')}</Text>
                <Text style={styles.ficheLigneMontant}>{formatFcfa(markup)}</Text>
              </View>
            )}
            {etat === 'disponible' && (
              <View style={styles.ficheLigne}>
                <Text style={styles.ficheLigneLibelle}>{t('mon_produit.disponibilite')}</Text>
                <StatusChip tone="ok" label={t('vitrine.etat_disponible')} />
              </View>
            )}
          </Card>
          {/* The one loud act: only a product that can sell today, whose page
              is the shop's word (an add that has not landed has no link a
              cliente could open; a product about to leave is not shared). */}
          {etat === 'disponible' && attente === null && (
            <PrimaryButton label={t('fiche.partager_produit')} onPress={() => onPartager(pid)} />
          )}
          {attente !== 'retrait' && (
            <>
              <SecondaryButton
                label={signature ? t('k.publier.envoi') : t('fiche.modifier_marge')}
                onPress={() => onModifier(pid)}
                disabled={!peutModifier || signature || retiring !== null}
              />
              <Text style={styles.noteLine}>
                {t(peutModifier ? (attente === 'ajout' ? 'fiche.gain_note' : 'marge.changer_note') : 'mon_produit.prix_lecture')}
              </Text>
            </>
          )}
        </>
      )}
      {/* VOIX-VISIBLE (founder 2026-08-04) — the voice note is a real card:
          tinted panel, the mic in a filled disc, the state sentence on top
          (`voiceCardLabel` decides between « ajouter », « à publier » and
          « en attente », so it never claims more than the note is).
          FILE-ATTENTE-1 — none while the ADD still waits: the product is not
          on her shop yet, so the note's upload could only be refused. */}
      {attente !== 'ajout' && (
      <Pressable
        style={({ pressed }) => [styles.vitrineVoiceBtn, pressed && styles.pressed]}
        onPress={() => onVoix(pid, item.productName)}
        accessibilityRole="button"
        accessibilityLabel={t('k.voix.note_produit')}
      >
        <View style={styles.vitrineVoiceDisc}>
          <IconVoix size={dimension.iconSizePx.badge} color={shopColour.onPrimary} />
        </View>
        <View style={styles.vitrineVoiceTexte}>
          <Text style={styles.vitrineVoiceLabel}>{voiceCardLabel(ctl.notes[pid])}</Text>
          {!noteEnMain && <Text style={styles.vitrineVoiceSous}>{t('k.voix.carte_sous')}</Text>}
        </View>
      </Pressable>
      )}
      {/* VOIX-CARTE (founder 2026-08-13) — play/pause + the clock + « Refaire »
          ON the product. Refaire opens the sheet AND starts the take. */}
      {noteEnMain && attente !== 'ajout' && (
        <VoiceCardRow
          pid={pid}
          ctl={ctl}
          onRefaire={() => {
            onVoix(pid, item.productName);
            ctl.startRec(pid);
          }}
        />
      )}
      {/* FILE-ATTENTE-1 — a product that WAITS offers one act: take the intent
          back, the way OUT of an act that would otherwise fire by itself when
          the network returns. Otherwise « Retirer de ma vitrine » WHISPERS
          (§5: one primary action per screen) and opens the R24 question;
          an unavailable product carries it in its own card above. */}
      {attente !== null ? (
        <Pressable
          style={({ pressed }) => [styles.vitrineRetirer, pressed && styles.pressed]}
          onPress={() => onAnnulerAttente(pid)}
          disabled={rejeu}
          accessibilityRole="button"
          accessibilityState={{ disabled: rejeu }}
          accessibilityLabel={t(attente === 'ajout' ? 'attente.annuler_ajout' : 'attente.annuler_retrait')}
        >
          <Text style={styles.vitrineRetirerLabel}>{t(attente === 'ajout' ? 'attente.annuler_ajout' : 'attente.annuler_retrait')}</Text>
        </Pressable>
      ) : !indisponible ? (
        <Pressable
          style={({ pressed }) => [styles.vitrineRetirer, pressed && styles.pressed]}
          onPress={() => onRetirer(pid)}
          disabled={retiring !== null || signature}
          accessibilityRole="button"
          accessibilityState={{ disabled: retiring !== null || signature }}
          accessibilityLabel={t('vitrine.retirer')}
        >
          <Text style={styles.vitrineRetirerLabel}>
            {retiring === pid ? t('vitrine.retirer_encours') : t('vitrine.retirer')}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
});

/**
 * FILE-ATTENTE-1 (AUDIT-SHOP-2 F-17b) — WHAT WAITS ON HER PHONE, said where
 * the cards are. Two facts, each only when true: how many intents wait for
 * the network (with the one act she can take now — send them herself,
 * because an act that fires by itself must leave a way in as well as out),
 * and every intent the SERVICE refused on a replay, named, with the same
 * true sentence a refused tap would have earned and the one act that closes
 * it. Nothing here claims that anything landed: what landed left the file
 * and is read back from the shop like everything else on this screen.
 */
/** P6 — her waiting list could not be read: one calm sentence, one way to close it. */
function ListePerdue({ onFermer }: { readonly onFermer: () => void }) {
  return (
    <Card style={styles.attenteBandeau}>
      <Text style={styles.attenteTexte}>{t('attente.liste_perdue')}</Text>
      <Pressable
        style={({ pressed }) => [styles.attenteEnvoyer, pressed && styles.pressed]}
        onPress={onFermer}
        accessibilityRole="button"
      >
        <Text style={styles.attenteEnvoyerLabel}>{t('attente.liste_perdue_fermer')}</Text>
      </Pressable>
    </Card>
  );
}

/**
 * Why a send of hers stopped for good, in the sentence her own tap would have
 * earned — except a service that kept failing: its tap sentence says « try
 * again in a moment », and nothing ever sends this entry again.
 */
function raisonEchecKey(e: QueueEntry): string {
  const r = e.failureReason ?? '';
  if (raisonReseau(r) || r === 'supply_unavailable') return 'envois.echec_service';
  return e.name === 'storefront.identity' ? saveRefusalToastKey(r) : publierRefusalToastKey(r);
}

function AttenteBandeau({ nAttente, echecs, nomDe, rejeu, onEnvoyer, onAbandonner, boutiqueEnAttente, onDemanderAbandonBoutique }: {
  readonly nAttente: number;
  readonly echecs: readonly QueueEntry[];
  readonly nomDe: (pid: string) => string;
  readonly rejeu: boolean;
  readonly onEnvoyer: () => void;
  readonly onAbandonner: (pid: string) => void;
  /** REVENDEUSE-VRAIE-1 — a kept boutique change has no card of its own to
   *  carry « Annuler »; its way out lives here. */
  readonly boutiqueEnAttente: boolean;
  /** REDESIGN-R4 R60 — her shop's kept changes are asked about before they go. */
  readonly onDemanderAbandonBoutique: () => void;
}) {
  if (nAttente === 0 && echecs.length === 0) return null;
  return (
    <Card style={styles.attenteBandeau}>
      {nAttente > 0 && (
        <>
          <Text style={styles.attenteTexte}>
            {nAttente === 1 ? t('attente.bandeau_un') : tf('attente.bandeau_n', { n: String(nAttente) })}
          </Text>
          <Pressable
            style={({ pressed }) => [styles.attenteEnvoyer, pressed && styles.pressed]}
            onPress={onEnvoyer}
            disabled={rejeu}
            accessibilityRole="button"
            accessibilityState={{ disabled: rejeu }}
            accessibilityLabel={t('attente.envoyer')}
          >
            <Text style={styles.attenteEnvoyerLabel}>{rejeu ? t('attente.envoi_en_cours') : t('attente.envoyer')}</Text>
          </Pressable>
          {boutiqueEnAttente && (
            <Pressable
              style={({ pressed }) => [styles.vitrineRetirer, pressed && styles.pressed]}
              onPress={onDemanderAbandonBoutique}
              disabled={rejeu}
              accessibilityRole="button"
              accessibilityState={{ disabled: rejeu }}
              accessibilityLabel={t('attente.annuler_boutique')}
            >
              <Text style={styles.vitrineRetirerLabel}>{t('attente.annuler_boutique')}</Text>
            </Pressable>
          )}
        </>
      )}
      {echecs.map((e) => (
        <View key={e.pid} style={styles.attenteEchec}>
          <Overline>{t('attente.echec_titre')}</Overline>
          <Text style={styles.attenteEchecNom}>{nomDe(e.pid)}</Text>
          {/* The SAME sentence a refused tap earns (RAISON-NOMMEE-1): the
              service's named word decides, never the wire token. */}
          <Text style={styles.noteLine}>
            {t(raisonEchecKey(e))}
          </Text>
          <Pressable
            style={({ pressed }) => [styles.vitrineRetirer, pressed && styles.pressed]}
            onPress={() => onAbandonner(e.pid)}
            accessibilityRole="button"
            accessibilityLabel={t('attente.retirer_liste')}
          >
            <Text style={styles.vitrineRetirerLabel}>{t('attente.retirer_liste')}</Text>
          </Pressable>
        </View>
      ))}
    </Card>
  );
}

/**
 * RELATED-PARTY-1 (§6.5) — ONE held sale on « Mes gains »: her net, the BASIS
 * in plain words (a verdict she cannot see the basis of is not one she can
 * contest), the status when there is one, and the appeal path. « Contester »
 * opens ONE field and ONE action; her sentence rides her session to the
 * order; a failure is said and the action stays (a way out); a success shows
 * once the feed is re-read, so the screen tells what the ORDER holds, not what
 * the phone hoped. Bounded to 200 characters here and again at the service.
 */
function LienProcheLigne({
  ligne,
  contester,
  avecMontant = true,
}: {
  ligne: LigneRetenue;
  contester: (orderId: string, texte: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** R54 names the amount with the sale it belongs to, above this card. */
  avecMontant?: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [texte, setTexte] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [echec, setEchec] = useState<'pas_partie' | 'sans_reponse' | null>(null);
  const envoyer = async (): Promise<void> => {
    const phrase = texte.trim();
    if (phrase === '' || envoi) return;
    setEnvoi(true);
    setEchec(null);
    const res = await contester(ligne.orderId, phrase);
    setEnvoi(false);
    // ECRANS-REVENDEUSE-1 — no answer is not « pas partie »: her words may
    // have reached the order. Only an answer that refused says they did not.
    if (!res.ok) setEchec(res.reason === 'unreachable' ? 'sans_reponse' : 'pas_partie');
  };
  return (
    <View style={styles.champ}>
      {avecMontant ? <Text style={styles.gainsMontant}>{formatFcfa(ligne.netFcfa)}</Text> : null}
      {ligne.baseKeys.map((k) => (
        <Text key={k} style={styles.message}>{t(k)}</Text>
      ))}
      {ligne.statutKey !== undefined && <Text style={styles.gainsCompte}>{t(ligne.statutKey)}</Text>}
      {ligne.etat === 'a_contester' && !ouvert && (
        <SecondaryButton label={t('gains.lien_proche_contester')} onPress={() => setOuvert(true)} />
      )}
      {ligne.etat === 'a_contester' && ouvert && (
        <>
          <TextInput
            style={styles.champInput}
            value={texte}
            onChangeText={setTexte}
            placeholder={t('gains.lien_proche_champ')}
            accessibilityLabel={t('gains.lien_proche_champ')}
            maxLength={200}
            editable={!envoi}
            multiline
          />
          {echec !== null && (
            <Text style={styles.gainsCompte}>
              {t(echec === 'sans_reponse' ? 'gains.lien_proche_sans_reponse' : 'gains.lien_proche_pas_partie')}
            </Text>
          )}
          <PrimaryButton label={t('gains.lien_proche_envoyer')} onPress={() => { void envoyer(); }} disabled={envoi} />
        </>
      )}
    </View>
  );
}

/** Why her session ended — the sentence the fresh entrance opens with. */
type FinDeSession = 'session.finie' | 'session.deconnectee';

/**
 * ONE PHONE, MORE THAN ONE RESELLER: AN ENDED SESSION IS A FRESH APP.
 *
 * When her session ends — she signs out, or the book says it is over — every
 * piece of her state in memory (her shop, her prices, her sales, the session
 * the sales screen remembers) must be gone before the next reseller signs in
 * on this phone. Resetting each one by hand is a list that is never complete,
 * so the whole app starts again under a new key: the next mount reads only
 * what is on the phone, which the sign-out has already cleared. Her outbox is
 * closed first and its entries stay on the phone, hers (`src/offline/queue.ts`).
 *
 * Only the screen she was on carries over, and only when the BOOK ended her
 * session: she logs back in where she was, and that screen reads afresh with
 * the new session — or, when it showed one item held in memory, the screen
 * that opened it (`pileSansObjet`). A sign-out she chose starts at the beginning.
 */
/** VENTES-RELUES-1 — the screens drawn from ONE reading of her sales. */
const ECRANS_VENTES: ReadonlySet<Screen> = new Set<Screen>(['ventes', 'gains', 'vente', 'gain-retenu']);
/**
 * R4-SUITE — the screens that show ONE item held in this session's
 * memory (a product, a sale, a held gain, a link). The next session starts with
 * none, so she comes back to the screen that opened it, never to an empty one.
 */
const ECRANS_A_OBJET: ReadonlySet<Screen> = new Set<Screen>(['fiche', 'mon-produit', 'lien', 'vente', 'gain-retenu']);
function pileSansObjet(pile: readonly Screen[]): Screen[] {
  const i = pile.findIndex((e) => ECRANS_A_OBJET.has(e));
  return i < 0 ? [...pile] : pile.slice(0, Math.max(1, i));
}

export default function App() {
  const [session, setSession] = useState<{ n: number; fin: FinDeSession | null; pile: Screen[] | null }>({ n: 0, fin: null, pile: null });
  const finirSessionApp = useCallback(
    (fin: FinDeSession, pile: Screen[] | null) => setSession((s) => ({ n: s.n + 1, fin, pile })),
    [],
  );
  return (
    <SafeAreaProvider>
      <AppSession key={session.n} fin={session.fin} pile={session.pile} onFin={finirSessionApp} />
    </SafeAreaProvider>
  );
}

function AppSession({ fin, pile, onFin }: {
  fin: FinDeSession | null;
  pile: Screen[] | null;
  onFin: (fin: FinDeSession, pile: Screen[] | null) => void;
}) {
  // COLD-START LAW, CORRECTED (POLICE-MESURE, founder 2026-08-17): the result
  // is READ now. Its premise — a « metrics-close » system fallback — was false
  // on his phone, and painting before the faces land measures every line in the
  // fallback face. The gate itself sits just above the return, after every hook.
  const [facesPretes, faceErreur] = useFonts(FONTS_TO_LOAD);
  // R4 sizes — the toast floats above the tab bar, and the tab bar now grows
  // by the phone's bottom bar: without this, on Android the toast sat over the
  // tab labels.
  const basSur = useSafeAreaInsets().bottom;
  /**
   * THE WAIT IS BOUNDED, and this number is a CEILING, never a measurement:
   * ruling ① of 2026-07-12 says no device millisecond is ever invented and his
   * device is the only source of that one. Nothing here claims how long the
   * faces take. It says only that past this ceiling the app paints anyway, in
   * the fallback, exactly as it did before this slice — so a face fetched over
   * a stalled LAN in Expo Go can never leave her on an empty screen.
   */
  const [attenteExpiree, setAttenteExpiree] = useState(false);
  useEffect(() => {
    if (facesPretes) return;
    const minuteur = setTimeout(() => setAttenteExpiree(true), PLAFOND_ATTENTE_POLICES_MS);
    return () => clearTimeout(minuteur);
  }, [facesPretes]);
  const [stack, setStack] = useState<Screen[]>(pile ?? [START]);
  const screen = stack[stack.length - 1] ?? START;
  /** The screens as they stand now — read when her session ends, from callbacks minted on earlier renders. */
  const pileActuelle = useRef(stack);
  pileActuelle.current = stack;
  /**
   * THE RE-READ TRIGGERS, NAMED (not inlined into the dep arrays below).
   *
   * Two reasons, and the second is not style. First, a dep array reads better
   * as « re-read when she opens Ma Vitrine » than as a comparison. Second, and
   * concretely: `test/ui-kit.test.ts` slices this file per screen to pin the
   * net-first money law, and it anchors on the RENDER blocks. Naming the
   * triggers keeps the comparison out of the dep arrays, and the pin's anchors
   * were tightened to the render form in the same slice — a money pin that
   * quietly stops looking is worse than one that fails.
   */
  const surOpportunites = screen === 'opportunites';
  const surVitrine = screen === 'vitrine';
  const surPersonnaliser = screen === 'personnaliser';

  // WO-VITRINE-FLOW — the vitrine-collection seam, React-backed: an in-memory
  // VitrineEvent log in state + the shared `foldVitrine`. The flow calls the
  // port's interface methods (never demo-state mutation); VITRINE-REAL-BACKING
  // swaps the log for the live storefront source. Ancillary UI state: which
  // product the Fiche shows, which product Partager targets, the per-product
  // markups the reseller sets on Ma Vitrine, the share-card format, and the toast.
  const [vitrineLog, setVitrineLog] = useState<VitrineEvent[]>([]);
  const [ficheId, setFicheId] = useState<string | null>(null);
  /**
   * REDESIGN-R4 R16/R17/R19 — the product page's own moments, each for the
   * product it was opened on: the marge sheet open, the outcome of an add the
   * service CONFIRMED (founder card 2026-12-14 « Show "Produit ajouté" »: she
   * stays on the product and reads it), and terms that moved under her tap.
   * Opening a product clears all three.
   */
  const [margeOuverte, setMargeOuverte] = useState(false);
  // REDESIGN-R4 phase 3 — which of HER products has its page open (R23), the
  // filter on her list (R22), the product she is being asked to remove (R24),
  // the product whose amount sheet is open, and the one whose new amount the
  // service is signing.
  const [monProduitId, setMonProduitId] = useState<string | null>(null);
  const [filtreVitrine, setFiltreVitrine] = useState<FiltreVitrine>('tous');
  const [retraitDemande, setRetraitDemande] = useState<string | null>(null);
  const [margeProduit, setMargeProduit] = useState<string | null>(null);
  const [signatureEnCours, setSignatureEnCours] = useState<string | null>(null);
  const [erreurMarge, setErreurMarge] = useState<string | null>(null);
  // REDESIGN-R4 phase 5a — the filter on her sales (R49) and the sale whose
  // page is open (R50, and R54 for a held one).
  const [filtreVentes, setFiltreVentes] = useState<FiltreVentes>('toutes');
  const [venteOuverte, setVenteOuverte] = useState<string | null>(null);
  const [issueAjout, setIssueAjout] = useState<{ readonly pid: string; readonly titre: string; readonly phrase: string } | null>(null);
  const [ficheChangee, setFicheChangee] = useState<{ readonly pid: string; readonly c: ChangementOffre } | null>(null);
  const [shareId, setShareId] = useState<string | null>(null);
  const [markups, setMarkups] = useState<Record<string, number>>({});
  /**
   * PRIX-SIGNE-1 (AUDIT-SHOP-2 F-16) — the price the Worker SIGNED for each
   * product she lists, keyed by pid, read on entering Ma Vitrine. Before this,
   * the card and the share preview printed `markups[pid] ?? defaultMarkup` —
   * React state that dies with the session — so after a relaunch they showed
   * a cliente price the product link did not charge (measured: « 10 000 »
   * twice, the link charging 12 000, the by-pid route never asked).
   */
  const [prixSignes, setPrixSignes] = useState<Record<string, PrixSigne>>({});
  // RESELLER-UX-2 (founder walk, item 2) — the untouched-slider CTA gate is GONE
  // and so is the `markupTouched` state that carried it. The gate guarded against
  // signing the old defaulted 1 500 she never chose; with DEFAULT_MARKUP now 0
  // (founder override), the un-acted default signs the LOWEST cliente price and
  // her net is what the commission alone pays — publishing on arrival is a safe
  // deliberate act, not a trap, so the button lives the moment the seam is wired.
  const [publishing, setPublishing] = useState(false);
  /**
   * PAS-DE-BOUTIQUE (verifier MAJOR) — the service said « no boutique », and
   * that fact must OUTLIVE A TOAST. The recovery sentence first shipped as a
   * toast, which auto-clears in 2.6 s: the one sentence naming her next step,
   * for the exact founder-reported bug, flashed and was gone mid-read. The
   * state is identity-level, not per-product — no boutique means no adds at
   * all — so one flag serves every fiche. It renders as the persistent note
   * under the CTA (the `cta_non_relie` pattern: why this button cannot work,
   * stated where the button is) and clears the moment a publish succeeds.
   */
  const [sansBoutique, setSansBoutique] = useState(false);
  /**
   * ═══ FILE-ATTENTE-1 (AUDIT-SHOP-2 F-17b) — HER OUTBOX, ON THE PHONE ═══
   *
   * « Ajouter à ma vitrine » and « Retirer » with no network used to end in
   * a sentence, and the intent died with it — measured by the audit: one
   * toast, no second POST, ever, so D17's « every queued action survives
   * app-kill and reboot » measured nothing. Now a tap the NETWORK refused
   * (never one the service decided) is KEPT in a durable file on the phone
   * (`src/offline/queue.ts`, `Paths.document`), shown on Ma Vitrine as what
   * it is — waiting — and replayed by itself: at launch, when she brings the
   * app back to the front, every DELAI_REJEU_MS while something waits, and
   * on her own tap. Queued is pending, never done (Law 7): a waiting card
   * carries a chip and no share; nothing is claimed until the service
   * answers and the shop is read back.
   *
   * The file is a ref (the outbox is not render state); `attentes` is the
   * snapshot the screens read, refreshed after every change.
   */
  const fileAttente = useRef<FileAttente | null>(null);
  const [attentes, setAttentes] = useState<readonly QueueEntry[]>([]);
  const [fileOuverte, setFileOuverte] = useState(false);
  /** P6 — her list could not be read at open: said once on Ma Vitrine, until she closes it. */
  const [listePerdue, setListePerdue] = useState(false);
  const rafraichirAttentes = useCallback(() => setAttentes(fileAttente.current?.tout() ?? []), []);
  useEffect(() => {
    let live = true;
    // The file opens once the phone has said whose session this is: only
    // that account's entries are shown and sent (none, with nobody signed in
    // behind an armed gate; the entries no account owns, with the gate disarmed).
    void (async () => {
      const connu = await compteStore.read().catch(() => null);
      const titulaire: Titulaire = connu !== null ? { compte: connu.accountId } : gateArme() ? 'personne' : 'telephone';
      return FileAttente.ouvrir(expoFileAttenteStore(), { titulaire });
    })().then(
      (q) => {
        if (!live) return;
        fileAttente.current = q;
        setAttentes(q.tout());
        setFileOuverte(true);
        if (!q.restauree) setListePerdue(true);
      },
      // The damaged bytes could not even be kept aside: the list stays closed
      // (nothing overwrites them) and the app runs on its no-list road, where
      // an add with no network is said as not saved — never as kept.
      () => {
        if (live) setListePerdue(true);
      },
    );
    return () => {
      live = false;
    };
  }, []);
  const ajoutsEnAttente = useMemo(
    () => new Set(attentes.filter((e) => e.status === 'pending' && e.name === 'listing.publish').map((e) => e.pid)),
    [attentes],
  );
  const retraitsEnAttente = useMemo(
    () => new Set(attentes.filter((e) => e.status === 'pending' && e.name === 'listing.remove').map((e) => e.pid)),
    [attentes],
  );
  // R4-SUITE — the amount a kept add will sign lives in the file on
  // the phone, not in this session: after a relaunch her waiting card reads it
  // from there, so the figure she sees, and the one her sheet opens on, is the
  // one the replay signs — never the default.
  const margesEnAttente = useMemo(() => {
    const m: Record<string, number> = {};
    for (const e of attentes) {
      const v = e.payload['markup'];
      if (e.status === 'pending' && e.name === 'listing.publish' && typeof v === 'number') m[e.pid] = v;
    }
    return m;
  }, [attentes]);
  const echecsAttente = useMemo(() => attentes.filter((e) => e.status === 'failed'), [attentes]);
  // REVENDEUSE-VRAIE-1 (A-06) — her boutique's changes, kept while the network is away.
  const patchEnAttente = useMemo(() => {
    const e = attentes.find((x) => x.status === 'pending' && x.name === 'storefront.identity');
    return e === undefined ? undefined : ((e.payload['patch'] ?? {}) as StorefrontIdentityPatch);
  }, [attentes]);
  const identiteEnAttente = patchEnAttente !== undefined;
  const attenteDe = (pid: string): 'ajout' | 'retrait' | null =>
    ajoutsEnAttente.has(pid) ? 'ajout' : retraitsEnAttente.has(pid) ? 'retrait' : null;
  /** The product's name for the banner: the live feed's, else the name the
   *  intent carried (a reboot with no network has no feed), else « Ce produit ». */
  const nomAttente = (pid: string): string => {
    if (pid === PID_BOUTIQUE) return t('attente.boutique_nom');
    const nom = attentes.find((e) => e.pid === pid)?.payload['nom'];
    return offers.find((o) => o.productVersionId === pid)?.productName ?? (typeof nom === 'string' ? nom : t('attente.produit'));
  };
  // RESELLER-UX-2 (items 2 + 3) — the photo gallery: which product's photos are
  // open full-screen. null = closed (the voice-sheet idiom).
  const [gallery, setGallery] = useState<{ name: string; refs: readonly string[]; startAt?: number } | null>(null);
  // RESELLER-UX-3 — which capture the fiche héro shows (the reference's
  // thumbnail-switches-hero behaviour). Reset to 0 at every fiche open.
  const [ficheHeroIdx, setFicheHeroIdx] = useState(0);
  // CADRE (founder order 2026-08-03: « Drop the square rule ») — each tile
  // measures ITS photograph and keeps the shape itself (`OppTile`), since
  // OPPORTUNITES-LEGER-1: an App-level map re-rendered the whole grid once
  // per photograph that loaded.
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (toast === null) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);
  // Notes vocales — ONE controller (real capture, expo-audio) hosted here, so the
  // mic on each Ma Vitrine product card opens a record SHEET for THAT product
  // (founder Option A — recording lives with the product, not behind « Aa »).
  const [voiceSheet, setVoiceSheet] = useState<{ pid: string; name: string } | null>(null);
  // LE CERCLE — one controller (campaign + draft + the [MOCK-PARTENAIRE] port).
  const cercle = useCercle(setToast);
  // D5 — Partager opened from a Cercle surface carries the campaign badge.
  const [shareCampBadge, setShareCampBadge] = useState(false);
  const campShare = shareCampBadge && partagerBadge(cercle.camp) ? cercle.camp : null;
  // VITRINE-VISIBLE-1 (AUDIT-SHOP-2 F-13) — the fold no longer carries
  // `discoverable`: that fact is the SERVICE's (`liveStorefront.discoverable`)
  // and the toggle reads and writes it there. The session-local fold kept a
  // private flag that toasted « Publique » while writing nothing.
  const vitrineCol = useMemo(() => {
    const emit = (e: VitrineEvent) => setVitrineLog((l) => [...l, e]);
    const at = () => new Date().toISOString();
    const { live } = foldVitrine(vitrineLog);
    return {
      addToVitrine: (listingId: string) => emit({ type: 'listing.published', listingId, at: at() }),
      removeFromVitrine: (listingId: string) => emit({ type: 'listing.auto_hidden', listingId, at: at() }),
      listings: (): readonly string[] => live,
      has: (listingId: string) => live.includes(listingId),
    };
  }, [vitrineLog]);

  const go = useCallback(
    (next: Screen) => {
      if (!JOURNEY[stack[stack.length - 1] ?? START].includes(next)) return;
      setStack((s) => [...s, next]);
    },
    [stack],
  );
  const back = useCallback(() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)), []);
  // R4-SUITE — a profile save that answers after she already went
  // back must not pop her a second time: it leaves only the leaf it came from.
  const retourDe = useCallback(
    (ecran: Screen) => setStack((s) => (s.length > 1 && s[s.length - 1] === ecran ? s.slice(0, -1) : s)),
    [],
  );
  // R4-SUITE — Android's Back goes back one step, as « ← Retour »
  // does, and lets the phone leave only from Accueil (pack §2: Back closes the
  // current layer before leaving its owner). Registered ONCE, so a screen's own
  // named Back registered after it (Personnaliser's) is asked first.
  const pileRetour = useRef(stack);
  pileRetour.current = stack;
  // SAISIE-RETOUR-1 — while the entrance stands (her session ended, the stack
  // is kept for her return), Back is the entrance's own: it never eats the
  // kept screens behind it.
  const porteFermee = useRef(false);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (porteFermee.current || pileRetour.current.length <= 1) return false;
      back();
      return true;
    });
    return () => sub.remove();
  }, [back]);
  // Waypoint reset, never an edge: each hub state is already reachable
  // from START along declared edges; the tab jumps to that exact state.
  const toHub = useCallback((hub: Screen) => {
    setStack(hub === START ? [START] : [START, hub]);
  }, []);

  // RESELLER-STOREFRONT-WRITE-1 — the app's FIRST real outbound calls. The seam
  // resolves to the live service iff EXPO_PUBLIC_STOREFRONT_{BASE,WRITE_KEY} are
  // inlined; otherwise **null** (RESELLER-SEAM-HONESTY-1), never a demo adapter that
  // cannot fail. A re-tap is idempotent (same commandId/id), never a second shop —
  // and the identity behind it is now device-stored rather than per-session.
  // RESELLER-AUTH-1 — the adapters read her session at each call, so a signup
  // or a founder pause landing mid-session is honoured on the very next write.
  const service = useMemo(() => resolveStorefrontService(() => accessCodeStore.read()), []);
  // BROWSE-SUPPLY-1 — Opportunités now reads boutik's LIVE offers through this
  // Worker. The seven « (démo) » products are GONE, not filtered and not a fallback:
  // an unconfigured or failing wire shows the honest empty state, because a demo
  // label on a browse surface is something she would learn to ignore rather than
  // notice. `undefined` = still loading.
  const offerSource = useMemo(() => resolveOfferSource(() => accessCodeStore.read()), []);
  const [feed, setFeed] = useState<OfferFeed | undefined>(undefined);
  /**
   * REDESIGN-R4 R11/R13 — « Réessayer » asks the products again (a press, not
   * a poll), and a refresh that failed over a list she already has keeps the
   * list AND says it is the older one: kept is honest only when it is told.
   */
  const [lectureOffres, setLectureOffres] = useState(0);
  const [offresPerimees, setOffresPerimees] = useState(false);
  // R25 — a read of the products is on its way (her « Actualiser » says so).
  const [offresEnLecture, setOffresEnLecture] = useState(false);
  const feedRef = useRef(feed);
  feedRef.current = feed;
  const lectureFaite = useRef(0);
  const relireOffres = useCallback(() => {
    setFeed((f) => (f?.status === 'ok' ? f : undefined));
    setLectureOffres((n) => n + 1);
  }, []);
  useEffect(() => {
    let live = true;
    if (offerSource === null) {
      setFeed({ status: 'unconfigured' });
      return;
    }
    // ON ENTERING, NOT ON LEAVING (verifier MAJOR). A boolean dependency changes
    // in BOTH directions, so the first cut also re-read when she walked away —
    // roughly double the requests this comment promised, on a metered
    // connection. The first read still happens whatever screen she starts on
    // (`feed === undefined`); after that, only being on one of the two screens
    // asks again.
    // REDESIGN-R4 R25 — « Actualiser la disponibilité » on her product's page
    // is a press, and a press asks again wherever she is.
    const demandee = lectureOffres !== lectureFaite.current;
    lectureFaite.current = lectureOffres;
    if (feed !== undefined && !surOpportunites && !surVitrine && !demandee) return;
    setOffresEnLecture(true);
    void offerSource.list().then((f) => {
      if (!live) return;
      setOffresEnLecture(false);
      // FILE-ATTENTE-1 (F-17b) — THE READ IS ADDITIVE, FOR REAL. The comment
      // below promised « a failed refresh leaves what she was already reading
      // on screen », and the code did the opposite: `setFeed(f)` replaced an
      // « ok » feed with « unavailable », so with no network every entry into
      // Ma Vitrine or Opportunités emptied her products — her live ones, and
      // now the card that WAITS. A refresh that could not be read keeps the
      // last list she had; the first read (no list yet) still lands as it is.
      // LECTURE-VRAIE-1 — an EMPTY list read earlier is nothing to keep: kept,
      // it would say « no products » on a read that did not say so.
      setFeed((prev) => (f.status !== 'ok' && prev?.status === 'ok' && prev.offers.length > 0 ? prev : f));
      setOffresPerimees(f.status !== 'ok' && feedRef.current?.status === 'ok');
      // SESSION-LECTURES-1 — « not signed in » is a reason to ask, never the
      // verdict: the session read says whether her session ended.
      if (f.status === 'unavailable' && f.refuse === true) void verifierSessionRef.current();
    });
    return () => {
      live = false;
      setOffresEnLecture(false);
    };
    /**
     * ═══ OPPORTUNITÉS RE-READS (founder, 2026-08-11) ═══
     *
     * « When products are deleted from another supplier's listing, these
     * products are still present in opportunité on shop+. »
     *
     * `offerSource` is a `useMemo` with no deps, so this used to fire EXACTLY
     * ONCE per app process. A product deleted in Boutik+ therefore stayed on her
     * browse screen — and on Ma Vitrine, which filters the same list — until she
     * killed and reopened the app, which on a phone can be days. (Boutik+'s own
     * delete is sound: driven against its real Worker, the deleted offer leaves
     * the very collection this list reads, in the same request.)
     *
     * Opening the screen is the natural, deliberate refresh — the same idiom
     * `liveStorefront` already uses for Personnaliser, and it costs one request
     * per visit rather than a poll on a metered connection.
     *
     * The read is ADDITIVE, never a blanking one: `setFeed` replaces the list
     * only when an answer arrives, so a failed refresh leaves what she was
     * already reading on screen instead of emptying her shop over a hiccup.
     */
  }, [offerSource, surOpportunites, surVitrine, lectureOffres]);
  const offers: readonly Offer[] = feed?.status === 'ok' ? feed.offers : [];
  /**
   * CATEGORIES-OPPORTUNITES-1 — her category choice on the browse screen.
   * The chips are DATA-DRIVEN from the live feed (a category exists on the
   * row because a product carries it), and the ACTIVE filter is re-derived
   * against the current feed: a category whose last product was deleted in
   * Boutik+ silently falls back to « Tout » on the next re-read, never a
   * stranded empty grid under a stuck chip. Pure derivation, no effect.
   */
  const [catFiltre, setCatFiltre] = useState<string | null>(null);
  /** REDESIGN-R4 R11/R12 — her search over the products read, and the filters sheet's two choices. */
  const [rechercheOpp, setRechercheOpp] = useState('');
  const [filtresOpp, setFiltresOpp] = useState<FiltresOpp>(FILTRES_AUCUNS);
  const [filtresOuverts, setFiltresOuverts] = useState(false);
  // RESELLER-IDENTITY-1 — the identity is now DEVICE-STORED and minted ONCE from the
  // OS CSPRNG, replacing a `Math.random` mint that was stable only per SESSION. That
  // regenerated `resellerId` on every restart and every preview republish, so the
  // founder was a DIFFERENT RESELLER each session and his slug moved every time
  // (aichomod-8291 → chezaichamod-4911). `undefined` = still loading; `null` = the
  // mint or the persist FAILED, which is an honest state and never a fabricated id.
  const [identity, setIdentity] = useState<ResellerIdentity | null | undefined>(undefined);
  /**
   * RESELLER-UX-1 items 5+6 — HER LIVE SHOP, READ BACK, NEVER COMPUTED. `undefined`
   * = not yet asked; `null` = asked, none exists. The slug here comes from the
   * service's own list (or the create response), which is the toast law applied to
   * navigation and sharing: an address nobody stored must never be printed, opened,
   * or SHARED. Sharing was the sharpest instance — a live product shared under the
   * demo slug opened a stranger's demo shop, which is exactly what the founder saw.
   */
  // EN-LIGNE-1 (founder, 2026-10-02; canon 3.27.0 §4.1) — `enLigne` is the
  // service's own `discoverable`: a shop that is not en ligne is CLOSED to
  // buyers, so the « En ligne » mark may only ever say what the list said.
  const [liveShop, setLiveShop] = useState<{ slug: string; enLigne: boolean } | null | undefined>(undefined);
  /** F-18 — TRUE after a directory read failed and no answer has landed since. */
  const liveShopEnFaute = useRef(false);
  useEffect(() => {
    if (service === null || identity === null || identity === undefined) return;
    // BADGE-FIABLE (founder, 2026-08-17) — `undefined` is « never answered »:
    // the read failed or has not landed. This effect used to run ONCE per
    // session, so one patchy-2G failure at launch hid the vérifié mark until
    // restart, for a genuinely live shop. It now re-asks on every navigation
    // until an answer exists; an ANSWER (row or null) is stable — publish and
    // the create-response adoption move it from there.
    if (liveShop !== undefined) return;
    // PORTS-DELAI-1 (AUDIT-SHOP-2 F-18) — a read that FAILED is answered-with-
    // fault, not « never asked »: it is re-asked only on entering a screen that
    // shows the badge (accueil, Ma Vitrine, Personnaliser), never on every tab.
    // Measured: five tabs on a dead wire cost five directory reads.
    if (liveShopEnFaute.current && !(screen === 'accueil' || surVitrine || surPersonnaliser)) return;
    let live = true;
    void service.list().then((res) => {
      if (!live) return;
      if (!res.ok) {
        liveShopEnFaute.current = true;
        return;
      }
      liveShopEnFaute.current = false;
      const mine = res.value.find((r) => r.id === identity.storefrontId);
      setLiveShop(mine !== undefined ? { slug: mine.slug, enLigne: mine.discoverable === true } : null);
    });
    return () => {
      live = false;
    };
  }, [service, identity, liveShop, screen, surVitrine, surPersonnaliser]);

  /**
   * PERSONNALISER-REAL-1 — HER STOREFRONT AS THE SERVICE HOLDS IT.
   *
   * Personnalisation used to open on `DEFAULT_STOREFRONT` — a hardcoded demo shop
   * (« Chez Aïcha Mode », slug `aicha-4821`) — so the values she read on arrival
   * were never hers, and every edit lived in React state until she left the screen.
   * This is the read half: `undefined` = not asked yet, `null` = asked and no shop
   * exists (she has not gone live), a value = the real one. Nothing is fabricated
   * on a failed read — a fault leaves it `undefined` rather than inventing a shop.
   */
  const [liveStorefront, setLiveStorefront] = useState<Storefront | null | undefined>(undefined);
  // R4-SUITE — the last read of her shop failed (offline, refused,
  // down): said on Boutique with « Réessayer », never shown as an empty shop.
  const [boutiqueNonLue, setBoutiqueNonLue] = useState(false);
  const [relectureBoutique, setRelectureBoutique] = useState(0);
  /**
   * EN-LIGNE-1 (verifier m2) — is her shop online, from the FRESHEST read this
   * app holds: her shop as last read (re-read on entering Ma Vitrine and
   * Personnaliser, and adopted from every publish), else the list's row. One
   * value for every screen, so the accueil and Personnaliser never disagree.
   */
  const enLigne: boolean | undefined =
    liveShop === null || liveShop === undefined
      ? undefined
      : liveStorefront !== null && liveStorefront !== undefined
        ? liveStorefront.discoverable === true
        : liveShop.enLigne;
  /**
   * REVENDEUSE-VRAIE-1 (verifier BLOCKER) — Personnaliser opens on her shop AS
   * IT WILL BE once her kept change lands, not as stored: opened on the stored
   * values, her next edit (every save carries all six fields) sent the stored
   * phrase back over the kept one. The waiting notice on K1 says it is not
   * stored yet; a cancelled change takes its overlay with it.
   */
  const storefrontVu = useMemo((): Storefront | undefined => {
    if (liveStorefront === null || liveStorefront === undefined) return undefined;
    const p = patchEnAttente;
    if (p === undefined) return liveStorefront;
    return {
      ...liveStorefront,
      ...(p.name !== undefined ? { name: p.name } : {}),
      ...(p.tagline !== undefined ? { tagline: p.tagline } : {}),
      ...(p.bio !== undefined ? { bio: p.bio } : {}),
      ...(p.zone !== undefined ? { zone: p.zone } : {}),
      ...(p.theme !== undefined ? { theme: p.theme as Storefront['theme'] } : {}),
      ...(p.featuredItems !== undefined ? { featuredItems: p.featuredItems } : {}),
      ...(p.headerStyle !== undefined ? { headerStyle: p.headerStyle } : {}),
      ...(p.coverFocus !== undefined ? { cover: withFocus(liveStorefront.cover, p.coverFocus) } : {}),
      ...(p.avatarFocus !== undefined ? { avatar: withFocus(liveStorefront.avatar, p.avatarFocus) } : {}),
    };
  }, [liveStorefront, patchEnAttente]);
  /**
   * ONE ADOPTER, AND IT ONLY EVER MOVES FORWARD (verifier MAJOR — a stale
   * response could bring the removed card back). Two writers set this value:
   * the entry effect and the removal. Enter Ma Vitrine, tap « Retirer » before
   * the entry read lands, and the OLDER answer could resolve last and restore
   * the pre-removal shop — the same symptom as the bug being fixed. `updatedAt`
   * is the server's own clock and moves on every real change, so refusing an
   * answer older than the one held makes the order deterministic.
   */
  const adopterStorefront = useCallback((next: Storefront): void => {
    setLiveStorefront((held) =>
      held !== null && held !== undefined && held.updatedAt > next.updatedAt ? held : next,
    );
  }, []);
  useEffect(() => {
    if (service === null || identity === null || identity === undefined) return;
    // ON ENTERING, NOT ON LEAVING — the same reason as the supply feed above.
    // `liveStorefront === undefined` is « never asked », so the first read
    // always runs; a re-read costs a screen she deliberately opened.
    if (liveStorefront !== undefined && !surPersonnaliser && !surVitrine) return;
    let live = true;
    void service.getById(identity.storefrontId).then((res) => {
      if (!live) return;
      setBoutiqueNonLue(!res.ok);
      if (!res.ok) {
        // SESSION-LECTURES-1 — the same question as the products read above.
        if (estSessionRefusee(res.reason)) void verifierSessionRef.current();
        return; // a fault leaves it UNASKED, never a fabricated shop
      }
      // `null` (no shop yet) still lands directly — there is no clock to compare.
      if (res.value === undefined) {
        setLiveStorefront(null);
        return;
      }
      adopterStorefront(res.value);
      // PRIX-SIGNE-1 — the signed price of every product she lists, from the
      // route the buyer join reads (behind her session). A pid the Worker has
      // no listing for stays unread (the default arithmetic stands, as
      // before); a failed read changes nothing — never a number this app
      // cannot vouch for. REVENDEUSE-VRAIE-1 (AUDIT-3 A-01): EVERY product,
      // not her first twenty — past twenty her card quoted a price no link
      // charges. Six at a time, so a large shop never floods a 2G link.
      // Each round lands as it answers (verifier MAJOR): waiting for the whole
      // shop left every card on the arithmetic price for the slowest round.
      void (async () => {
        const pids = res.value!.curatedItems;
        for (let i = 0; i < pids.length && live; i += 6) {
          const lus = await Promise.all(pids.slice(i, i + 6).map(async (pid) => [pid, await service.readListing(identity.storefrontId, pid)] as const));
          if (!live) return;
          const signes: Record<string, PrixSigne> = {};
          for (const [pid, lu] of lus) if (lu.ok && lu.value !== undefined) signes[pid] = prixSigneDe(lu.value);
          if (Object.keys(signes).length > 0) setPrixSignes((prev) => ({ ...prev, ...signes }));
        }
      })();
    });
    return () => {
      live = false;
    };
    // RE-READ ON ENTERING PERSONNALISER (verifier finding): a read that failed at
    // launch used to leave this `undefined` forever, and with the save gated on it
    // her edits would never persist for the rest of the session with no way back.
    // Opening the screen is the natural, deliberate retry.
    // VITRINE-RETRAIT — « vitrine » joins « personnaliser » as a re-read trigger:
    // the Ma Vitrine grid now RENDERS this value, so opening the screen must be
    // able to correct a read that failed at launch. Without it a launch-time
    // fault would show her an empty shop with no way back for the session.
  }, [service, identity, surPersonnaliser, surVitrine, relectureBoutique]);

  /**
   * PERSONNALISER-REAL-1 — THE SAVE. Optimistic on her screen, then persisted;
   * a refusal is SAID rather than swallowed, because a change she watched happen
   * and that did not survive is the fabricated-success shape this project refuses
   * everywhere else. The service's NAMED reasons map to the strings that already
   * exist for the same rules on the client side; anything else gets the honest
   * « pas enregistré » rather than a fake success.
   *
   * NOT LIVE YET ⇒ NO SAVE, and the screen says so: her shop does not exist on
   * the service until « mettre ma boutique en ligne », and the create carries her
   * name up at that moment. Silently dropping the write would be the same lie.
   */
  /**
   * PERSONNALISER-MEDIA-1 — SEND THE BYTES, LET THE SERVICE OWN THE ADDRESS.
   *
   * The app hands over the file it genuinely has and nothing else: the service
   * validates the real type from the magic bytes, stores it, and writes the URL
   * onto her storefront itself. So the app cannot point her cover at an address
   * it invented — the same law the price obeys, applied to media.
   *
   * The read-back is the proof: her photograph appears because the SERVICE says
   * it is there, never because the upload call returned.
   */
  const uploadCover = useCallback(
    async (bytes: Uint8Array, contentType: string, petite?: Uint8Array): Promise<{ ok: boolean; reason?: string }> => {
      if (service === null || identity === null || identity === undefined) return { ok: false, reason: 'unconfigured' };
      if (liveStorefront === null || liveStorefront === undefined) return { ok: false, reason: 'not_live' };
      const res = await service.uploadCover(identity.storefrontId, bytes, contentType);
      if (!res.ok) return { ok: false, reason: res.reason };
      const fresh = await service.getById(identity.storefrontId);
      if (fresh.ok && fresh.value !== undefined) adopterStorefront(fresh.value);
      // ═══ MEDIA-2 — SUCCESS IS WHAT THE READ-BACK SHOWS, NOT WHAT 201 SAID ═══
      //
      // A 201 with no confirming read left the slot spinning « ENVOI… » forever
      // under a success toast. « Queued = pending, never done »: if the re-read
      // did not come back carrying a cover url, we have not SEEN her photograph
      // arrive, so we do not claim it did.
      // Compare against the URL THIS upload minted. `Boolean(cover.url)` would be
      // true of a cover she uploaded last week, so a failed replacement could have
      // reported success — the very shape B5 closed on the server side.
      const confirmed = fresh.ok && fresh.value !== undefined && fresh.value.cover.url === res.value.url;
      // PHOTOS-LEGERES-1 — her buyers' small copy rides AFTER her photo is
      // confirmed, and her answer never waits on it: without it, buyers are
      // served the photo itself.
      if (confirmed && petite !== undefined) void service.uploadPetite('cover', identity.storefrontId, res.value.url, petite);
      return confirmed ? { ok: true } : { ok: false, reason: 'not_confirmed' };
    },
    [service, identity, liveStorefront],
  );

  /**
   * VOIX-PRODUIT — her note's bytes to the service, and the SERVICE's url back.
   *
   * READ THE FILE HERE, not in the sheet: the take is a local `file://` uri from
   * expo-audio, and turning it into bytes is a platform act that belongs beside
   * the other upload call sites, not inside a pure-ish controller.
   *
   * CONFIRMED BY READ-BACK, exactly as MEDIA-2 made the cover do: a 201 is not
   * proof. We re-read the shop and check that the note under THIS pid carries
   * the url THIS upload minted — `Boolean(note)` would be true of a note she
   * recorded last week, so a failed replacement could have reported success.
   */
  const uploadVoiceNote = useCallback<VoiceUploader>(
    async (pid, fileUri, durationMs, envoiCommence) => {
      if (service === null || identity === null || identity === undefined) return { ok: false, reason: 'unconfigured' };
      /**
       * ═══ THE TAKE'S BYTES COME THROUGH expo-file-system, NOT fetch(file://) ═══
       *
       * RN Android has historically refused `file://` through fetch. The old
       * read (`await fetch(fileUri)`) then threw, landed as `file_unreadable`
       * → « Note pas envoyée » — with NO upload ever attempted, on the
       * founder's device, under a fully green board. `File.bytes()` is the
       * same read the photo path has shipped on since MEDIA-2 (photo-pick.ts).
       * fetch stays as the FALLBACK for a platform where the File read itself
       * throws — two roads to the same bytes, and only both failing is
       * `file_unreadable`.
       */
      let bytes: Uint8Array;
      try {
        bytes = await new File(fileUri).bytes();
      } catch {
        try {
          const res = await fetch(fileUri);
          bytes = new Uint8Array(await res.arrayBuffer());
        } catch {
          return { ok: false, reason: 'file_unreadable' };
        }
      }
      if (bytes.length === 0) return { ok: false, reason: 'file_empty' };
      envoiCommence();
      const up = await service.uploadVoiceNote(identity.storefrontId, pid, bytes, 'audio/mp4', durationMs);
      if (!up.ok) return { ok: false, reason: up.reason };
      const fresh = await service.getById(identity.storefrontId);
      // The clock-guarded adoption, same as the cover's read-back: a bare
      // setLiveStorefront here could let an older answer overwrite a newer shop.
      if (fresh.ok && fresh.value !== undefined) adopterStorefront(fresh.value);
      const confirmed =
        fresh.ok && fresh.value !== undefined && fresh.value.productNotes?.[pid]?.url === up.value.url;
      return confirmed ? { ok: true, url: up.value.url } : { ok: false, reason: 'not_confirmed' };
    },
    [service, identity],
  );
  // VOIX-PRODUIT (founder 2026-08-12) — the shop's OWN notes reach the
  // controller. Without this third argument it only knew the takes made in this
  // session, so a note the service had stored was invisible on the card and had
  // no url to play. `liveStorefront` is the service's truth, re-read on every
  // load; the merge inside refuses to overwrite a take she is holding.
  /**
   * VOIX-SUPPRIMER-1 (founder, 2026-08-12: « build the real delete ») — the act
   * behind « Supprimer ». It removes the note from HER SHOP, so the buyers on
   * the fiche stop hearing it, and it refreshes the held storefront off the
   * answer rather than making a second read: a POST that lands followed by a
   * GET that does not would leave the note on screen under a message saying it
   * is gone. Same law as `removeItem`, and for the same reason.
   */
  const removeVoiceNote = useCallback<VoiceRemover>(
    async (pid) => {
      if (service === null || identity === null || identity === undefined) {
        return { ok: false, reason: 'unconfigured' };
      }
      const r = await service.removeVoiceNote(identity.storefrontId, pid);
      if (!r.ok) return { ok: false, reason: r.reason };
      // SAUVEGARDE-GARDEE-1 — through the same guard as every other road: an
      // answer older than the shop held never puts the older copy back.
      if (r.value.storefront !== undefined) adopterStorefront(r.value.storefront);
      // `no_note` is a success with nothing to show — the note is not on her
      // shop, which is what she asked for. Only a refusal is a refusal.
      return { ok: true };
    },
    [service, identity, adopterStorefront],
  );
  const voice = useVoiceNotes(setToast, uploadVoiceNote, liveStorefront?.productNotes, removeVoiceNote);

  /** MEDIA-2 — her PORTRAIT, same law as the cover: bytes up, URL owned by the
   *  service, success only once the read-back shows it. */
  const uploadAvatar = useCallback(
    async (bytes: Uint8Array, contentType: string, petite?: Uint8Array): Promise<{ ok: boolean; reason?: string }> => {
      if (service === null || identity === null || identity === undefined) return { ok: false, reason: 'unconfigured' };
      if (liveStorefront === null || liveStorefront === undefined) return { ok: false, reason: 'not_live' };
      const res = await service.uploadAvatar(identity.storefrontId, bytes, contentType);
      if (!res.ok) return { ok: false, reason: res.reason };
      const fresh = await service.getById(identity.storefrontId);
      if (fresh.ok && fresh.value !== undefined) adopterStorefront(fresh.value);
      const confirmed = fresh.ok && fresh.value !== undefined && fresh.value.avatar.url === res.value.url;
      if (confirmed && petite !== undefined) void service.uploadPetite('avatar', identity.storefrontId, res.value.url, petite);
      return confirmed ? { ok: true } : { ok: false, reason: 'not_confirmed' };
    },
    [service, identity, liveStorefront, adopterStorefront],
  );

  /**
   * PERSONNALISER-HONESTY-1 — the save now ANSWERS. It returned `void`, so every
   * caller had to assume it worked: K4 drew its check mark on the tap, and a
   * refused header style looked chosen on a screen where nothing had been
   * stored. The boolean is the read the screens actually need — `true` only
   * when the service accepted AND the read-back landed.
   */
  const saveIdentity = useCallback(
    async (patch: StorefrontIdentityPatch): Promise<SaveIssue> => {
      if (service === null || identity === null || identity === undefined) return false;
      // ═══ NEVER SAVE FROM AN UNADOPTED DRAFT (verifier finding, blocking) ═══
      //
      // The gate used to be `liveShop` — a DIFFERENT read (the admin list) from
      // the one that fills these screens (`getById`). One can succeed while the
      // other fails or is merely slow, and in that window the stack still holds
      // `DEFAULT_STOREFRONT`: one tap on a theme would have PERSISTED the demo
      // seed — « Chez Aïcha Mode », empty tagline, empty sections — over her real
      // shop, buyer-visible, with no undo, driving a RETIRED NAME (law 10) into
      // live data. Strictly worse than the defect this slice fixes.
      //
      // So the gate is now the SAME read the screens edit: a save is possible
      // only once her real storefront has been loaded AND adopted. `undefined`
      // (not asked / read failed) and `null` (no shop yet) both refuse.
      if (liveStorefront === null || liveStorefront === undefined) return false;
      const res = await service.saveIdentity(identity.storefrontId, patch);
      if (res.ok) {
        // READ BACK, never assumed: the service owns `updatedAt` and the canon
        // shape, so the next screen reads what was actually stored.
        const fresh = await service.getById(identity.storefrontId);
        if (fresh.ok && fresh.value !== undefined) adopterStorefront(fresh.value);
        // What this save stored must never be brought back by an older kept
        // change (verifier BLOCKER): its fields leave the kept patch, and an
        // emptied patch leaves the file.
        const fichier = fileAttente.current;
        const garde = fichier?.enAttente().find((e) => e.name === 'storefront.identity');
        const patchGarde = (garde?.payload['patch'] ?? {}) as Record<string, unknown>;
        const reste = Object.fromEntries(Object.entries(patchGarde).filter(([champ]) => !(champ in patch)));
        // ECRANS-REVENDEUSE-1 — a kept change that shares no field with this
        // save is untouched by it: nothing to write, nothing more to say.
        if (fichier !== null && fichier !== undefined && garde !== undefined && Object.keys(reste).length !== Object.keys(patchGarde).length) {
          try {
            if (Object.keys(reste).length === 0) await fichier.abandonner(PID_BOUTIQUE);
            else await fichier.deposer('storefront.identity', PID_BOUTIQUE, { patch: reste });
          } catch {
            // ECRANS-REVENDEUSE-1 — her save LANDED, but her phone could not drop
            // the older kept change, which will still leave by itself: she is
            // told, with where to cancel it. The app has ONE toast slot and the
            // screens send their plain success toast right after this save
            // resolves, so this line goes on the next tick and lands after it —
            // the older change is never hidden behind « Enregistré ».
            setTimeout(() => setToast(t('attente.boutique_ancienne_attend')), 0);
          }
          rafraichirAttentes();
        }
        return true;
      }
      // REVENDEUSE-VRAIE-1 (AUDIT-3 A-06) — the network, not the service: the
      // change is KEPT on the phone (her last word per field, one entry) and
      // leaves by itself when the network returns. Said as waiting, never as
      // saved (Law 7: queued = pending, never done). Merged over the WAITING
      // change only — a refused one never rides again (verifier MAJOR). A
      // reorder is never kept: the service accepts an order only against the
      // shop as it is when it lands, and a kept add or removal changes that
      // (verifier MAJOR) — so it is said as not saved, to retry with network.
      const file = fileAttente.current;
      if (raisonReseau(res.reason) && file !== null && patch.curatedItems === undefined) {
        const deja = file.enAttente().find((e) => e.name === 'storefront.identity');
        const avant = (deja?.payload['patch'] ?? {}) as StorefrontIdentityPatch;
        try {
          await file.deposer('storefront.identity', PID_BOUTIQUE, { patch: { ...avant, ...patch } });
        } catch {
          // ECRANS-REVENDEUSE-1 — her phone could not keep it: nothing waits and
          // nothing will leave behind her back, so it is said as not saved.
          setToast(t('k.enreg.echec'));
          return false;
        }
        rafraichirAttentes();
        setToast(t('attente.boutique_garde'));
        return 'attente';
      }
      // PERSONNALISER-HONESTY-1 — the reason earns its own sentence, and only a
      // genuinely transient one earns « Réessayez dans un moment » (see
      // `saveRefusalToastKey`: an unknown reason is treated as permanent).
      setToast(t(saveRefusalToastKey(res.reason)));
      return false;
    },
    [service, identity, liveStorefront, rafraichirAttentes, adopterStorefront],
  );
  useEffect(() => {
    let live = true;
    void (async () => {
      // IDENTITE-COMPTE-1 (AUDIT-SHOP-2 F-47) — HER ACCOUNT IS HER IDENTITY.
      // The admission's identity-file write is best-effort (a full disk, a
      // killed app), and a launch that read the FILE alone then acted as the
      // device-random reseller: her shop split from her account, every read a
      // mute 404, a create the service would refuse as not hers. The compte on
      // disk is the truth the service keys by; the file is only the
      // pre-account road, and it is brought back in line here, best-effort.
      const connu = await compteStore.read().catch(() => null);
      const digits = connu === null ? undefined : /^rs-(\d{4})$/.exec(connu.accountId)?.[1];
      if (digits !== undefined) {
        if (live) setIdentity(identityFromDigits(digits));
        await expoIdentityStore().write(JSON.stringify({ version: 1, digits })).catch(() => undefined);
        return;
      }
      const outcome = await loadOrMintIdentity(expoIdentityStore(), expoRandomBytes);
      if (live) setIdentity(outcome.ok ? outcome.identity : null);
    })();
    return () => {
      live = false;
    };
  }, []);
  const publishOnline = useCallback(
    async (sf: { name: string; zone: string; category: string; tagline?: string; bio?: string; theme?: string; headerStyle?: string }) => {
      // RESELLER-SEAM-HONESTY-1 — the seam resolves to `null` when the
      // EXPO_PUBLIC_STOREFRONT_* pair is not inlined. It used to resolve to a demo
      // adapter whose create/publish CANNOT FAIL, so this function always reached
      // « En ligne : {slug} » — a success toast for a storefront that exists nowhere,
      // with nothing written. The honest state is stated FIRST and returns; nothing
      // below runs, so « Envoi en cours… » never appears for a send that cannot happen.
      if (service === null) return setToast(t('k.publier.non_relie'));
      // RESELLER-IDENTITY-1 — never write under a fabricated identity. `undefined` is
      // still loading (a disk read, so effectively instant); `null` means the CSPRNG
      // mint or the persist failed. Publishing under an unpersisted id would create a
      // shop she could never return to — the very defect this slice closes.
      if (identity === undefined) return setToast(t('k.publier.identite_attente'));
      if (identity === null) return setToast(t('k.publier.identite_absente'));
      // SEED-NEUTRE — the first-run seed is empty now, so an unfilled form is a
      // reachable state. The canon schema refuses blank name/zone server-side;
      // this sentence says the same true thing in her language, before a send.
      if (sf.name.trim() === '' || sf.zone.trim() === '') {
        return setToast(t('k.publier.identite_dabord'));
      }
      setToast(t('k.publier.envoi'));
      const shortCode = deriveShortCode(sf.name, identity.digits);
      const created = await service.create({
        commandId: identity.commandId,
        id: identity.storefrontId,
        resellerId: identity.resellerId,
        shortCode,
        name: sf.name,
        zone: sf.zone,
        category: sf.category,
        correlationId: identity.correlationId,
      });
      if (!created.ok) return direRefusPublication(created.reason);
      const pub = await service.publish(identity.storefrontId, identity.correlationId);
      if (!pub.ok) return direRefusPublication(pub.reason);
      // MONEY-SHAPE-1 item 4 — THE TOAST THAT COULD NOT FAIL. This read
      // `created.value.slug ?? shortCode.toLowerCase()`, so when the service returned
      // NO slug the app COMPUTED one locally and printed it — « En ligne : {slug} »
      // naming a slug the service never stored, looking identical either way, on the
      // screen that tells her the shop is live. It cost the founder an hour.
      // No slug from the service is a state, not a gap to paper over: say so.
      if (created.value.slug === null || created.value.slug === '') {
        return setToast(t('k.publier.en_ligne_sans_slug'));
      }
      // REDESIGN-R4 R37 — WHAT SHE PREPARED GOES OUT WITH HER SHOP. Before it
      // existed, her phrase, presentation, colours and header were kept on the
      // screen as a draft that the screens promise goes online with her shop
      // (and the review page shows) — but the create carries only her name,
      // quartier and category, so the rest was dropped by the first read-back.
      // What differs from the shop the service created is sent ONCE, BEFORE
      // any read-back is adopted (review MAJOR): adopting first redrew her
      // screens on the bare shop while the save was out, and a quick edit there
      // could have sent the bare fields over hers. The review page holds her
      // (« Envoi en cours… ») until her address lands, below, after it.
      const cree = pub.value.storefront ?? created.value.storefront;
      const brouillon: StorefrontIdentityPatch = {
        ...(sf.tagline !== undefined && sf.tagline !== (cree?.tagline ?? '') ? { tagline: sf.tagline } : {}),
        ...(sf.bio !== undefined && sf.bio !== (cree?.bio ?? '') ? { bio: sf.bio } : {}),
        ...(sf.theme !== undefined && cree !== undefined && sf.theme !== cree.theme ? { theme: sf.theme } : {}),
        ...(sf.headerStyle !== undefined && cree !== undefined && sf.headerStyle !== (cree.headerStyle ?? 'classique') ? { headerStyle: sf.headerStyle } : {}),
      };
      let issueBrouillon: 'rien' | 'oui' | 'garde' | 'non' = 'rien';
      let relu: Storefront | undefined;
      if (Object.keys(brouillon).length > 0) {
        const garde = await service.saveIdentity(identity.storefrontId, brouillon);
        if (garde.ok) {
          issueBrouillon = 'oui';
          const fresh = await service.getById(identity.storefrontId);
          // The service said « saved »: if its read-back is lost, her screen
          // keeps what she prepared rather than the bare shop (the next read
          // replaces it), so her next edit can never send the bare fields.
          relu = fresh.ok && fresh.value !== undefined ? fresh.value : cree !== undefined ? ({ ...cree, ...brouillon } as Storefront) : undefined;
        } else if (raisonReseau(garde.reason) && fileAttente.current !== null) {
          // No network (Law 7): her draft is KEPT on the phone like any change
          // to her shop, and leaves by itself; said as waiting, never as saved.
          try {
            await fileAttente.current.deposer('storefront.identity', PID_BOUTIQUE, { patch: brouillon });
            rafraichirAttentes();
            issueBrouillon = 'garde';
          } catch {
            issueBrouillon = 'non';
          }
        } else {
          if (estSessionRefusee(garde.reason)) void verifierSession();
          issueBrouillon = 'non';
        }
      }
      // ACCUEIL-PRO (verifier) — adopt the created storefront off the create
      // response itself. With only `liveShop` set, the accueil's honest-absent
      // sentence could outlive the publish (the vitrine re-read is dropped when
      // she leaves the screen early) and tell her to create the shop the toast
      // just confirmed. The response IS a read-back; the adopter's updatedAt
      // guard keeps ordering deterministic.
      if (created.value.storefront !== undefined) adopterStorefront(created.value.storefront);
      // EN-LIGNE-1 (verifier m1) — the publish answered the shop online: that is the newer read-back.
      if (pub.value.storefront !== undefined) adopterStorefront(pub.value.storefront);
      if (relu !== undefined) adopterStorefront(relu);
      setLiveShop({ slug: created.value.slug, enLigne: true }); // the create response IS a read-back; publish answered yes above
      setToast(
        issueBrouillon === 'non'
          ? tf('k.publier.en_ligne_sans_brouillon', { slug: created.value.slug })
          : issueBrouillon === 'garde'
            ? tf('k.publier.en_ligne_brouillon_garde', { slug: created.value.slug })
            : tf('k.publier.en_ligne', { slug: created.value.slug }),
      );
    },
    [service, identity, adopterStorefront, rafraichirAttentes],
  );
  const listOnline = useCallback(async () => {
    // Same honesty on the read side: an unconfigured build cannot list what is online,
    // and « Aucune boutique en ligne » would be a lie shaped like a fact.
    if (service === null) return setToast(t('k.publier.non_relie'));
    const res = await service.list();
    if (!res.ok) return direRefusPublication(res.reason);
    if (res.value.length === 0) return setToast(t('k.publier.aucune'));
    setToast(tf('k.publier.compte', { n: String(res.value.length), noms: res.value.map((r) => r.name).join(', ') }));
  }, [service]);

  // WO-VITRINE-FLOW — the vitrine + share derived state, all from the seam's fold,
  // the frozen seed inputs (B, C), and the reseller's own markup. `vitrineOpps` are
  // the products she added (the seam's live listings); `shareOffer` is the
  // to-share product. `viewOfOffer` is the reseller-margin view at her markup
  // (markups[pid]) or the capped default — the ONE money computation the reseller
  // surfaces share (opp row · fiche · vitrine tile · partager), all reconciling.
  // PUBLISH-PRICE-1 — ONE KEYSPACE, `productVersionId`, EVERYWHERE.
  //
  // THE DEFECT THIS CLOSES (founder finding): `markups` was written by the Ma Vitrine
  // slider keyed on DEMO SEED IDS (`o.id`) and read by the fiche keyed on
  // `productVersionId`. The two keyspaces never intersected, so on a LIVE offer the
  // only reachable markup was `defaultMarkup(cap)` — and enabling publish then would
  // have signed `B + 1500`, a price she never chose, attributed to her.
  //
  // The grid therefore reads the LIVE offer feed filtered by membership, not the demo
  // world: the product she publishes, the card she adjusts and the price that gets
  // signed are now the same object under the same key.
  /**
   * ═══ VITRINE-RETRAIT (founder, 2026-08-11) — MA VITRINE READS THE SERVICE ═══
   *
   * « when they delete products from their ma vitrine these products still show
   * on their boutique. »
   *
   * THE GRID USED TO READ `vitrineCol.listings()` — a SESSION-LOCAL event log
   * initialized empty on every launch and never hydrated (`useState([])`, and
   * `VITRINE-REAL-BACKING` names the slice that was meant to replace it). So Ma
   * Vitrine and her boutique were two different answers to « what is in my
   * shop »: the grid forgot everything when she reopened the app, while the
   * boutique kept rendering `curatedItems` forever. The Personnaliser catalogue
   * was moved onto `curatedItems` for exactly this reason and this grid was left
   * behind; it joins it now, so ONE membership answers both.
   *
   * THE FALLBACK IS `undefined` ONLY (verifier BLOCKER). The first cut also fell
   * back on `null`, and in this file `null` means « asked, and she has no shop
   * yet » — every other consumer REFUSES on it (`:491`, `:551`, `:584`). Falling
   * back there rendered cards for a woman with no boutique at all: they came
   * from the session log, the service had never heard of them, and « Retirer »
   * could only ever answer 404 — a dead control telling her to retry something
   * that can never work. `undefined` (« not asked yet ») keeps the interim
   * answer; `null` shows the designed empty state, which is the truth.
   */
  const vitrineLive: readonly string[] =
    liveStorefront === undefined ? vitrineCol.listings() : (liveStorefront?.curatedItems ?? []);
  // FILE-ATTENTE-1 — a product whose ADD waits on the phone is on Ma Vitrine
  // too, as a WAITING card (the chip says so); the shop's own membership is
  // untouched until the service answers.
  /**
   * REDESIGN-R4 phase 3 (R21, R22, R25) — EVERY product her shop holds is a
   * row, and so is every add still waiting on the phone. The rows used to be
   * « the supply's offers that are on her shop », so a product the supplier
   * withdrew left her list without a word while her shop still held it, and
   * with it the only way to take it off. Now such a product stays, says it is
   * not offered right now, and keeps « Retirer ». A product the supply could
   * not be asked about is counted and said, never guessed (« inconnu »).
   *
   * The names of products she saw this session are kept for the rows, so a
   * product taken off the supply while the app is open keeps its name; one taken off
   * before the app opened has no name this phone could know.
   */
  const nomsConnus = useRef<Record<string, { readonly nom: string; readonly photo?: string }>>({});
  const listeLue = feed?.status === 'ok';
  const pidsVitrine = [...vitrineLive, ...[...ajoutsEnAttente].filter((pid) => !vitrineLive.includes(pid))];
  const produitsVitrine = pidsVitrine.map((pid) => {
    const offre = offers.find((o) => o.productVersionId === pid);
    if (offre !== undefined) {
      nomsConnus.current[pid] = { nom: offre.productName, ...(offre.assetRefs[0] !== undefined ? { photo: offre.assetRefs[0] } : {}) };
    }
    return { pid, offre, etat: etatProduit({ offre, attente: attenteDe(pid), listeLue }) };
  });
  const comptesVitrine = compterFiltres(produitsVitrine.map((p) => p.etat));
  const nonLusVitrine = produitsVitrine.filter((p) => p.etat.dispo === 'inconnu').length;
  const lignesVitrine = produitsVitrine.filter((p) => dansFiltre(p.etat, filtreVitrine));
  const nomProduit = (pid: string): string => {
    const connu = offers.find((o) => o.productVersionId === pid)?.productName ?? nomsConnus.current[pid]?.nom;
    if (connu !== undefined) return connu;
    const garde = attentes.find((e) => e.pid === pid)?.payload['nom'];
    return typeof garde === 'string' ? garde : t('vitrine.produit_sans_nom');
  };
  // REDESIGN-R4 R49/R50 — the product a sale was for, when this phone knows
  // it (today's supply, or a name it kept); otherwise none, never a guess.
  const produitVendu = (pid: string): { readonly nom: string | null; readonly photo: string | undefined } => {
    const o = offers.find((x) => x.productVersionId === pid);
    return { nom: o?.productName ?? nomsConnus.current[pid]?.nom ?? null, photo: o?.assetRefs[0] ?? nomsConnus.current[pid]?.photo };
  };
  const ouvrirVente = useCallback((orderId: string) => { setVenteOuverte(orderId); go('vente'); }, [go]);
  const ouvrirRetenue = useCallback((orderId: string) => { setVenteOuverte(orderId); go('gain-retenu'); }, [go]);
  const monProduit = produitsVitrine.find((p) => p.pid === monProduitId);
  // A product that left her shop (a removal the service confirmed, or a kept
  // add she cancelled) closes its page: she is back on her list, where the
  // toast says what happened.
  const monProduitParti = screen === 'mon-produit' && monProduitId !== null && !pidsVitrine.includes(monProduitId);
  /**
   * ═══ DÉJÀ-DANS-MA-VITRINE (founder, 2026-08-12) — ONE MEMBERSHIP, BOTH SCREENS ═══
   *
   * « when i add a product on ma vitrine, it still shows on opportunites the
   * option the add the same product on ma vitrine instead of displaying this
   * product is already added. »
   *
   * He is right, and the second half of the sentence is the part that matters.
   * The membership was already computed — `vitrineLive`, one line up, the same
   * `curatedItems` Ma Vitrine reads — and Opportunités simply never asked it.
   * The CTA's only gate was « is the service reachable », so a product she had
   * just added kept offering to be added.
   *
   * AND THE SECOND TAP WAS NOT HARMLESS. Verified against the real Worker
   * (miniflare, `decidePublish`): the command id is DERIVED from the listing id,
   * so a re-publish answers `200 {"status":"idempotent"}` and returns the
   * ORIGINAL listing — `markup: 0, version: 1` — while the app read that 200 as
   * success and toasted « C'est ajouté à votre vitrine. » So if she moved the
   * marge and tapped again, the screen told her a marge that HER CLIENTE WILL
   * NEVER BE CHARGED. A button whose only outcome is a silent no-op with a
   * success message over it is the fabricated-success shape this project
   * refuses everywhere else.
   *
   * NAMED, NOT FIXED HERE — AND THE CONSTRAINT IS THIS APP'S, NOT THE SERVICE'S
   * (verifier: my first version of this comment blamed the wrong repo, which
   * would have sent the next engineer looking in storefront-service).
   * `listing-core.ts` says the opposite in its own header, under a founder
   * ruling: « idempotent on the publish command_id; A NEW COMMAND_ID
   * (RE)PUBLISHES … REPUBLISH IS A NEW VERSION, NEVER A MUTATION », and the
   * Worker re-signs against live supply on every accepted POST. Re-pricing is
   * blocked HERE, by one line — `commandId: publish-${listingId}` in
   * `src/vitrine/service.ts` — which pins every re-tap to the first command.
   * Reading her signed marge back is available too: `GET
   * /listings/by-pid/{sfId}/{pid}` exists, behind the key this app already
   * holds.
   *
   * So a published marge is frozen at its first value, which makes Ma Vitrine's
   * marge slider a control that moves numbers on screen and signs nothing. What
   * is open is not « can the service do it » but « should the app offer a
   * re-price act, and what happens to a cliente holding the old price » — the
   * founder's call, not something to invent inside a screen fix. Journalled and
   * reported; this fix removes the trap, it does not open the door.
   */
  // FILE-ATTENTE-1 — an add that WAITS closes the CTA too: a second tap
  // would only replace the same intent, and the fiche says what is true
  // (« attend le réseau », not « déjà dans votre vitrine »).
  const dejaDansVitrine = (pid: string): boolean => vitrineLive.includes(pid) || ajoutsEnAttente.has(pid);
  // RESELLER-UX-1 item 5 — THE SHARE LOOKUP JOINS THE LIVE KEYSPACE. `shareId` is a
  // productVersionId since PUBLISH-PRICE-1, but this screen still looked it up in
  // the DEMO world by seed id — so tapping « Partager » on her real product found
  // nothing, fell back to the composed demo card, and the founder shared A PRODUCT
  // THAT WAS NOT THE ONE HE TAPPED. Same family as the markup keyspace defect:
  // one id, two worlds, and the join silently picking the wrong one.
  const shareOffer = offers.find((o) => o.productVersionId === shareId);
  /**
   * BROWSE-SUPPLY-1 — THE ONE money computation, now reachable from a LIVE offer as
   * well as a seed. Nothing new is calculated here: it is the same `marginBreakdown`
   * from src/vitrine/margin.ts (gross = C + M · fee = round(gross × 0.20) · net =
   * gross − fee), fed the projection's `basePrice` (B) and `resellerCommission` (C)
   * instead of the seed's. The figure stays an ESTIMATE — « Gagnez environ … » — at
   * the DEFAULT markup min(1500, cap); she sets her exact markup on Ma Vitrine, and
   * it is never presented as a commitment.
   */
  function marginOf(id: string, basePrice: number, commission: number) {
    const cap = markupCap(basePrice);
    // PRIX-SIGNE-1 — a product with a SIGNED price shows that price: the
    // cliente row is the Worker's figure. REVENDEUSE-VRAIE-1 (AUDIT-3 A-01) —
    // always, never the control's arithmetic. CHANGER-MARGE-1 — and the marge
    // and net are the ones the service SIGNED (its marge, the commission
    // frozen with it), not « signed price − today's base »: once the
    // supplier's base moved, that subtraction named a marge she never signed.
    // A listing too old to carry its commission falls back to today's.
    const signe = prixSignes[id];
    if (signe !== undefined) {
      return { ...marginBreakdown(basePrice, signe.commission ?? commission, signe.marge), client: signe.prix };
    }
    return marginBreakdown(basePrice, commission, margesEnAttente[id] ?? markups[id] ?? defaultMarkup(cap));
  }
  const viewOfOffer = (o: Offer) => marginOf(o.productVersionId, o.basePrice, o.resellerCommission);
  /**
   * PUBLISH-PRICE-1 — « Ajouter à ma vitrine », for real.
   *
   * THE APP SENDS THE MARKUP AND NOTHING ELSE ABOUT MONEY. It does not send, and
   * cannot send, `customerPriceFcfa`: the request shape has no such field. The
   * service reads the live base through its own binding and signs `B + M` itself.
   *
   * SUCCESS IS ONLY CLAIMED ON A CONFIRMED WRITE. Membership is recorded AFTER the
   * service says `published` — recording it first would put the product on Ma Vitrine
   * whether or not anything was written, which is the fabricated-success shape this
   * project refuses everywhere else.
   */
  const publishListing = useCallback(
    async (o: Offer) => {
      if (service === null) return setToast(t('k.publier.non_relie'));
      if (identity === undefined) return setToast(t('k.publier.identite_attente'));
      if (identity === null) return setToast(t('k.publier.identite_absente'));
      // THE MARKUP SENT IS THE MARKUP DISPLAYED — the same `markups[pid] ??
      // defaultMarkup(cap)` the fiche renders, so what she reads is what signs.
      // With DEFAULT_MARKUP = 0 (founder override 2026-07-26) an untouched fiche
      // publishes at marge 0: base-price cliente price, commission-only net.
      const markup = viewOfOffer(o).markup;
      setPublishing(true);
      setToast(t('k.publier.envoi'));
      // PORTS-DELAI-1 — the CTA's flag is released in `finally`: a call that
      // throws or times out must never leave « Envoi en cours… » on the primary
      // action for the rest of the session (measured on the mounted App).
      let res: Awaited<ReturnType<typeof service.publishListing>>;
      try {
        /**
         * REDESIGN-R4 R14/R19 — THE TERMS SHE READ ARE READ AGAIN BEFORE THE ONE
         * ADD. The add carries her marge only and the service signs the cliente
         * price on the LIVE base, so a base that moved since she opened this
         * page would be signed unseen. A move in her money (base, commission)
         * or in stock stops the add here: the page now shows the new terms with
         * what changed, her marge kept, and her next tap is her consent to them.
         * A product gone from the list leaves the page for its own sentence.
         * When the read itself fails the add goes on as before (and a network
         * failure is kept on her phone): this narrows the window, it cannot
         * close it — only the service comparing versions could, which is a
         * change of shape and not this slice's. An add kept for the network
         * is replayed later on her amount alone, unchecked, as before. The
         * re-read is one supply read per add, inside the read ceiling.
         */
        if (offerSource !== null) {
          const frais = await offerSource.list();
          if (frais.status === 'ok') {
            setFeed(frais);
            setOffresPerimees(false);
            const change = changementOffre(o, frais.offers.find((x) => x.productVersionId === o.productVersionId));
            if (change !== null) {
              setToast(null);
              if (change.retire !== true) setFicheChangee({ pid: o.productVersionId, c: change });
              return;
            }
          }
        }
        setFicheChangee(null);
        res = await service.publishListing({
          storefrontId: identity.storefrontId,
          resellerId: identity.resellerId,
          productVersionId: o.productVersionId,
          markup,
          correlationId: identity.correlationId,
        });
      } finally {
        setPublishing(false);
      }
      if (!res.ok) {
        /**
         * FILE-ATTENTE-1 (F-17b) — THE NETWORK REFUSED, NOT THE SERVICE: the
         * intent is KEPT on the phone, she is told exactly that, and the
         * product page says « Ajout en attente » (R18; the waiting card is on
         * Ma Vitrine, one tap away). It goes out by
         * itself when the network returns (`rejouer`). ONLY the network road
         * queues — a named refusal below is a decision, and a decision is
         * told, never retried behind her back. The markup kept is the one
         * her fiche shows, and it follows the control if she moves it.
         */
        const file = fileAttente.current;
        if (raisonReseau(res.reason) && file !== null) {
          // The intent keeps HER facts only — the marge she chose, and the
          // name for the banner (a refusal after a reboot with no feed must
          // still say which product; never sent). The replay addresses her
          // shop from the device's identity at replay time.
          try {
            await file.deposer('listing.publish', o.productVersionId, { markup, nom: o.productName });
          } catch {
            // ECRANS-REVENDEUSE-1 — her phone could not keep it: it is NOT
            // waiting and will never leave by itself. Said as the network's
            // failure, and she stays on the fiche with her button to retry.
            return setToast(t('k.publier.reseau'));
          }
          rafraichirAttentes();
          // REDESIGN-R4 R18 (founder card 2026-12-14) — she stays on this
          // product, whose page now reads « Ajout en attente »: kept on her
          // phone, not yet in her shop, leaving by itself.
          setToast(null);
          return;
        }
        // The service's NAMED refusal decides what she is told. « Supply unavailable »
        // is a retry, not a defect, and saying so is the difference between a calm
        // money moment and an anxious one.
        //
        // PAS-DE-BOUTIQUE (founder screenshot, 2026-08-13): `storefront_absent`
        // reached his phone RAW, inside « L'envoi n'a pas marché —
        // storefront_absent — réessayez ». Three failures in one sentence: a
        // wire token where a reseller reads (Law 6), « réessayez » for a state
        // the service refuses BY DESIGN until her boutique exists (« no
        // boutique, no publication », 2026-08-11), and not a word about the
        // step that is actually hers to take. The refusal is permanent-until-
        // she-acts, so the sentence names the act — and the empty vitrine now
        // carries the « Personnaliser ma boutique » door it points at.
        //
        // NOT A TOAST (verifier MAJOR): it sets the persistent state above, so
        // the sentence renders under the CTA she just pressed and STAYS — a
        // 2.6 s toast was the sole carrier of the recovery path and died
        // mid-read. One state, one sentence, one voice: no toast beside it.
        if (res.reason === 'storefront_absent') {
          setToast(null);
          return setSansBoutique(true);
        }
        // MARGE-PLAFOND-25 (verifier minor): reachable only when the live base
        // dropped between her supply read and this tap — the stale session cap
        // let her type a figure the fresh base refuses. Her own sentence, never
        // the raw wire token.
        if (res.reason === 'markup_over_cap') return setToast(t('k.publier.plafond'));
        // RAISON-NOMMEE-1 — every other refusal earns its named sentence and
        // never its wire token; a dead session asks the session road.
        return direRefusPublication(res.reason);
      }
      // CONFIRMED. Membership is recorded now, keyed by productVersionId — the one
      // keyspace the fiche, the grid and the signed price all share.
      vitrineCol.addToVitrine(o.productVersionId);
      // FILE-ATTENTE-1 (verifier minor) — a landed tap closes a stale FAILED
      // intent for the same product, or the banner would name a failure
      // beside a live card.
      // ECRANS-REVENDEUSE-1 — if the phone cannot close it, a FAILED line left
      // behind is only shown; a REMOVAL of this product still waiting would
      // leave by itself and take it out again, so she is told, and the card
      // shows it with « Annuler le retrait ».
      const fichier = fileAttente.current;
      if (fichier !== null && fichier !== undefined) {
        void fichier.abandonner(o.productVersionId).then(rafraichirAttentes, () => {
          rafraichirAttentes();
          if (fichier.enAttente().some((e) => e.name === 'listing.remove' && e.pid === o.productVersionId)) {
            setToast(tf('attente.retrait_encore', { nom: o.productName }));
          }
        });
      }
      // A publish that landed proves the boutique exists — the persistent
      // « créez d'abord » note comes down with the fact that made it true.
      setSansBoutique(false);
      /**
       * `idempotent` IS NOT `published`, AND SHE IS TOLD SO (verifier MAJOR).
       *
       * The status was read as « ok » and reported as « C'est ajouté à votre
       * vitrine » whatever it said. That is right for `published` and a lie for
       * `idempotent`: the service recognised the command, wrote NOTHING, and
       * kept the marge it signed the first time. Her product IS in her shop
       * (so the membership above still stands, and this is not an error) — but
       * if she had moved her marge expecting this tap to apply it, the toast
       * was telling her a price her cliente will never be charged.
       *
       * This closes the hole in EVERY state, including the ones the screen
       * cannot see: the « déjà » guard is a screen-level check over a shop read
       * that can fail, and when it does the button comes back. Here the answer
       * comes from the service itself, so it cannot be out of date.
       *
       * RE-AJOUT (founder bug, 2026-08-13): « When I add a product to ma
       * vitrine, remove it and trying t re-add it, it says the product exist
       * already » — over an EMPTY vitrine. The service now states membership
       * on the idempotent road too, and when the product was genuinely gone it
       * says so: `remise: true`, with the post-add shop riding on the write
       * (the removeItem precedent). Adopting it through the clock-guarded
       * adopter puts the card back on Ma Vitrine BEFORE any re-read, and the
       * toast tells the truth: it is BACK, at the marge she signed before —
       * the replay re-signs nothing, so « déjà » would be the wrong sentence
       * and « ajouté » would promise a marge the replay never applied.
       * CHANGER-MARGE-1: once she has changed the price, the service holds the
       * change's command, not this one — a re-add is then a NEW signing at the
       * marge this add carries, answered `published` (« ajouté »), never `remise`.
       */
      if (res.value.status === 'idempotent' && res.value.remise === true) {
        if (res.value.storefront !== undefined) adopterStorefront(res.value.storefront);
      }
      const issue =
        res.value.status !== 'idempotent'
          ? { titre: 'fiche.ajoute_titre', phrase: 'fiche.publier.ajoute' }
          : res.value.remise === true
            ? { titre: 'fiche.retour_titre', phrase: 'fiche.publier.retour' }
            : { titre: 'fiche.deja_titre', phrase: 'fiche.publier.deja' };
      // REDESIGN-R4 R17 — founder card 2026-12-14 « Show "Produit ajouté" »
      // (replacing RESELLER-UX-1 item 4's landing on Ma Vitrine): she stays on
      // the product and the page SAYS the confirmed outcome, with the way to
      // her vitrine one tap away and sharing beside it. Only a write the
      // service confirmed reaches here; the sentences are the three it can mean.
      setToast(null);
      setIssueAjout({ pid: o.productVersionId, ...issue });
      // Her shop is read again so every screen counts the product as hers —
      // the re-read used to come from landing on Ma Vitrine. Until it answers
      // the page already shows the receipt: the confirmed write is the truth.
      void service.getById(identity.storefrontId).then((lu) => {
        if (lu.ok && lu.value !== undefined) adopterStorefront(lu.value);
      });
    },
    [service, identity, markups, vitrineCol, offerSource, adopterStorefront, rafraichirAttentes],
  );
  /**
   * VITRINE-RETRAIT — « Retirer de ma vitrine », the act that was missing.
   *
   * It goes to the SERVICE and re-reads her shop from it, because the whole
   * defect this fixes was a removal that lived only on her phone. Optimism is
   * deliberately absent here: the card disappears when the shop says it is gone,
   * not when the tap lands — a product she watched leave and that comes back on
   * the next read is the fabricated-success shape refused everywhere else.
   *
   * The local log is updated too, so a session with no readable shop (the interim
   * answer above) still behaves.
   */
  const [retiring, setRetiring] = useState<string | null>(null);
  const retirerDeVitrine = useCallback(
    async (pid: string): Promise<void> => {
      if (service === null || identity === null || identity === undefined) return;
      setRetiring(pid);
      // PORTS-DELAI-1 — the flag that disables every « Retirer » is released in
      // `finally`, whatever the wire did: the port now ends every call, and a
      // thrown or timed-out call must never leave the cards disabled for the
      // session.
      try {
        const res = await service.removeItem(identity.storefrontId, pid);
        if (!res.ok) {
          // FILE-ATTENTE-1 — the network's refusal keeps the removal on the
          // phone (the card stays, chip « Retrait en attente », until the
          // service says it is gone); the service's own refusal is told.
          const file = fileAttente.current;
          if (raisonReseau(res.reason) && file !== null) {
            const nom = offers.find((o) => o.productVersionId === pid)?.productName ?? nomsConnus.current[pid]?.nom ?? t('attente.produit');
            try {
              await file.deposer('listing.remove', pid, { nom });
            } catch {
              // ECRANS-REVENDEUSE-1 — not kept, so not waiting: said as not removed.
              return setToast(t('vitrine.retirer_echec'));
            }
            rafraichirAttentes();
            return setToast(tf('attente.retrait_garde', { nom }));
          }
          return setToast(t('vitrine.retirer_echec'));
        }
        vitrineCol.removeFromVitrine(pid);
        // A line the phone could not close stays shown as it holds it; nothing more to say here.
        void fileAttente.current?.abandonner(pid).then(rafraichirAttentes, rafraichirAttentes);
        // PRIX-SIGNE-1 — the listing is gone, and so is the price it signed: a
        // re-add must quote from the live base, never from a dead listing
        // (verifier finding).
        setPrixSignes((prev) => {
          const { [pid]: _retire, ...reste } = prev;
          return reste;
        });
        /**
         * THE SHOP COMES OFF THE WRITE, not a second read (verifier BLOCKER). The
         * first cut re-read with `getById` and swallowed its failure, so a POST
         * that landed followed by a GET that did not left the removed product on
         * screen under « Retiré de votre boutique. » — the founder's own symptom
         * with a success message painted over it. The decision body already
         * carries the post-removal shop; a fallback read runs only if an older
         * Worker sent none, and its failure is now SAID rather than swallowed.
         */
        if (res.value.storefront !== undefined) {
          adopterStorefront(res.value.storefront);
        } else {
          const fresh = await service.getById(identity.storefrontId);
          if (fresh.ok && fresh.value !== undefined) adopterStorefront(fresh.value);
          else return setToast(t('vitrine.retirer_incertain'));
        }
        setToast(t('vitrine.retirer_fait'));
      } finally {
        setRetiring(null);
      }
    },
    [service, identity, vitrineCol, offers, rafraichirAttentes],
  );
  const ficheOffer = offers.find((o) => o.productVersionId === ficheId);
  /**
   * PARTAGER-PRO (founder, 2026-08-15: « more professional, very simple and
   * well detailed … not display many partager buttons … remove all the mocks
   * and use the real data »).
   *
   * THE SCREEN IS REAL-ONLY. It renders from three live facts and nothing
   * else: HER product (`shareOffer`, from the live feed), HER shop's slug
   * (`liveShop`, the admin list) and HER storefront (`liveStorefront`, the
   * service's own record — the name on the card). No demo identity, no frozen
   * link, no fallback card: a missing fact renders the honest guard, never a
   * stranger's shop. The ONE exception is Cercle's campaign hand-off, which
   * stays on its own gated demo surface (SP9) and is journalled.
   *
   * ONE SHARE PATH: the OS share sheet. WhatsApp, Facebook, TikTok and copy
   * all live INSIDE the sheet the system already owns — four app buttons that
   * each re-implemented one row of it were noise, and the founder called them.
   *
   * REDESIGN-R4 phase 4 — the shop's facts and the product's facts are two
   * derivations now: her shop's link, code and poster need no product (R43,
   * R46, R47), and a product's share page (R45) adds its link to them.
   */
  const partage =
    liveShop !== null && liveShop !== undefined && liveStorefront !== null && liveStorefront !== undefined
      ? {
          nomBoutique: liveStorefront.name,
          lienBoutique: boutiqueShareUrl(liveShop.slug),
          lienAffiche: afficheQrUrl(liveShop.slug),
          // The spoken no-scan fallback — the slug itself, said out loud.
          codeDit: liveShop.slug.toUpperCase(),
        }
      : null;
  const partageProduit =
    shareOffer !== undefined && partage !== null && liveShop !== null && liveShop !== undefined
      ? {
          offre: shareOffer,
          vue: viewOfOffer(shareOffer),
          lienProduit: productShareUrl(liveShop.slug, shareOffer.productVersionId),
        }
      : null;
  /**
   * R43/R46/R47 share her shop only when it exists and is online: an offline
   * shop's link shows a cliente nothing. Otherwise the page says why, once.
   */
  const raisonSansPartage =
    liveShop === null || liveStorefront === null
      ? 'k.publier.lien_apres'
      : enLigne === false
        ? 'accueil.hors_ligne_titre'
        : 'indispo.lecture_encours';
  /**
   * REDESIGN-R4 R48 — the sheet could not open (`Share.share` threw: no share
   * on this phone or this platform). The page that tried keeps the link to
   * show as text she can copy; leaving the page forgets it. A sheet she
   * closes resolves and is no failure, so it never lands here.
   */
  const [partageImpossible, setPartageImpossible] = useState<{ readonly ecran: Screen; readonly lien: string } | null>(null);
  const repliPartage = partageImpossible !== null && partageImpossible.ecran === screen ? partageImpossible.lien : null;
  /** R44 — the product sheet over her shop's sharing page. */
  const [choixProduit, setChoixProduit] = useState(false);
  useEffect(() => {
    setPartageImpossible(null);
    setChoixProduit(false);
  }, [screen]);
  const partagerProduit = useCallback(async (): Promise<boolean> => {
    if (partageProduit === null) return false;
    // No signed price read back on this phone (never read, read failed, or a
    // new one signed and not read back): the figure held here is not the one
    // her link charges, so the message carries the product and the link only —
    // the link says the live price itself.
    const prixIncertain = !prixLu(partageProduit.offre.productVersionId);
    try {
      await Share.share({
        // SP2.2 — the price-validity hint rides the card the cliente RECEIVES,
        // not only the preview she sees on this screen: her customer price
        // (never her net), dated the day she shares, with the link named as
        // the live truth. A stale card then says so itself.
        message: [
          tf('partager.message_produit', { nom: partageProduit.offre.productName, url: partageProduit.lienProduit }),
          ...(prixIncertain
            ? []
            : [
                tf('partager.message_prix', {
                  amount: formatFcfa(partageProduit.vue.client),
                  date: frenchDate(new Date().toISOString()),
                }),
              ]),
        ].join('\n'),
      });
      setPartageImpossible(null);
      return true;
    } catch {
      setPartageImpossible({ ecran: 'lien', lien: partageProduit.lienProduit });
      return false;
    }
  }, [partageProduit]);
  const partagerBoutique = useCallback(async (): Promise<boolean> => {
    if (partage === null) return false;
    try {
      await Share.share({ message: tf('partager.message', { url: partage.lienBoutique }) });
      setPartageImpossible(null);
      return true;
    } catch {
      setPartageImpossible({ ecran: 'boutique-partage', lien: partage.lienBoutique });
      return false;
    }
  }, [partage]);
  /** R46 — her code and her link, nothing else. */
  const partagerCode = useCallback(async (): Promise<boolean> => {
    if (partage === null) return false;
    try {
      await Share.share({ message: tf('partager.message_code', { url: partage.lienBoutique, code: partage.codeDit }) });
      setPartageImpossible(null);
      return true;
    } catch {
      setPartageImpossible({ ecran: 'code-boutique', lien: partage.lienBoutique });
      return false;
    }
  }, [partage]);
  const imprimerQr = useCallback(() => {
    if (partage === null) return;
    // The browser prints (see `afficheQrUrl`): the poster page carries the
    // print button, and the browser's dialog also saves a PDF for a kiosk.
    const lien = partage.lienAffiche;
    void Linking.openURL(lien)
      .then(() => setPartageImpossible(null))
      // R48 — no browser opened: the poster's own link, to open by hand.
      .catch(() => setPartageImpossible({ ecran: 'affiche', lien }));
  }, [partage]);
  // The demo build stamp — the actual OTA update id (expo-updates), « dev » in
  // the local runtime; honest provenance in the demo footer, never a fake build.
  /**
   * RF-1c — HER REAL SALES. The code lives in the same document directory the
   * reseller identity uses — durable across app-kill, reboot and an EAS
   * republish — and never in the bundle.
   *
   * ACCUEIL-HONESTY-1 — and ACCUEIL now reads the same hook. The home screen
   * used to render `ventesListModel()` and two demo money constants; it is a
   * projection of these two honest screens instead, so it cannot disagree with
   * the tab it links to. ONE fetch still, for all three surfaces.
   */
  const [codeSaisi, setCodeSaisi] = useState('');
  const ventesReelles = useVentesReelles(accessCodeStore);
  const accueil = ecranAccueil(ventesReelles.gains, ventesReelles.ecran);
  // REDESIGN-R4 R49 — her sales as rows, from the rows of the last good read.
  const lignesVentes = useMemo(() => (ventesReelles.lues === null ? [] : ventesR4(ventesReelles.lues.rows)), [ventesReelles.lues]);
  const comptesDesVentes = comptesVentes(lignesVentes, ventesReelles.lues?.complet === true);
  const venteLue = venteOuverte === null ? undefined : ventesReelles.lues?.rows.find((r) => r.orderId === venteOuverte);
  const detailOuvert = venteLue === undefined ? null : detailVente(venteLue);
  const retenueOuverte = venteOuverte === null ? undefined : ventesReelles.gains.retenues.find((r) => r.orderId === venteOuverte);
  // REDESIGN-R4 R08 — her first day: the shop read answered with no product
  // in it (or no shop), AND her sales read answered with nothing at all (no
  // sale, no held or ended one, nothing unread). Unknown is never « first
  // day » (R10: a read that did not answer is not a zero): while either read
  // is in flight, failed, or has no session, the daily home shows.
  const premierJour =
    liveStorefront !== undefined &&
    (liveStorefront === null || liveStorefront.curatedItems.length === 0) &&
    ventesReelles.ecran.kind === 'vide' &&
    ventesReelles.ecran.noticeKeys.length === 0;
  // R10 — the time of the figures she sees: only while her ladder is on screen
  // (a later read that failed puts a sentence there, and a time beside a
  // sentence would vouch for figures that are not shown).
  const luAccueil =
    ventesReelles.luA !== null && ventesReelles.gains.kind === 'echelle' ? quandLu(ventesReelles.luA) : null;

  /* ── RESELLER-ACCOUNTS-1d — the account at the entrance ─────────────────── */
  const compteService = useMemo<CompteServicePort | null>(() => resolveCompteService(), []);
  const [compte, setCompte] = useState<CompteLocal | null | undefined>(undefined);
  // REDESIGN-R4 R09 — « Bonjour, {nom}. »: the name she typed on her account.
  const nomSalut = compte?.name.trim() ?? '';
  /**
   * RAYONS-REVENDEUR-1 — her signup selection narrows the feed FIRST; the
   * chips row then lives entirely inside it (« Tout » = all of HER rayons).
   * No compte, or no choice made, leaves everything — the pre-slice screen.
   */
  const categoriesChoisies = compte?.categories;
  const offresPourElle = useMemo(() => filtrerParSelection(offers, categoriesChoisies), [offers, categoriesChoisies]);
  /**
   * RAYONS-CHIPS-CHOISIS-1 (founder, 2026-09-16: « show all five rayons as
   * chips ») — the chips row is HER rayons, every one, in her book's order,
   * whether or not the feed carries a product in it today: a rayon she just
   * chose must be visible where she looks for it, and one with nothing yet
   * says so behind its chip instead of vanishing. No choice made ⇒ the row
   * still builds from what the feed contains (the pre-slice screen).
   */
  const categoriesOpp = useMemo(
    () => (categoriesChoisies !== undefined && categoriesChoisies.length > 0
      ? rayonsDuLivre(categoriesChoisies)
      : categoriesPresentes(offresPourElle)),
    [categoriesChoisies, offresPourElle],
  );
  const catActive = catFiltre !== null && categoriesOpp.includes(catFiltre) ? catFiltre : null;
  const offresFiltrees = useMemo(() => filtrerOffres(offresPourElle, catActive), [offresPourElle, catActive]);
  // R11/R12 — then her two filters and her search, in the service's order.
  const offresAffichees = useMemo(
    () => affinerOffres(offresFiltrees, filtresOpp, rechercheOpp, (pid) => vitrineLive.includes(pid) || ajoutsEnAttente.has(pid)),
    [offresFiltrees, filtresOpp, rechercheOpp, vitrineLive, ajoutsEnAttente],
  );
  const nFiltres = nombreFiltres(filtresOpp);
  /**
   * OPPORTUNITES-LEGER-1 (F-49) — WHICH CLIP PLAYS: the tile in view.
   *
   * The grid's ScrollView reports its height and its scroll offset, the
   * columns block its top, and each tile its own place in its column; the
   * clip-bearing tile with the most of itself inside the viewport is the one
   * that plays. Until a layout is known (first paint, and the test double),
   * the FIRST clip tile in order plays, so the top of the list moves at once.
   * State changes only when the answer changes — scrolling within one tile
   * writes nothing.
   */
  const [clipActif, setClipActif] = useState<string | null>(null);
  const tuilesMesurees = useRef(new Map<string, { y: number; h: number }>());
  const grilleY = useRef(0);
  const fenetreOpp = useRef({ y: 0, h: 0 });
  // R4-SUITE — the grid unmounts when a product opens over it; it
  // comes back where she left it. Read once per visit (a fresh object on every
  // render would pull the list back to its last scroll event).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const departOpp = useMemo(() => ({ x: 0, y: fenetreOpp.current.y }), [surOpportunites]);
  const offresAfficheesRef = useRef(offresAffichees);
  offresAfficheesRef.current = offresAffichees;
  const recalculerClipActif = useCallback(() => {
    const choix = choisirClipActif(offresAfficheesRef.current, tuilesMesurees.current, grilleY.current, fenetreOpp.current);
    setClipActif((cur) => (cur === choix ? cur : choix));
  }, []);
  useEffect(() => { recalculerClipActif(); }, [offresAffichees, recalculerClipActif]);
  const mesurerTuile = useCallback((pid: string, y: number, h: number) => {
    tuilesMesurees.current.set(pid, { y, h });
    recalculerClipActif();
  }, [recalculerClipActif]);
  const [compteEnvoi, setCompteEnvoi] = useState(false);
  const [compteErreurKey, setCompteErreurKey] = useState<string | null>(fin);
  /** SESSION-VIE-1 — which form the entrance opens on. « Connexion » once a
   *  session has ended on this phone: she has an account, and the sentence
   *  above the form says why she is here. */
  const [entreeMode, setEntreeMode] = useState<'creer' | 'connexion'>(fin !== null ? 'connexion' : 'creer');
  /** F-46 — the coupe screen's « Vérifier à nouveau » failure sentence. */
  const [coupeMessageKey, setCoupeMessageKey] = useState<string | null>(null);
  /** REDESIGN-R4 R62 — her « Actualiser mon accès » is being answered: the button sleeps. */
  const [coupeVerif, setCoupeVerif] = useState(false);
  /**
   * REDESIGN-R4 phase 1 (R06, founder card 2026-12-14: « Own step, right after
   * the code ») — her rayons are no longer asked inside « Créer mon compte »:
   * the moment her code is accepted, an account with no rayons yet is asked
   * « Qu'aimeriez-vous vendre ? » on its own screen, still at the door. An
   * account that already has rayons is never asked again.
   */
  const [rayonsDepart, setRayonsDepart] = useState(false);
  const [rayonsDepartEnvoi, setRayonsDepartEnvoi] = useState(false);
  const [rayonsDepartErreur, setRayonsDepartErreur] = useState<string | null>(null);
  /** R07 — her first-shop checklist record (`undefined` = not read yet). */
  const [depart, setDepart] = useState<DepartBoutique | null | undefined>(undefined);
  useEffect(() => {
    void departStore.read().then(setDepart);
  }, []);
  /** The record speaks only for the account it was started for. */
  const departAElle = depart !== null && depart !== undefined && compte !== null && compte !== undefined && depart.accountId === compte.accountId
    ? depart
    : null;
  const ecrireDepart = (d: DepartBoutique): void => {
    setDepart(d);
    void departStore.write(d);
  };
  /**
   * She OPENED a share sheet: an intent, never proof anyone received it. Noted
   * only once the sheet came back (sent or closed); a sheet that could not
   * open at all (R48) is no share, so her « Partager » step stays to do.
   */
  const noterPartage = (): void => {
    if (departAElle !== null && !departAElle.partage) ecrireDepart({ ...departAElle, partage: true });
  };
  /**
   * REDESIGN-R4 R09 — « Partager ma boutique » from the accueil, with no
   * product to pick first: the OS sheet with her shop's own link, the same
   * message the sharing screen sends. Opening the sheet is an intent.
   */
  const partagerBoutiqueAccueil = async (): Promise<void> => {
    if (liveShop === null || liveShop === undefined) return;
    const lien = boutiqueShareUrl(liveShop.slug);
    try {
      await Share.share({ message: tf('partager.message', { url: lien }) });
      setPartageImpossible(null);
      noterPartage();
    } catch {
      // R48 — no sheet on this phone: her link as text, under the button.
      setPartageImpossible({ ecran: 'accueil', lien });
    }
  };
  const etapesDepart = etapesBoutique({
    admise: compte?.state === 'active',
    boutique: liveStorefront === undefined ? undefined : liveStorefront === null ? null : { produits: liveStorefront.curatedItems.length },
    // REDESIGN-R4 R08 — « Préparer ma boutique » opens this list for any
    // account; with no record of hers here, her sharing is unknown.
    partage: departAElle === null ? undefined : departAElle.partage,
  });
  const suiteDepart = prochaineEtape(etapesDepart);

  /**
   * HER ACCOUNT ID BECOMES HER APP IDENTITY. The server minted `rs-{4 digits}`;
   * `identityFromDigits` derives the same storefront/command ids from those
   * digits, so everything she creates from here on — shop, listings, orders —
   * rides the id her feed and the founder's suivi are keyed by. Without this
   * write, her sales would ride the device-random id and her feed would be
   * forever empty: the exact split-brain this slice exists to end.
   */
  /**
   * ADMISSION-ORDRE-1 (AUDIT-SHOP-2 F-14) — every act that SETS the compte
   * advances this counter; a refresh that started before the act carries an
   * older value and is dropped. Measured on the mounted App: the launch
   * refresh held on a slow link answered `pending_access` AFTER she had typed
   * her code and been admitted, the stale answer overwrote disk and state,
   * and the admission screen came back with no way out but killing the app.
   * The `seq` idiom of `use-ventes-reelles`.
   */
  const compteSeq = useRef(0);
  /**
   * ONE PHONE, MORE THAN ONE RESELLER (the sign-out rule, App above): once
   * this session has ended, nothing still on its way for her acts on the
   * phone. A save she sent before signing out can answer after the next
   * reseller signed in; its « session over » must not end that new session,
   * and its « saved » must not put her account back. Shut first, at the end
   * of the session, like her outbox.
   */
  const sessionFermee = useRef(false);
  const adopterCompte = async (nouveau: CompteLocal, session?: string): Promise<void> => {
    if (sessionFermee.current) return;
    compteSeq.current += 1;
    // Each await below lets another answer run, and that answer may end the
    // session: asked again after each one, so nothing of hers lands after the end.
    if (session !== undefined) await accessCodeStore.write(session);
    if (sessionFermee.current) return;
    await compteStore.write(nouveau);
    if (sessionFermee.current) return;
    // Her outbox is hers from this moment: another reseller's entries stay held.
    fileAttente.current?.pour({ compte: nouveau.accountId });
    rafraichirAttentes();
    setCompte(nouveau);
    setCompteErreurKey(null);
    const digits = /^rs-(\d{4})$/.exec(nouveau.accountId)?.[1];
    if (digits !== undefined) {
      await expoIdentityStore().write(JSON.stringify({ version: 1, digits })).catch(() => undefined);
      if (sessionFermee.current) return;
      setIdentity(identityFromDigits(digits));
    }
    // SESSION-VIE-1 — a login on an ACTIVE account re-reads her feed with the
    // session she just got: the hook read the store once at mount, so without
    // this her sales stayed on the refusal the OLD session earned until the
    // app was killed. Signup (pending) keeps its pre-slice road.
    // PORTE-VENTES-1 — and an ADMISSION in the same app session too: signup
    // passed the session with `pending_access` (skipped), admission passed
    // `active` with no session (skipped), so a reseller admitted the day she
    // signed up read « pas encore reliée » on « Mes ventes » until a relaunch.
    // The session is on disk from the signup; an active account re-reads with it.
    if (nouveau.state === 'active') {
      const sessionActive = session ?? (await accessCodeStore.read().catch(() => null));
      if (sessionFermee.current) return;
      if (sessionActive !== null && sessionActive !== '') void ventesReelles.ouvrir(sessionActive);
    }
  };

  /**
   * SESSION-VIE-1 (AUDIT-SHOP-2 F-07) — THE END OF A SESSION IS A DESIGNED
   * STATE. Before this, a session the book no longer knew (revoked, reset,
   * expired) left the phone believing it was in: every read refused with a
   * sentence about the network, no door out, disk still « active ». Now the
   * phone forgets the session AND the compte in one act and the entrance
   * opens on the connexion form with one sentence saying why. Only the BOOK's
   * own word ends a session (`invalide` — a 401 from /reseller/session or
   * /reseller/profile); a dead network never does (Ten Laws #7).
   */
  const finirSession = async (raisonKey: FinDeSession): Promise<void> => {
    if (sessionFermee.current) return;
    sessionFermee.current = true;
    compteSeq.current += 1;
    // Nothing more of hers leaves from this file; her entries stay on the phone.
    await fileAttente.current?.fermer();
    await accessCodeStore.write('');
    await compteStore.clear();
    // The app starts again: the entrance opens on the connexion form, saying why.
    onFin(raisonKey, raisonKey === 'session.finie' ? pileSansObjet(pileActuelle.current) : null);
  };
  /** A 401 on her money feed is a REASON TO ASK, never the verdict: the
   *  session read is the door that says whether her session has ended. */
  const verifierSession = async (): Promise<void> => {
    if (compteService === null || sessionFermee.current) return;
    const bearer = await accessCodeStore.read();
    if (bearer === null || !bearer.startsWith('SPS-')) return;
    const res = await compteService.session(bearer);
    if (!res.ok && res.reason === 'invalide') await finirSession('session.finie');
  };
  /**
   * RAISON-NOMMEE-1 (AUDIT-SHOP-2 F-17a) — a refused publication is TOLD, never
   * printed: the pure decision picks the sentence (transient → retry, named →
   * its own true line, unknown → « not saved », no promise), and a 401 is the
   * book's word, so the session road is asked and the entrance says why.
   */
  const direRefusPublication = (reason: string): void => {
    if (estSessionRefusee(reason)) void verifierSession();
    setToast(t(publierRefusalToastKey(reason)));
  };
  /** REDESIGN-R4 R61 — « Me déconnecter ? » is open. */
  const [deconnexionDemandee, setDeconnexionDemandee] = useState(false);
  const deconnecter = async (): Promise<void> => {
    // THE PHONE FORGETS FIRST, the wire is told after (verifier finding): the
    // act she asked for is « this phone is out », and it lands at once. The
    // book's row is revoked best-effort behind it — a dead network would have
    // held her on an unchanged button for the client timeout, and the row
    // expires on its own if the book cannot be reached now. Journalled.
    const bearer = await accessCodeStore.read();
    await finirSession('session.deconnectee');
    if (compteService !== null && bearer !== null && bearer.startsWith('SPS-')) {
      void compteService.deconnecter(bearer);
    }
  };
  // PROFIL-PRO-1 — the profile family's read and saves, ONE hook at App level:
  // read once per visit (hub ↔ leaf never re-reads), and a leaf's save is on
  // the hub the instant she returns. Called here, before the acces early
  // return, so hook order is stable on the door → ouvert transition (the
  // rendu-entree-armee lesson).
  const surProfil = screen === 'profil' || screen === 'profil-infos' || screen === 'profil-rayons' || screen === 'profil-mdp' || screen === 'profil-envois';
  const { profil, recharger: rechargerProfil, sauver: sauverProfil } = useProfil({
    compte,
    service: compteService,
    lireBearer: () => accessCodeStore.read(),
    ouvert: surProfil,
    onSessionFinie: () => { void finirSession('session.finie'); },
    onCompte: (c) => { void adopterCompte(c); },
    onToast: setToast,
  });
  /**
   * VENTES-RELUES-1 — she comes to her sales from elsewhere: they are read
   * again, quietly (R10's own refresh: what she sees stays until the answer
   * lands). Between « Mes ventes », « Mes gains » and one sale's page nothing
   * is asked: they show one reading. Nor while the launch read has not
   * answered yet: its answer is the fresh one.
   */
  const ecranPrecedent = useRef<Screen>(screen);
  useEffect(() => {
    const avant = ecranPrecedent.current;
    ecranPrecedent.current = screen;
    if (!ECRANS_VENTES.has(screen) || ECRANS_VENTES.has(avant)) return;
    if (ventesReelles.luA === null && ventesReelles.gains.kind !== 'hors_ligne') return;
    void ventesReelles.actualiser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  const refusVu = useRef(false);
  useEffect(() => {
    if (!ventesReelles.refuse) {
      refusVu.current = false;
      return;
    }
    if (refusVu.current) return; // one refusal, one question — never a loop
    refusVu.current = true;
    void verifierSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ventesReelles.refuse]);

  /**
   * RECOMMENCER (founder, 2026-08-18: « each time a reseller creates a boutique,
   * the QR address reads the newly created boutique's name ») — the address IS
   * derived from the name at every create; what was missing is the way to
   * create AGAIN. Canon locks a storefront's slug for life (loi gelée 3), and
   * the identity is minted once — so a new address means a NEW identity and a
   * NEW storefront, created in one confirmed tap from the old shop's own
   * name/zone/category. She retypes nothing.
   *
   * ORDER MATTERS: the fresh identity is PERSISTED before anything is created
   * under it (RESELLER-IDENTITY-1 — an unpersisted id is not an identity), and
   * the old shop is unpublished BEST-EFFORT first so two shops with one name
   * never sit in discovery together. The old page keeps resolving — canon:
   * a printed QR never dies — it only leaves the directory.
   *
   * THE ACCOUNT GUARD, and it is money-adjacent so it refuses loudly: once a
   * compte is adopted, the ACCOUNT's digits own the identity (her feed and the
   * founder's suivi are keyed by them — RESELLER-ACCOUNTS-1d). A device-side
   * re-mint would split her sales from her shop, so with a compte present this
   * refuses with a sentence instead.
   */
  const recommencer = useCallback(async () => {
    if (service === null) return setToast(t('k.publier.non_relie'));
    // The compte loads from disk on mount; while that read is in flight the
    // guard cannot know, so it WAITS rather than passing an unknown through —
    // a confirm in that window could split her sales from her shop.
    if (compte === undefined) return setToast(t('k.publier.identite_attente'));
    if (compte !== null) return setToast(t('k.recommencer.compte'));
    if (identity === null || identity === undefined) return setToast(t('k.publier.identite_attente'));
    if (liveStorefront === null || liveStorefront === undefined) return setToast(t('k.publier.identite_attente'));
    const ancienne = liveStorefront;
    setToast(t('k.publier.envoi'));
    // Best-effort: the old shop leaves DISCOVERY when this lands. A failure
    // here must not block the fresh start (the new shop is the act she asked
    // for) — the accepted residual is an old shop still discoverable until the
    // founder unpublishes it with the admin key; after the remint the app can
    // never address the old id again. Journalled, not prevented.
    await service.unpublish(identity.storefrontId, identity.correlationId).catch(() => undefined);
    const neuve = await remintIdentity(expoIdentityStore(), expoRandomBytes, identity.digits);
    if (!neuve.ok) return setToast(t('k.publier.identite_absente'));
    setIdentity(neuve.identity);
    // The session-local vitrine log described the OLD shop's session; the new
    // shop starts empty on the service, so the log restarts with it.
    setVitrineLog([]);
    const created = await service.create({
      commandId: neuve.identity.commandId,
      id: neuve.identity.storefrontId,
      resellerId: neuve.identity.resellerId,
      shortCode: deriveShortCode(ancienne.name, neuve.identity.digits),
      name: ancienne.name,
      zone: ancienne.zone,
      category: ancienne.category,
      correlationId: neuve.identity.correlationId,
    });
    if (!created.ok) return direRefusPublication(created.reason);
    const pub = await service.publish(neuve.identity.storefrontId, neuve.identity.correlationId);
    if (!pub.ok) return direRefusPublication(pub.reason);
    if (created.value.slug === null || created.value.slug === '') {
      return setToast(t('k.publier.en_ligne_sans_slug'));
    }
    if (created.value.storefront !== undefined) adopterStorefront(created.value.storefront);
    if (pub.value.storefront !== undefined) adopterStorefront(pub.value.storefront);
    setLiveShop({ slug: created.value.slug, enLigne: true });
    setToast(tf('k.publier.en_ligne', { slug: created.value.slug }));
  }, [service, compte, identity, liveStorefront, adopterStorefront]);

  /**
   * EN-LIGNE-1 — the way back for a shop that is not en ligne (never put
   * online, or taken offline since): the same publish door her first « Mettre
   * ma boutique en ligne » uses. The mark returns only on the service's yes.
   */
  const remettreEnLigne = useCallback(async () => {
    if (service === null) return setToast(t('k.publier.non_relie'));
    if (identity === null || identity === undefined) return setToast(t('k.publier.identite_attente'));
    setToast(t('k.publier.envoi'));
    const pub = await service.publish(identity.storefrontId, identity.correlationId);
    if (!pub.ok) return direRefusPublication(pub.reason);
    if (pub.value.storefront !== undefined) adopterStorefront(pub.value.storefront);
    setLiveShop((held) => (held !== null && held !== undefined ? { ...held, enLigne: true } : held));
    setToast(t('accueil.hors_ligne_fait'));
  }, [service, identity, adopterStorefront]);

  useEffect(() => {
    void (async () => {
      const connu = await compteStore.read();
      setCompte(connu);
      // THE BACKGROUND REFRESH — how a founder's pause reaches a device that
      // is already inside. Best-effort: a dead network changes nothing (the
      // last-known state rules, Ten Laws #7); a fresh answer replaces it.
      if (connu !== null && compteService !== null) {
        const bearer = await accessCodeStore.read();
        if (bearer !== null && bearer.startsWith('SPS-')) {
          const seq = compteSeq.current;
          const res = await compteService.session(bearer);
          // ADMISSION-ORDRE-1 — an act landed while this read was in flight
          // (admission, login, logout): the act is newer than the answer.
          if (seq !== compteSeq.current) return;
          if (res.ok) {
            await compteStore.write(res.compte);
            setCompte(res.compte);
          } else if (res.reason === 'invalide') {
            // SESSION-VIE-1 — the book's own word: this session is over.
            await finirSession('session.finie');
          }
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Screens that render their OWN big in-content title (frame's 28/800)
  // suppress the chrome title so it isn't a duplicate — the header keeps
  // only the back chip. (Set membership, not a `screen === …` literal, so
  // the net-first block-slice bounds in ui-kit.test stay intact.)
  const headerTitle = IN_CONTENT_TITLE.includes(screen) ? '' : t(SCREEN_TITLE_KEY[screen]);

  // OPPORTUNITES-LEGER-1 (F-49) — the memoized tile and card take STABLE
  // callbacks (setters are stable; `go` moves only on navigation, which
  // unmounts the list anyway), so a keystroke or a photograph re-renders one
  // tile, not the screen.
  const ouvrirFiche = useCallback((pid: string) => { setFicheId(pid); setFicheHeroIdx(0); go('fiche'); setMargeOuverte(false); setIssueAjout(null); setFicheChangee(null); }, [go]);
  // REDESIGN-R4 R22 → R23 — a row opens its product's page.
  useEffect(() => {
    if (monProduitParti) back();
  }, [monProduitParti, back]);
  const ouvrirGalerie = useCallback((name: string, refs: readonly string[], startAt?: number) => {
    setGallery(startAt === undefined ? { name, refs } : { name, refs, startAt });
  }, []);
  const ouvrirVoix = useCallback((pid: string, name: string) => setVoiceSheet({ pid, name }), []);
  const prixSignesRef = useRef(prixSignes);
  prixSignesRef.current = prixSignes;
  // CHANGER-MARGE-1 — products whose new price was signed but not read back:
  // the price held for them is the OLD one, so Partager reads before quoting
  // (verifier MAJOR 3).
  const aRelireRef = useRef(new Set<string>());
  /**
   * A client price this phone can quote: signed by the service AND read back.
   * Before that (read in flight or failed, or a new one signed and not read
   * back) the local view falls back to the supply's base price, which her link
   * does not charge — so R44, R45 and the message she sends carry no figure.
   */
  const prixLu = (pid: string): boolean => prixSignes[pid] !== undefined && !aRelireRef.current.has(pid);
  /**
   * A product whose signed price has not been read yet (a slow round, or the
   * round abandoned when she left Ma Vitrine) is read now: before she sends a
   * price no link charges (verifier MAJOR), and when she opens its page, whose
   * first figure is her gain (REDESIGN-R4 phase 3).
   */
  const lirePrixSigne = useCallback((pid: string) => {
    const aLire = prixSignesRef.current[pid] === undefined || aRelireRef.current.has(pid);
    if (aLire && service !== null && identity !== null && identity !== undefined) {
      void service.readListing(identity.storefrontId, pid).then((lu) => {
        if (lu.ok && lu.value !== undefined) {
          const signe = prixSigneDe(lu.value);
          aRelireRef.current.delete(pid);
          setPrixSignes((prev) => ({ ...prev, [pid]: signe }));
        }
      });
    }
  }, [service, identity]);
  const partagerDepuisCarte = useCallback((pid: string) => {
    setShareCampBadge(false);
    setShareId(pid);
    go('lien');
    lirePrixSigne(pid);
  }, [go, lirePrixSigne]);
  /**
   * REDESIGN-R4 R44 — the products she can share today, by the same facts her
   * product's page asks before it offers « Partager ce produit »: in her shop
   * by the service's read, sold by the supply right now, and nothing waiting
   * on her phone for it. The price is her CLIENT price, only once the signed
   * one was read and is not waiting to be read again.
   */
  const produitsAPartager: readonly ProduitAPartager[] = produitsVitrine.flatMap((p) =>
    p.offre !== undefined && p.etat.dispo === 'disponible' && p.etat.attente === null
      ? [{
          pid: p.pid,
          nom: p.offre.productName,
          photo: p.offre.assetRefs[0],
          prix: prixLu(p.pid) ? viewOfOffer(p.offre).client : null,
        }]
      : [],
  );
  const ouvrirMonProduit = useCallback((pid: string) => {
    setMonProduitId(pid);
    setMargeProduit(null);
    setRetraitDemande(null);
    go('mon-produit');
    lirePrixSigne(pid);
  }, [go, lirePrixSigne]);
  /**
   * CHANGER-MARGE-1 (founder « go », 2026-10-01; canon SP-I19 « markup changes
   * expire old cards (never silent edits) … the signed page remains the live
   * price ») — she changes the price of a product she already sells. The
   * service signs the next version; orders already placed keep the price they
   * were quoted. NEVER KEPT ON THE PHONE: a price is a promise to a cliente,
   * so with no network it is said and nothing waits to fire later. Her card
   * moves only on the price READ BACK from the service.
   */
  // REDESIGN-R4 phase 3 — it answers with the sentence of a refusal (null
  // once the service signed), so the amount sheet can say it beside what she
  // typed instead of closing over it.
  const resignerMarge = useCallback(async (pid: string, marge: number): Promise<string | null> => {
    if (service === null || identity === null || identity === undefined) return t('mon_produit.prix_lecture');
    const actuel = prixSignesRef.current[pid];
    if (actuel === undefined) return t('mon_produit.prix_lecture');
    const res = await service.changerMarge({
      storefrontId: identity.storefrontId,
      resellerId: identity.resellerId,
      productVersionId: pid,
      markup: marge,
      correlationId: identity.correlationId,
      versionActuelle: actuel.version,
    });
    if (!res.ok) {
      // A 401 is the book's word: the session road is asked (verifier MINOR 3).
      if (estSessionRefusee(res.reason)) void verifierSessionRef.current();
      const phrase = raisonReseau(res.reason) ? t('marge.reseau') : t(publierRefusalToastKey(res.reason));
      setToast(phrase);
      return phrase;
    }
    const lu = await service.readListing(identity.storefrontId, pid);
    if (lu.ok && lu.value !== undefined) {
      const signe = prixSigneDe(lu.value);
      aRelireRef.current.delete(pid);
      setPrixSignes((prev) => ({ ...prev, [pid]: signe }));
      setToast(tf('marge.signe', { amount: formatFcfa(signe.prix) }));
    } else {
      aRelireRef.current.add(pid);
      setToast(t('marge.incertain'));
    }
    return null;
  }, [service, identity]);
  // REDESIGN-R4 R24 — « Retirer » asks first (« Retirer ce produit ? »), and
  // only her answer sends the removal. The question stays open, its button
  // asleep, until the service answers; then it closes on the outcome.
  const demanderRetrait = useCallback((pid: string) => setRetraitDemande(pid), []);
  const confirmerRetrait = (): void => {
    const pid = retraitDemande;
    if (pid === null || retiring !== null) return;
    void retirerDeVitrine(pid).finally(() => setRetraitDemande(null));
  };
  const changerMarge = useCallback((pid: string, m: number): Promise<boolean> => {
    // FILE-ATTENTE-1 — a WAITING add carries her marge: when she moves the
    // control on that card, the kept intent follows, so the replay signs
    // what her card reads and never a figure she has since changed.
    // ECRANS-REVENDEUSE-1 — and the card moves only once the phone kept it:
    // a marge it refused is said, and the card keeps the one that will sign.
    const file = fileAttente.current;
    const attente = file?.enAttente().find((e) => e.name === 'listing.publish' && e.pid === pid);
    if (file !== null && file !== undefined && attente !== undefined) {
      // REDESIGN-R4 phase 3 — it answers whether the phone kept it, so the
      // amount sheet closes on « kept » and otherwise keeps what she typed.
      return file.deposer('listing.publish', pid, { ...attente.payload, markup: m }).then(
        () => {
          setMarkups((prev) => ({ ...prev, [pid]: m }));
          rafraichirAttentes();
          return true;
        },
        () => false,
      );
    }
    setMarkups((prev) => ({ ...prev, [pid]: m }));
    return Promise.resolve(true);
  }, [rafraichirAttentes]);
  /**
   * REDESIGN-R4 R23 — her new amount from the sheet, on her product's page. A
   * kept add takes it into the waiting intent (`changerMarge`); a signed price
   * is re-signed by the service (`resignerMarge`, CHANGER-MARGE-1), and the
   * sheet says « Envoi en cours… » until it answers. The same amount again
   * sends nothing.
   */
  const appliquerMargeProduit = (m: number): void => {
    const pid = margeProduit;
    if (pid === null || signatureEnCours !== null) return;
    // A waiting add carries the amount in its kept intent: nothing to sign.
    // The sheet stays open until the phone kept it, and keeps her figure with
    // the reason when it could not.
    if (attenteDe(pid) === 'ajout') {
      setErreurMarge(null);
      setSignatureEnCours(pid);
      void changerMarge(pid, m)
        .then((garde) => (garde ? setMargeProduit(null) : setErreurMarge(t('attente.marge_pas_gardee'))))
        .finally(() => setSignatureEnCours(null));
      return;
    }
    // The same amount sends nothing (no second signed version for no change).
    const signe = prixSignes[pid];
    if (signe === undefined || signe.marge === m) {
      setMargeProduit(null);
      return;
    }
    // The sheet stays open while the service signs (its button asleep), closes
    // on the signature, and on a refusal keeps what she typed with the reason.
    setErreurMarge(null);
    setSignatureEnCours(pid);
    void resignerMarge(pid, m)
      .then((refus) => (refus === null ? setMargeProduit(null) : setErreurMarge(refus)))
      .finally(() => setSignatureEnCours(null));
  };
  const ouvrirMarge = useCallback((pid: string) => {
    setErreurMarge(null);
    setMargeProduit(pid);
  }, []);
  /** FILE-ATTENTE-1 — her way out of an intent that would otherwise fire by
   *  itself: the entry leaves the file, nothing was ever sent, and she is told. */
  const annulerAttente = useCallback((pid: string) => {
    const file = fileAttente.current;
    if (file === null) return;
    // ECRANS-REVENDEUSE-1 — its send already landed (the phone could not note
    // it): « nothing was sent » would be false, so she is told it arrived.
    const dejaParti = file.dejaParti(pid);
    void file.abandonner(pid).then(
      () => {
        rafraichirAttentes();
        setToast(t(dejaParti ? 'attente.annule_deja_parti' : 'attente.annule'));
      },
      // ECRANS-REVENDEUSE-1 — the phone could not keep her choice: the list is
      // as it was, the entry and its way out still there.
      () => setToast(t('attente.annulation_pas_gardee')),
    );
  }, [rafraichirAttentes]);
  /**
   * ═══ FILE-ATTENTE-1 — THE REPLAY ═══
   *
   * The same two ports the taps use (`publishListing`, `removeItem`), the
   * same reading of their answers, and the outbox keeps the book: a decision
   * leaves the file (and the local log and the held shop move exactly as a
   * confirmed tap moves them); a NAMED refusal fails the entry with its word
   * kept for the banner; the network halts the pass and counts nothing; a
   * dead session halts it and asks the session road, as every 401 does.
   * After a pass that landed anything the shop is READ BACK — the replay
   * may fire while she is looking at Ma Vitrine, and the grid reads the
   * service's membership, not the write's answer. One pass at a time
   * (`rejouEnCours`): the timer, the foreground signal and her tap may all
   * ask at once, and two passes over one file would send an intent twice.
   *
   * The session road is reached through a ref: `verifierSession` is minted
   * per render, and naming it in the deps would remint this callback — and
   * re-fire the launch replay — on every render of the App.
   */
  const rejouEnCours = useRef(false);
  /** ECRANS-REVENDEUSE-1 — « sent, not noted » is said once a session: the timer retries every 30 s on a full phone. */
  const pasNoteDit = useRef(false);
  const [rejeu, setRejeu] = useState(false);
  /** REDESIGN-R4 R60 — the waiting send she asked to abandon, until she answers. */
  const [abandonDemande, setAbandonDemande] = useState<string | null>(null);
  /** REDESIGN-R4 R59 — what her last « Vérifier les envois » came to, when no toast says it. */
  const [resultatEnvois, setResultatEnvois] = useState<string | null>(null);
  // A question whose send has left the list is over: forgotten, or it would
  // open by itself over her next change kept under the same key (her shop's).
  useEffect(() => {
    if (abandonDemande !== null && !attentes.some((e) => e.pid === abandonDemande && e.status === 'pending')) setAbandonDemande(null);
  }, [abandonDemande, attentes]);
  const verifierSessionRef = useRef(verifierSession);
  verifierSessionRef.current = verifierSession;
  const rejouer = useCallback(async (): Promise<Bilan | null> => {
    const file = fileAttente.current;
    if (file === null || service === null || identity === null || identity === undefined) return null;
    if (rejouEnCours.current || file.enAttente().length === 0) return null;
    rejouEnCours.current = true;
    setRejeu(true);
    // R59 — whatever her last check came to is old news once a new pass starts.
    setResultatEnvois(null);
    try {
      /**
       * WHAT EACH DELIVERED PUBLISH CAME TO (verifier MAJOR): `published`
       * signed her marge; `idempotent` means the service recognised the
       * command id and wrote NOTHING — `remise` when the product was gone and
       * is BACK at the marge that add signed (RE-AJOUT; after a price change
       * the add is no longer the stored command, so it answers `published`
       * at the marge it carries). The tap road tells her
       * exactly that (« de retour … au montant que vous aviez ajouté » /
       * « déjà … votre marge n'a pas changé »); the replay says the same and
       * never « à jour » over a marge the service did not sign — a kept marge
       * on a re-add is the very case the wire's pinned command id refuses.
       */
      const idempotents: { remise: boolean }[] = [];
      const bilan = await file.rejouer(async (entry) => {
        if (entry.name === 'storefront.identity') {
          // REVENDEUSE-VRAIE-1 (A-06) — the kept boutique change leaves by the
          // same port her save uses; the read-back below adopts what was stored.
          const res = await service.saveIdentity(identity.storefrontId, (entry.payload['patch'] ?? {}) as StorefrontIdentityPatch);
          if (!res.ok) return verdictReplay(res.reason);
          return { kind: 'delivered' };
        }
        const horodatage = new Date().toISOString();
        if (entry.name === 'listing.publish') {
          // The replay ADDRESSES her shop as it is now (the device's identity);
          // the kept intent carries only her own facts — the marge she chose.
          const res = await service.publishListing({
            storefrontId: identity.storefrontId,
            resellerId: identity.resellerId,
            productVersionId: entry.pid,
            // the kept intent's marge — the one her card showed when she tapped, or moved since
            markup: typeof entry.payload['markup'] === 'number' ? entry.payload['markup'] : 0,
            correlationId: identity.correlationId,
          });
          if (!res.ok) return verdictReplay(res.reason);
          if (res.value.status === 'idempotent') idempotents.push({ remise: res.value.remise === true });
          setVitrineLog((l) => [...l, { type: 'listing.published', listingId: entry.pid, at: horodatage }]);
          if (res.value.storefront !== undefined) adopterStorefront(res.value.storefront);
          setSansBoutique(false);
          return { kind: 'delivered' };
        }
        const res = await service.removeItem(identity.storefrontId, entry.pid);
        if (!res.ok) return verdictReplay(res.reason);
        setVitrineLog((l) => [...l, { type: 'listing.auto_hidden', listingId: entry.pid, at: horodatage }]);
        // PRIX-SIGNE-1 — the listing is gone, and so is the price it signed.
        setPrixSignes((prev) => {
          const { [entry.pid]: _retire, ...reste } = prev;
          return reste;
        });
        if (res.value.storefront !== undefined) adopterStorefront(res.value.storefront);
        return { kind: 'delivered' };
      });
      if (bilan.livres > 0) {
        // THE READ-BACK, BEFORE THE WAITING CARD MOVES (verifier MAJOR): a
        // `published` answer carries no storefront, so a delivered pid is in
        // neither the waiting set nor the held shop until the shop is read
        // back. Refreshing the waiting set FIRST made the card she was
        // watching vanish for the read's duration — and for good, under
        // « à jour », when the read failed. So the card stays « waiting »
        // until the shop has answered, and a read that fails is SAID in the
        // removal road's own sentence family, never claimed « à jour ».
        const fresh = await service.getById(identity.storefrontId);
        if (fresh.ok && fresh.value !== undefined) adopterStorefront(fresh.value);
        rafraichirAttentes();
        if (!fresh.ok) setToast(t('attente.envoye_incertain'));
        else if (idempotents.length > 0) setToast(t(idempotents.some((i) => i.remise) ? 'fiche.publier.retour' : 'fiche.publier.deja'));
        else setToast(bilan.livres === 1 ? t('attente.envoye_un') : tf('attente.envoyes_n', { n: String(bilan.livres) }));
      } else {
        rafraichirAttentes();
      }
      if (bilan.arret === 'session') void verifierSessionRef.current();
      // A send that landed but the phone could not note stays waiting and will
      // go again — harmless, every send the wire carries is idempotent. Any
      // other outcome it could not note is silent: the card still waits, which is true.
      if (bilan.arret === 'stockage' && bilan.nonNote === 'delivered' && !pasNoteDit.current) {
        pasNoteDit.current = true;
        setToast(t('attente.envoye_pas_note'));
      }
      return bilan;
    } finally {
      rejouEnCours.current = false;
      setRejeu(false);
    }
  }, [service, identity, adopterStorefront, rafraichirAttentes]);
  // WHEN THE REPLAY FIRES: at launch once the file is open and the seam and
  // her identity are ready; when the app comes back to the front; every
  // DELAI_REJEU_MS while something waits; and on her tap (the banner).
  useEffect(() => {
    if (fileOuverte) void rejouer();
  }, [fileOuverte, rejouer]);
  useEffect(() => {
    const abonnement = AppState.addEventListener('change', (etat) => {
      if (etat === 'active') void rejouer();
    });
    return () => abonnement.remove();
  }, [rejouer]);
  const attenteNonVide = ajoutsEnAttente.size > 0 || retraitsEnAttente.size > 0 || identiteEnAttente;
  useEffect(() => {
    if (!attenteNonVide) return;
    const minuteur = setInterval(() => {
      void rejouer();
    }, DELAI_REJEU_MS);
    return () => clearInterval(minuteur);
  }, [attenteNonVide, rejouer]);

  /**
   * ACCESS-GATE-1 — THE ONE DOOR, AND IT IS AT THE ENTRANCE.
   *
   * ARMED on the published build since ACCES-ARME-1 (a2b phase 1, founder
   * 2026-09-04: « go a2b »): `expo-preview.yml` ships the flag, so this branch
   * IS the app until an ACTIVE account opens it. No tab, no screen and no read
   * is reachable before that, which is what makes it an ACCESS gate rather
   * than another wall in the middle.
   *
   * IT RENDERS AFTER EVERY HOOK ABOVE, DELIBERATELY: this component's hook
   * count must not change when the door opens MID-SESSION (an admission
   * accepted, a pause lifted on « Vérifier à nouveau »). When this branch sat
   * above the fiche/vitrine refs and callbacks it short-circuited, the
   * door→ouvert transition rendered MORE hooks than the previous pass and
   * React threw at the exact tap that seats a reseller — caught RED by
   * `rendu-entree-armee` before it reached a phone.
   */
  const acces = decideAcces(gateArme(), compte);
  porteFermee.current = acces.kind !== 'ouvert';
  if (acces.kind !== 'ouvert' || (rayonsDepart && compte !== null && compte !== undefined)) {
    return (
      <SafeAreaView style={styles.screen}>
        <StatusBar style="dark" />
        <WaxBand />
        {/* R4 sizes — the account and admission forms sat OUTSIDE any view
            that yields to the keyboard: on Android the keypad covered the
            fields and the button under them. Same one-mechanism-per-platform
            rule as the shell below (CLAVIER-MARGE): this view's `height` on
            Android, the scroll's own keyboard insets on iOS. */}
        <KeyboardAvoidingView style={styles.content} behavior={Platform.OS === 'ios' ? undefined : 'height'}>
        {acces.kind === 'lecture' ? (
          <View style={styles.accesEcran} />
        ) : acces.kind === 'ouvert' && compte !== null && compte !== undefined ? (
          <EcranRayonsDepart
            rayons={categoriesPresentes(offers)}
            envoi={rayonsDepartEnvoi}
            erreurKey={rayonsDepartErreur}
            onPlusTard={() => {
              setRayonsDepartErreur(null);
              setRayonsDepart(false);
            }}
            onEnregistrer={(cats) => {
              void (async () => {
                setRayonsDepartEnvoi(true);
                setRayonsDepartErreur(null);
                const bearer = await accessCodeStore.read();
                const res = bearer === null || !bearer.startsWith('SPS-') || compteService === null
                  ? ({ ok: false, reason: 'unreachable' } as const)
                  : await compteService.profil(bearer, { categories: cats });
                setRayonsDepartEnvoi(false);
                if (res.ok) {
                  // The local mirror follows the book, exactly as the profile's
                  // « Mes rayons » save does: Opportunités filters on what she
                  // just chose.
                  await adopterCompte({
                    accountId: res.profil.accountId,
                    name: res.profil.name,
                    state: res.profil.state,
                    ...(res.profil.categories !== undefined && res.profil.categories.length > 0
                      ? { categories: res.profil.categories }
                      : {}),
                  });
                  setRayonsDepart(false);
                  return;
                }
                if (res.reason === 'invalide') return finirSession('session.finie');
                // Her picks stay on the screen; the sentence says why nothing
                // was saved, and « Plus tard » stays a real way on.
                setRayonsDepartErreur(
                  res.reason === 'champ_invalide' ? 'compte.champ_invalide'
                  : res.reason === 'trop_vite' ? 'compte.trop_vite'
                  : res.reason === 'trop_essais' ? 'compte.trop_essais'
                  : res.reason === 'coupe' ? 'coupe.texte'
                  : 'compte.reseau',
                );
                if (res.reason === 'coupe') {
                  // Paused FIRST: the pause screen outranks this one at the
                  // door, so no frame of the app shows between the two.
                  await adopterCompte({ ...compte, state: 'paused' });
                  setRayonsDepart(false);
                }
              })();
            }}
          />
        ) : acces.kind === 'coupe' ? (
          // R62 — scrolls: three facts and two buttons in long French on a small phone.
          <ScrollView style={styles.screenScroll} contentContainerStyle={styles.accesDefile}>
            <Text style={styles.accesTitre}>{t('coupe.titre')}</Text>
            <Text style={styles.accesSous}>{t('coupe.texte')}</Text>
            {/* REDESIGN-R4 R62 — what the pause does, as the rule says it (his
                ruling 2026-09-17): no new sale, the sales made before go on,
                nothing is erased. Said, never shown: the app stays closed. */}
            <Card style={styles.profilCarte}>
              <Text style={styles.message}>{t('coupe.nouvelles_ventes')}</Text>
              <Text style={styles.message}>{t('coupe.ventes_avant')}</Text>
              <Text style={styles.message}>{t('coupe.rien_efface')}</Text>
            </Card>
            <PrimaryButton
              label={t(coupeVerif ? 'coupe.verification' : 'coupe.actualiser')}
              disabled={coupeVerif}
              onPress={() => {
                void (async () => {
                  if (compteService === null) return;
                  setCoupeMessageKey(null);
                  setCoupeVerif(true);
                  try {
                    const bearer = await accessCodeStore.read();
                    // No credential to check with: this phone is out (SESSION-VIE-1).
                    if (bearer === null) return finirSession('session.finie');
                    const res = await compteService.session(bearer);
                    if (res.ok) return adopterCompte(res.compte);
                    // RAISON-NOMMEE-1 (F-46) — the check that fails SAYS so: the
                    // book's « no session » ends the session; a dead wire is one
                    // honest sentence under the button, never silence.
                    if (res.reason === 'invalide') return finirSession('session.finie');
                    setCoupeMessageKey(res.reason === 'trop_vite' ? 'compte.trop_vite' : 'compte.reseau');
                  } finally {
                    setCoupeVerif(false);
                  }
                })();
              }}
            />
            {coupeMessageKey !== null && <Text style={styles.accesMessage}>{t(coupeMessageKey)}</Text>}
            {/* R62 → R61 — her way out of a paused phone, asked once. */}
            <SecondaryButton label={t('profil.deconnexion')} onPress={() => setDeconnexionDemandee(true)} />
            <ConfirmDeconnexion
              ouverte={deconnexionDemandee}
              nAttente={envoisR4(attentes).nAttente}
              onConfirmer={() => {
                setDeconnexionDemandee(false);
                void deconnecter();
              }}
              onRester={() => setDeconnexionDemandee(false)}
            />
          </ScrollView>
        ) : acces.kind === 'admission' ? (
          <EcranAdmission
            code={codeSaisi}
            onCode={setCodeSaisi}
            envoi={compteEnvoi}
            erreurKey={compteErreurKey}
            onEntrer={() => {
              void (async () => {
                if (compteService === null || compte === null || compte === undefined) return;
                setCompteEnvoi(true);
                setCompteErreurKey(null);
                const bearer = await accessCodeStore.read();
                const res = bearer === null
                  ? ({ ok: false, reason: 'unreachable' } as const)
                  : await compteService.admission(bearer, codeSaisi.trim());
                // She may have signed out while the code was checked: nothing
                // of hers lands on the phone after her session ended.
                if (sessionFermee.current) return;
                setCompteEnvoi(false);
                if (res.ok) {
                  setCodeSaisi('');
                  // REDESIGN-R4 phase 1 — set BEFORE the adoption opens the door,
                  // so no frame of the shell shows in between: her first-shop
                  // checklist (R07) waits on top of the accueil, and an account
                  // with no rayons is asked first (R06, still at the door).
                  // An account the book says was ALREADY active is not a first
                  // admission (a stale copy on this phone): no new steps for her.
                  if (res.deja !== true) {
                    if (departAElle === null) ecrireDepart({ accountId: compte.accountId, partage: false, masque: false });
                    setStack([START, 'premiere-boutique']);
                    if (compte.categories === undefined || compte.categories.length === 0) setRayonsDepart(true);
                  }
                  await adopterCompte({ ...compte, state: 'active' });
                } else if (res.reason === 'session_finie') {
                  // SESSION-ADMISSION-1 — her session is over: the entrance says
                  // so, and she never asks for a code she does not need.
                  await finirSession('session.finie');
                } else {
                  setCompteErreurKey(
                    res.reason === 'code_refuse' ? 'admission.refuse'
                    : res.reason === 'acces_coupe' ? 'coupe.texte'
                    : res.reason === 'trop_vite' ? 'compte.trop_vite'
                    : 'compte.reseau',
                  );
                  if (res.reason === 'acces_coupe') await adopterCompte({ ...compte, state: 'paused' });
                }
              })();
            }}
            onDeconnexion={() => { void deconnecter(); }}
          />
        ) : (
          <EcranCompte
            service={compteService}
            envoi={compteEnvoi}
            erreurKey={compteErreurKey}
            modeInitial={entreeMode}
            onEnvoi={setCompteEnvoi}
            onErreur={setCompteErreurKey}
            onCompte={(c, session) => { void adopterCompte(c, session); }}
          />
        )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  /**
   * POLICE-MESURE (founder, 2026-08-17, zoomed: the « e » of « vendre » sliced
   * inside a button with room to spare, « gagnez vo » cut on the line above).
   *
   * A SCREEN PAINTED BEFORE ITS FACES LAND MEASURES ITSELF IN THE FALLBACK.
   * `CustomStyleSpan` resolves the typeface lazily through `ReactFontManager`
   * — the same registry `expo-font` writes into when a face finishes loading —
   * but the line widths were already computed, and RN draws a pre-computed
   * Layout clipped to its padding box. Lines measured in the fallback, drawn in
   * the real face: every glyph past the measured width is cut, mid-glyph, at
   * the Text's own right edge. That the trailing « e » goes and the leading
   * « T » stays is the centring offset using the cached width — his screenshot,
   * predicted. The real faces being the wider ones is INFERRED from that
   * direction of overrun, not measured here.
   *
   * It struck the accueil because that is the screen painted inside the loading
   * window; Partager, reached later, measured correctly — an explanation that
   * fits every symptom he reported, and that only his phone can confirm.
   *
   * So the FIRST PAINT waits, bounded (above). What the old law was really
   * protecting is kept: a face that FAILS never holds the app.
   */
  if (!facesPretes && faceErreur === null && !attenteExpiree) return <View style={styles.attentePolices} />;

  return (
    /**
     * OPPORTUNITÉS-BLANC (founder order 2026-08-14, with an Alibaba grid as the
     * reference): « make the background of opportunités screen all white ».
     *
     * THE GROUND MOVES, NOT THE SCREEN'S CONTENTS. The header band, the scroll
     * area, the footer strip and the overscroll are ALL transparent over this
     * root, so tinting the ROOT turns every one of them white together — a
     * per-block background would have left the header on warm paper with a
     * seam across the middle of his screen.
     *
     * WHAT STAYS WARM, NAMED HONESTLY (the comment this replaced said « the
     * whole screen », which was not true and is exactly how a comment becomes
     * a lie): the bottom TAB BAR keeps its own fill in `kit.tsx`, and in a
     * preview build the « aperçu » BANNER keeps its own — and the 8px
     * WOVEN BAND at the very top carries paper slivers inside its weave.
     * All three are opaque chrome with their own backgrounds — this root
     * never reached them. The founder's call, put to him with the build.
     *
     * ONLY THIS TAB, and that is deliberate: `styles.screen` is the ground for
     * all five hubs, so changing it there would have repainted accueil, ma
     * vitrine, cercle and gains — four screens he did not ask about. The
     * bottom tab bar keeps its own warm fill (`kit.tsx`), because it is ONE
     * continuous chrome band across every tab: tinting it here would make it
     * flash warm→white→warm as he moves between hubs.
     *
     * `sharedColour.card` IS the white the design system already owns — the
     * very token the product tiles on this screen are filled with. No colour
     * is typed here: the scan below this file forbids a literal, and rightly.
     */
    <SafeAreaView edges={HUBS.includes(screen) ? BORDS_SANS_BAS : BORDS_TOUS} style={[styles.screen, surOpportunites && styles.screenBlanc]}>
      {/* EXPO-57-1: `backgroundColor` left expo-status-bar at SDK 56 — Android
          is edge-to-edge, so the bar's ground IS this SafeAreaView's own fill
          (`styles.screen` / `screenBlanc`). The SDK-54 restore (WO-4.0d-prep
          ruling ③) is retired with the re-target; OPPORTUNITÉS-BLANC still
          holds because the white ground itself now reaches under the bar. */}
      <StatusBar style="dark" />
      <WaxBand />
      {IS_PREVIEW && (
        <View style={styles.previewBanner}>
          <Text style={styles.previewBannerText}>{t('preview.banner')}</Text>
        </View>
      )}

      {/* CTA-ENTIÈRE (verifier) — the accueil subtitle is GONE, not the hero
          line. This slot is `numberOfLines={1}`, so the 69-character promise
          « Choisissez de beaux produits… » was cut here at every font scale,
          for ever. It now renders ONCE, under « Bonjour », where it wraps and
          can be read whole. */}
      <AppHeader
        title={headerTitle}
        backLabel={`← ${t('nav.retour')}`}
        // R4-SUITE — Personnaliser carries its own named Back, which
        // waits while a save is answered; a second back here closed the whole
        // editor mid-save and lost what she had typed.
        onBack={stack.length > 1 && screen !== 'personnaliser' ? back : undefined}
      />

      {/**
        * CLAVIER-MARGE (founder, 2026-08-15) — « When I tap to add the number the
        * keypad is hiding the section ». The numeric keypad covered « Prix de
        * base / Vous ajoutez / Prix cliente » — the three rows the figure she is
        * typing is FOR, so she typed blind into the one card whose job is to show
        * her the arithmetic.
        *
        * NOTHING IN THIS APP YIELDED TO THE KEYBOARD: no KeyboardAvoidingView
        * anywhere, and — bar `EcranCompte`, which already had
        * `keyboardShouldPersistTaps` — no scroll surface that let a tap through
        * while the keypad was up. Expo SDK 54 draws Android edge-to-edge and iOS
        * never resized for the IME either, so the keypad simply sat on whatever
        * was underneath it.
        *
        * ONE MECHANISM PER PLATFORM, deliberately not two. Android gets this
        * view's `height` behaviour; iOS gets `automaticallyAdjustKeyboardInsets`
        * on the scroll surfaces themselves, which insets by the keypad AND brings
        * the FOCUSED field into view — the right tool for a field sitting in the
        * middle of a card rather than at the end of a scroll. Doing both on iOS
        * would count the keyboard's height twice.
        */}
      <KeyboardAvoidingView
        style={styles.content}
        behavior={Platform.OS === 'ios' ? undefined : 'height'}
      >
      <ScreenTransition screenKey={screen}>
      <View style={styles.content}>
        {screen === 'accueil' && (
          <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
            {/* REDESIGN-R4 R08 / R09 — the greeting names HER, from the name
                she typed on her account (never a borrowed one; none typed,
                plain « Bonjour »). The first day (R08: no product in her shop
                and no sale yet) says what to do first instead of showing an
                empty money card. */}
            <Text style={styles.greeting}>
              {premierJour ? t('accueil.premier_titre') : nomSalut !== '' ? tf('accueil.bonjour_nom', { nom: nomSalut }) : t('accueil.bonjour')}
            </Text>
            <Text style={styles.homeTagline}>{t(premierJour ? 'accueil.premier_sous' : 'accueil.sous_titre')}</Text>

            {/* EN-LIGNE-1 — her shop is CLOSED to buyers while it is not en
                ligne: the accueil says so first, with the one way back. */}
            {enLigne === false && liveStorefront !== null && liveStorefront !== undefined ? (
              <Card style={styles.ledgerSilence}>
                <Text style={styles.cardTitle}>{t('accueil.hors_ligne_titre')}</Text>
                <Text style={styles.ledgerCardSub}>{t('accueil.hors_ligne_corps')}</Text>
                <SecondaryButton label={t('accueil.hors_ligne_action')} onPress={() => { void remettreEnLigne(); }} />
              </Card>
            ) : null}

            {premierJour ? (
              <>
                {/* R08 — her shop to prepare: the one primary action opens her
                    first-shop list (R07), which gates nothing. */}
                <Card style={styles.accueilCarte}>
                  <Text style={styles.cardTitle}>{t('accueil.preparer_titre')}</Text>
                  {liveStorefront === null ? (
                    <Text style={styles.ledgerCardSub}>{t('accueil.boutique_a_creer')}</Text>
                  ) : (
                    <Text style={styles.ledgerCardSub}>{tf('accueil.boutique_vide', { nom: liveStorefront?.name ?? '' })}</Text>
                  )}
                  <PrimaryButton label={t('accueil.preparer')} onPress={() => go('premiere-boutique')} />
                </Card>
                <Card style={styles.accueilCarte}>
                  <Text style={styles.cardTitle}>{t('accueil.premiers_produits')}</Text>
                  <Text style={styles.ledgerCardSub}>{t('accueil.premiers_produits_texte')}</Text>
                  <SecondaryButton label={t('accueil.explorer')} onPress={() => go('opportunites')} />
                </Card>
                <Card style={styles.accueilCarte}>
                  <Text style={styles.cardTitle}>{t('accueil.comment_titre')}</Text>
                  {(['accueil.comment_1', 'accueil.comment_2', 'accueil.comment_3'] as const).map((k) => (
                    <Text key={k} style={styles.ledgerCardSub}>{t(k)}</Text>
                  ))}
                </Card>
              </>
            ) : (
              <>
                {/* R09 — her shop first: its real name, its real state, and
                    « Partager ma boutique » with no product to pick. While the
                    read is in flight the card waits; a shop that is closed has
                    no share button (the card above brings it back first). */}
                {liveStorefront !== undefined ? (
                  <Card style={styles.accueilCarte}>
                    {liveStorefront !== null ? (
                      <>
                        <Text style={styles.cardTitle} numberOfLines={2}>{liveStorefront.name}</Text>
                        <View style={styles.homeSubRow}>
                          {enLigne === true ? <MarqueEnLigne /> : null}
                          {liveStorefront.zone !== '' ? (
                            <Text style={styles.homeSubZone} numberOfLines={1}>{liveStorefront.zone}</Text>
                          ) : null}
                        </View>
                        {liveShop !== null && liveShop !== undefined && enLigne !== false ? (
                          <PrimaryButton label={t('accueil.partager_boutique')} onPress={() => { void partagerBoutiqueAccueil(); }} />
                        ) : null}
                        {repliPartage !== null ? <RepliPartage lien={repliPartage} /> : null}
                      </>
                    ) : (
                      <Text style={styles.ledgerCardSub}>{t('accueil.sans_boutique')}</Text>
                    )}
                  </Card>
                ) : null}
                {/* REDESIGN-R4 phase 1 — R07 is resumable: while her first-shop
                    list has a step left and she has not hidden it, the accueil
                    offers it back. Secondary weight. Only for an account admitted
                    on this phone. Under the closed-shop card, which the accueil
                    says first. */}
                {departAElle !== null && !departAElle.masque && suiteDepart !== null ? (
                  <Card>
                    <Text style={styles.cardTitle}>{t('depart.titre')}</Text>
                    <Text style={styles.profilAide}>{tf('depart.carte_compte', { n: String(etapesFaites(etapesDepart)) })}</Text>
                    <SecondaryButton label={t('depart.reprendre')} onPress={() => go('premiere-boutique')} />
                    <GhostButton label={t('depart.masquer')} onPress={() => ecrireDepart({ ...departAElle, masque: true })} />
                  </Card>
                ) : null}

                {/* R10 — a refresh she asked for that did not answer: the
                    figures below are the last ones read, said with their time,
                    never replaced by a zero or a blank. Said only while those
                    figures ARE on screen (her ladder), never over a sentence. */}
                {luAccueil !== null && ventesReelles.actualisation === 'echec' ? (
                  <View style={styles.departNote}>
                    <Text style={styles.departNoteTexte}>{t('accueil.manque_titre')}</Text>
                    <Text style={styles.ledgerCardSub}>
                      {luAccueil.jour === null
                        ? tf('accueil.manque_texte', { heure: luAccueil.heure })
                        : tf('accueil.manque_texte_le', { jour: luAccueil.jour, heure: luAccueil.heure })}
                    </Text>
                  </View>
                ) : null}

                {/* ACCUEIL-HONESTY-1 — HER sales, or the feed's own honest
                    sentence; the same net-first row « Mes ventes » paints. */}
                <Card style={styles.accueilCarte}>
                  <Text style={styles.cardTitle}>{t('accueil.ventes_suivre')}</Text>
                  {accueil.apercuEtatKey !== undefined ? (
                    <>
                      <Text style={styles.ledgerCardSub}>{t(accueil.apercuEtatKey)}</Text>
                      {accueil.apercuHintKey !== undefined ? <Text style={styles.ledgerCardSub}>{t(accueil.apercuHintKey)}</Text> : null}
                    </>
                  ) : (
                    accueil.apercu.map((ligne) => (
                      <Pressable key={ligne.orderId} style={({ pressed }) => [styles.homeSaleRow, pressed && styles.pressed]} onPress={() => go('ventes')} accessibilityRole="button">
                        <View style={styles.artTile}>
                          <View style={styles.artTileStripe} />
                        </View>
                        <View style={styles.homeSaleBody}>
                          {/* R4 sizes — no line cap: at a large text size the
                              cap cut her net to « Net : 125 0… ». It wraps. */}
                          <Text style={styles.homeSaleTitle}>
                            {tf('ventes.net_ligne', { amount: formatFcfa(ligne.netFcfa) })}
                          </Text>
                          <StatusChip tone="ink" label={t(ligne.etatKey)} />
                        </View>
                      </Pressable>
                    ))
                  )}
                  <GhostButton label={t('accueil.toutes_ventes')} onPress={() => go('ventes')} />
                </Card>

                {/* R09 — her gains are a supporting fact under her sales: each
                    state named, from her REAL ladder (accueil-model.ts), never
                    one running total; no honest number ⇒ the sentence. */}
                <Card style={styles.accueilCarte}>
                  <Text style={styles.cardTitle}>{t('accueil.gains_titre')}</Text>
                  {accueil.gains.kind === 'chiffres' ? (
                    accueil.gains.cartes.map((c) => (
                      <View key={c.etat} style={styles.accueilGainRang}>
                        <View style={styles.homeSaleBody}>
                          <Text style={styles.accueilGainLibelle}>{t(c.libelleKey)}</Text>
                          <Text style={styles.ledgerCardSub}>
                            {c.compteN === undefined ? t(c.compteKey) : tf(c.compteKey, { n: c.compteN })}
                          </Text>
                        </View>
                        <Text style={styles.accueilGainMontant}>{formatFcfa(c.netFcfa)}</Text>
                      </View>
                    ))
                  ) : (
                    <>
                      <Text style={styles.accueilGainLibelle}>{t(accueil.gains.titreKey)}</Text>
                      <Text style={styles.ledgerCardSub}>{t(accueil.gains.texteKey)}</Text>
                    </>
                  )}
                  {accueil.gains.kind === 'chiffres' && accueil.gainsNotes !== undefined
                    ? accueil.gainsNotes.map((n) => (
                        <Text key={n.key} style={styles.ledgerCardSub}>{n.params === undefined ? t(n.key) : tf(n.key, n.params)}</Text>
                      ))
                    : null}
                  {luAccueil !== null && ventesReelles.actualisation !== 'echec' ? (
                    <Text style={styles.profilAide}>
                      {luAccueil.jour === null
                        ? tf('accueil.lu_a', { heure: luAccueil.heure })
                        : tf('accueil.lu_le', { jour: luAccueil.jour, heure: luAccueil.heure })}
                    </Text>
                  ) : null}
                </Card>

                {/* R10 — her own refresh (the pack's principal task for this
                    state): once her sales have been read, or when the first
                    read was lost to the network. After a good read it is quiet
                    and keeps what she sees if it fails. A refused session or a
                    phone with no session goes through the session road. */}
                {ventesReelles.actualisation === 'en_cours' ? (
                  <Text style={styles.noteLine}>{t('accueil.actualisation')}</Text>
                ) : ventesReelles.luA !== null || ventesReelles.gains.kind === 'hors_ligne' ? (
                  <GhostButton label={t('accueil.actualiser')} onPress={() => { void ventesReelles.actualiser(); }} />
                ) : null}

                <SecondaryButton label={t('accueil.explorer')} onPress={() => go('opportunites')} />
              </>
            )}
          </ScrollView>
        )}

        {screen === 'opportunites' && (
          /**
           * RESELLER-UX-5 — THE STAGGERED GRID (founder correction 2026-08-03:
           * « on the reference the products card are NOT aligned horizontally at
           * the same level, make opportunité the same thing as well »).
           *
           * WHAT THIS REPLACES, and why the replacement had to be structural:
           * this was a `FlatList numColumns={2}`, which lays out in ROWS — every
           * row is a flex row whose children stretch to the tallest, so the two
           * cards on a line ALWAYS started and ended together. No styling could
           * stagger that; rows are what FlatList's multi-column mode is.
           *
           * So the two columns now FLOW INDEPENDENTLY: each is its own stack, a
           * card sits directly under the card above it, and the columns drift
           * out of step exactly as his reference does.
           *
           * THE SPLIT IS ALTERNATING INDEX — evens left, odds right. Pure,
           * stable, and identical on every render (Loi 5: nothing ranked,
           * nothing measured, nothing clever). A shortest-column heuristic would
           * pack tighter and would also mean the same catalogue could land in a
           * different order on two phones, which is not a trade worth making.
           *
           * THE GHOST SPACER IS GONE, and its absence is the point: it existed
           * because an odd count left a lone tile stretching across a ROW. There
           * are no rows now — an odd count simply ends one column one card
           * earlier, which is what a staggered grid is supposed to look like.
           *
           * VIRTUALISATION, STATED HONESTLY: `ScrollView` renders every card,
           * where `FlatList` windowed them. That is the cost of independent
           * columns without a masonry dependency, and it is acceptable HERE and
           * NOW because this feed is one founder's catalogue — tens of products.
           * It is not acceptable at hundreds. THE THRESHOLD IS NAMED so it is a
           * decision and not a surprise: past ~100 offers this needs a windowed
           * masonry, and the first sign will be a slow first paint on a 1GB
           * Android, not a crash.
           */
          <ScrollView
            style={styles.screenScroll}
            // RESELLER-UX-4 — its OWN container, deliberately not the shared
            // `scrollList`: three other screens use that one, and widening them
            // all to serve this order would be a change he did not ask for.
            contentContainerStyle={styles.oppGrid}
            showsVerticalScrollIndicator={false}
            // R11 — with her search keypad up, a tap on a tile or « Filtres »
            // acts at once instead of only closing the keypad (CLAVIER family).
            keyboardShouldPersistTaps="handled"
            // OPPORTUNITES-LEGER-1 — the viewport, so the grid knows which clip is in view.
            onLayout={(e) => { fenetreOpp.current = { ...fenetreOpp.current, h: e.nativeEvent.layout.height }; recalculerClipActif(); }}
            onScroll={(e) => { fenetreOpp.current = { ...fenetreOpp.current, y: e.nativeEvent.contentOffset.y }; recalculerClipActif(); }}
            scrollEventThrottle={100}
            contentOffset={departOpp}
          >
            {/* Frame L113–114 — the big screen title (Bricolage 800/28) lands
                in-content; the net-first selling subtitle sits under it. */}
            <View style={styles.oppHead}>
              <Text style={styles.screenTitle}>{t('opportunites.title')}</Text>
              <Text style={styles.oppSub}>{t('opportunites.sous_titre')}</Text>
            </View>
            {/* REDESIGN-R4 R11 — her search and the « Filtres » sheet. The
                search looks only inside the products already read (the empty
                answer says so); nothing is asked of the service and nothing is
                ranked. Shown once there is something to search. */}
            {offresPourElle.length > 0 && (
              <View style={styles.oppOutils}>
                <TextInput
                  style={[styles.champInput, styles.oppRecherche]}
                  value={rechercheOpp}
                  onChangeText={setRechercheOpp}
                  placeholder={t('opportunites.recherche')}
                  accessibilityLabel={t('opportunites.recherche')}
                  returnKeyType="search"
                />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setFiltresOuverts(true)}
                  style={({ pressed }) => [styles.oppChip, nFiltres > 0 && styles.oppChipOn, pressed && styles.pressed]}
                >
                  <Text style={[styles.oppChipText, nFiltres > 0 && styles.oppChipTextOn]}>
                    {nFiltres > 0 ? tf('opportunites.filtres_n', { n: String(nFiltres) }) : t('opportunites.filtres')}
                  </Text>
                </Pressable>
              </View>
            )}
            {/* R11 — a refresh that failed over a list she has: the list stays,
                and it says it is the one read earlier. */}
            {offresPerimees && offresPourElle.length > 0 && (
              <Card style={styles.accueilCarte}>
                <Text style={styles.message}>{t('opportunites.perimees')}</Text>
                <GhostButton label={t('opportunites.relire')} onPress={relireOffres} />
              </Card>
            )}
            {/* CATEGORIES-OPPORTUNITES-1 (founder, 2026-08-23) → RAYONS-CHIPS-
                CHOISIS-1 (2026-09-16) — the rayons row: « Tout » + one chip per
                rayon SHE chose (her book's order), or, with no choice made, per
                category PRESENT in the live feed. Nothing to show ⇒ no row at
                all — an empty filter bar would be furniture. The chips scroll
                horizontally; the grid below re-renders filtered in place. */}
            {categoriesOpp.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.oppFiltres}
                contentContainerStyle={styles.oppFiltresRow}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: catActive === null }}
                  onPress={() => setCatFiltre(null)}
                  style={[styles.oppChip, catActive === null && styles.oppChipOn]}
                >
                  <Text style={[styles.oppChipText, catActive === null && styles.oppChipTextOn]}>{t('opportunites.filtre_tout')}</Text>
                </Pressable>
                {categoriesOpp.map((c) => (
                  <Pressable
                    key={c}
                    accessibilityRole="button"
                    accessibilityState={{ selected: catActive === c }}
                    onPress={() => setCatFiltre(catActive === c ? null : c)}
                    style={[styles.oppChip, catActive === c && styles.oppChipOn]}
                  >
                    <Text style={[styles.oppChipText, catActive === c && styles.oppChipTextOn]}>{labelCategorie(c)}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
            {/* REDESIGN-R4 R13 — THE EMPTY STATES SAY WHICH EMPTY THIS IS, each
                with the one act that helps: still reading; could not read (and
                « Réessayer »); nothing published for anyone; nothing in HER
                rayons (« Modifier mes rayons »); nothing in the chosen rayon
                (« Voir tous les produits »); nothing with her filters, or for her
                search (each with its own way back). A failed read is never told
                as « no products » — the R10 rule. The WHY of a failure stays
                operator-facing on the service's diagnostic. */}
            {feed === undefined ? (
              <Text style={styles.noteLine}>{t('opportunites.chargement')}</Text>
            ) : offresPourElle.length === 0 ? (
              feed.status === 'unavailable' ? (
                <>
                  <EmptyState
                    glyph={<IconProduits size={dimension.iconSizePx.emptyState} color={sharedColour.sub} />}
                    title={t('opportunites.illisible')}
                    hint={t('opportunites.illisible_aide')}
                  />
                  <SecondaryButton label={t('opportunites.relire')} onPress={relireOffres} />
                </>
              ) : offers.length > 0 ? (
                <>
                  <EmptyState
                    glyph={<IconProduits size={dimension.iconSizePx.emptyState} color={sharedColour.sub} />}
                    title={t('opportunites.rayons_vides')}
                    hint={t('opportunites.rayons_vides_aide')}
                  />
                  <SecondaryButton label={t('opportunites.modifier_rayons')} onPress={() => go('profil-rayons')} />
                </>
              ) : (
                <EmptyState
                  glyph={<IconProduits size={dimension.iconSizePx.emptyState} color={sharedColour.sub} />}
                  title={t('opportunites.vide')}
                  hint=""
                />
              )
            ) : catActive !== null && offresFiltrees.length === 0 ? (
              /* RAYONS-CHIPS-CHOISIS-1 — a chosen rayon with no product on the
                 feed today: its chip stays, and the grid says so by name,
                 never a blank under a chip she can press. */
              <>
                <EmptyState
                  glyph={<IconProduits size={dimension.iconSizePx.emptyState} color={sharedColour.sub} />}
                  title={tf('opportunites.rayon_vide', { rayon: labelCategorie(catActive) })}
                  hint={t('opportunites.rayon_vide_aide')}
                />
                <SecondaryButton label={t('opportunites.voir_tout')} onPress={() => setCatFiltre(null)} />
                <GhostButton label={t('opportunites.modifier_rayons')} onPress={() => go('profil-rayons')} />
              </>
            ) : offresAffichees.length === 0 ? (
              rechercheOpp.trim() !== '' ? (
                <>
                  <EmptyState
                    glyph={<IconProduits size={dimension.iconSizePx.emptyState} color={sharedColour.sub} />}
                    title={tf('opportunites.recherche_vide', { q: rechercheOpp.trim() })}
                    hint={t(nFiltres > 0 ? 'opportunites.recherche_aide_filtres' : 'opportunites.recherche_aide')}
                  />
                  <SecondaryButton label={t('opportunites.recherche_effacer')} onPress={() => setRechercheOpp('')} />
                  {/* A filter can be what hides the match: its own way back too (verifier minor). */}
                  {nFiltres > 0 && <GhostButton label={t('filtres.reinitialiser')} onPress={() => setFiltresOpp(FILTRES_AUCUNS)} />}
                </>
              ) : (
                <>
                  <EmptyState
                    glyph={<IconProduits size={dimension.iconSizePx.emptyState} color={sharedColour.sub} />}
                    title={t('opportunites.filtres_vides')}
                    hint=""
                  />
                  <SecondaryButton label={t('filtres.reinitialiser')} onPress={() => setFiltresOpp(FILTRES_AUCUNS)} />
                </>
              )
            ) : (
              <View style={styles.oppColumns} onLayout={(e) => { grilleY.current = e.nativeEvent.layout.y; recalculerClipActif(); }}>
                {([0, 1] as const).map((col) => (
                  <View key={col} style={styles.oppColumn}>
                    {offresAffichees.filter((_, i) => i % 2 === col).map((item) => (
                      <OppTile
                        key={item.productVersionId}
                        item={item}
                        net={viewOfOffer(item).net}
                        deja={dejaDansVitrine(item.productVersionId)}
                        attente={ajoutsEnAttente.has(item.productVersionId)}
                        actif={clipActif === item.productVersionId}
                        onOuvrir={ouvrirFiche}
                        onMesure={mesurerTuile}
                      />
                    ))}
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
        )}

        {/* FICHE (frame 03 / HANDOFF §4 L72, RE-SCOPED add-only per founder redirect):
            art héro 170 · titre 24 · identity note · protections chips · sticky CTA
            « Ajouter à ma vitrine ». REDESIGN-R4 R14 (founder card « Keep her
            gain first »): her net first, « Gagnez ≈ {net} net », then the labelled
            lines under it and the R16 sheet for the amount she adds (net-first;
            gross never shown). Diaspora/PackLab special cards are gated (Law #8) —
            omitted pending an explicit override. */}
        {/* BROWSE-SUPPLY-1 — the fiche now opens from a LIVE offer, because
            Opportunités is live and a tap that led nowhere would be a dead end. The
            layout is unchanged; only its source is. `ficheId` is now a
            productVersionId (canon), never a seed id.
            NAMED BOUNDARY, NOT FIXED HERE: « Ajouter à ma vitrine » still writes into
            `vitrineCol`, whose grid reads the DEMO world — so adding a live offer
            would not appear on Ma Vitrine. That is the LISTING half (the next slice),
            and until it lands the CTA is disabled with the honest reason rather than
            silently succeeding — the fabricated-success shape refused everywhere else. */}
        {screen === 'fiche' && ficheOffer !== undefined &&
          ((opp: Offer) => {
            // (`const already = false` lived here — a hardcoded « not already
            // added » flag nobody read, inside the very block whose subject is
            // now already-added. `dejaDansVitrine` answers that question for
            // real; a dead one beside it would only mislead. Verifier minor.)
            // REDESIGN-R4 R17 — an add the service just CONFIRMED counts as in
            // her vitrine at once, before her shop's re-read lands.
            const ajouteIci =
              issueAjout !== null && issueAjout.pid === opp.productVersionId && !ajoutsEnAttente.has(opp.productVersionId);
            const dansVitrine = ajouteIci || dejaDansVitrine(opp.productVersionId);
            return (
              <ScrollView
              style={styles.screenScroll}
              contentContainerStyle={styles.scrollBody}
              showsVerticalScrollIndicator={false}
            >
                {/* the vérifié badge language (§4 L72 tier pill) */}
                <View style={styles.ficheTierRow}>
                  <StatusChip tone="ok" label={t('fiche.tier')} />
                </View>
                {/* RESELLER-UX-3 — the PRODUCT-PAGE héro (founder reference): a
                    SQUARE cover photograph (the frame shape that barely trims),
                    the thumbnail strip under it switching the héro, and a tap on
                    the héro opening the gallery ON that capture. Sans photo, the
                    duotone banner and no affordance. */}
                {/* VIDEO-FICHE-1 (founder-found, 2026-08-05: « The product video is
                    not playing in this screen »). The clip played on the opportunités
                    GRID and on Ma Vitrine, but this page — the one she actually reads
                    before deciding — rendered a bare <Image>. It was simply never
                    wired; ProductClip has always taken both and needs no branch.

                    THE CLIP RIDES THE COVER ONLY, and that is the whole rule. There is
                    ONE clip per product and it is not one of the captures, so it
                    belongs on the capture the grid also shows — index 0. Tapping
                    thumbnail 3 is an explicit request to look at THAT photograph, and a
                    video covering it (ProductClip fills over the photo) would make her
                    own tap look broken. Back on the first thumbnail, the clip returns. */}
                {opp.assetRefs.length > 0 || (opp.videoRef !== undefined && opp.videoRef !== '') ? (
                  <>
                    <Pressable
                      style={({ pressed }) => [styles.ficheHero, pressed && styles.pressed]}
                      onPress={() => {
                        // NEVER A DEAD TAP: a clip-only product has no gallery to open,
                        // so the press does nothing and says so by doing nothing —
                        // rather than opening an empty viewer.
                        if (opp.assetRefs.length === 0) return;
                        setGallery({ name: opp.productName, refs: opp.assetRefs, startAt: ficheHeroIdx });
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={t('galerie.ouvrir')}
                    >
                      <ProductClip
                        videoRef={ficheHeroIdx === 0 ? opp.videoRef : undefined}
                        photoUri={opp.assetRefs[Math.min(ficheHeroIdx, opp.assetRefs.length - 1)]}
                        style={styles.artPhoto}
                      />
                    </Pressable>
                    {opp.assetRefs.length > 1 && (
                      <View style={styles.thumbRow}>
                        {opp.assetRefs.map((ref, i) => (
                          <Pressable
                            key={`${i}-${ref}`}
                            style={[styles.thumb, i === Math.min(ficheHeroIdx, opp.assetRefs.length - 1) && styles.thumbOn]}
                            onPress={() => setFicheHeroIdx(i)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: i === Math.min(ficheHeroIdx, opp.assetRefs.length - 1) }}
                            accessibilityLabel={t('galerie.ouvrir')}
                          >
                            {/* VIGNETTE — the 52 px strip asks for the SMALL copy.
                                The hero above it does NOT: it renders at full card
                                width, where 320 px would look soft. And the SELECTED
                                thumbnail asks for nothing either — it is the same
                                photograph the hero is already showing, and a second
                                uri for it would fetch that file twice. */}
                            <Image
                              source={{ uri: vignetteSaufHero(ref, i, Math.min(ficheHeroIdx, opp.assetRefs.length - 1)) }}
                              style={styles.artPhoto}
                              resizeMode="cover"
                            />
                          </Pressable>
                        ))}
                      </View>
                    )}
                  </>
                ) : (
                  <View style={styles.ficheHero}>
                    <View style={styles.artTileStripe} />
                    <Text style={styles.ficheHeroGlyph}>{opp.productName.slice(0, 1)}</Text>
                  </View>
                )}
                {/* titre 24 + identity note — the vendor stays hidden */}
                <Text style={styles.ficheTitle}>{opp.productName}</Text>
                <Text style={styles.ficheIdentity}>{t('fiche.identity_note')}</Text>
                {/* REDESIGN-R4 R15 — the photographs, named as an action beside
                    the cover tap (a tap on a picture is not a door everyone sees). */}
                {opp.assetRefs.length > 0 && (
                  <GhostButton
                    label={t('galerie.ouvrir')}
                    onPress={() => setGallery({ name: opp.productName, refs: opp.assetRefs, startAt: ficheHeroIdx })}
                  />
                )}
                {/* RESELLER-UX-1 item 2 — THE MONEY, STRUCTURED (founder walk: base
                    price visible, less confusing). NET FIRST — her gain stays the
                    loudest figure on the screen (SP-I04/I12; gross never shown) —
                    then REDESIGN-R4 R14's card « Votre offre » with the four lines
                    she reasons over, each named: Prix de base, Commission incluse,
                    Vous ajoutez, Prix cliente hors livraison. The amount she adds
                    is changed in its own sheet (R16), not typed on this page. */}
                {/* THE ESTIMATE AND THE MARGE ROWS ARE A QUOTE FOR ADDING — they
                    belong to a product she has NOT added yet, and on a product she
                    HAS they would be a claim about a live listing this app cannot
                    make (verifier BLOCKER).

                    Every one of these figures comes from `markups[pid] ??
                    defaultMarkup(cap)` — REACT STATE, which dies with the session —
                    while the signed marge lives in the listing and is never read
                    back. Session 1 she types 2 000 and publishes: the service signs
                    a cliente price of 12 000. Session 2, same fiche: the app has
                    forgotten, renders the default 0, and would print « Prix cliente
                    10 000 » and a net a third of the truth — DIRECTLY UNDER a
                    sentence asserting the listing exists. Law 1, « every quote
                    reconciling to the franc », and the trust test both fail there.

                    So on an added product the fiche states the ONE figure it can
                    vouch for — the base price — and sends her to Ma Vitrine for her
                    own terms. Silence beats a confident wrong number.

                    (The real remedy is to READ her signed marge: the service already
                    exposes `GET /listings/by-pid/{sfId}/{pid}` behind the key this
                    app holds. That is a port this slice did not add — journalled,
                    and it belongs with the founder's re-price decision.) */}
                {/* THE NOT-ADDED BRANCH IS WRITTEN FIRST, and that is load-bearing:
                    `publish-listing.test.ts` pins SP-I04 by SOURCE ORDER over the
                    fiche region — « gagnez » must precede « prix de base » must
                    precede « prix cliente ». Putting the déjà card first moved a
                    `prix_base` above `gagnez` and turned that pin red. The pin was
                    right and the layout was wrong way round; net stays first. */}
                {/* REDESIGN-R4 R14 — « Votre offre »: her gain stays the first and
                    loudest figure (founder card 2026-12-14 « Keep her gain first »),
                    then every line of the price NAMED — the base, the commission
                    already inside it, her marge, the price the cliente pays before
                    delivery — and the plain word that the gain is an estimate, not
                    money received. Her marge changes in its own sheet (R16), so no
                    half-typed figure can ride an add. */}
                {!dansVitrine ? (
                  <>
                    <Text style={styles.ficheGagnez}>{tf('opportunity.gagnez', { amount: formatFcfa(viewOfOffer(opp).net) })}</Text>
                    {/* R19 — terms that moved under her tap, said under her gain
                        (her card « Keep her gain first »: no figure above it,
                        before/now included) and above the new lines, with the
                        amount she adds kept and the way back. */}
                    {ficheChangee !== null && ficheChangee.pid === opp.productVersionId && (
                      <Card style={styles.accueilCarte}>
                        <Text style={styles.cardTitle}>{t('fiche.change_titre')}</Text>
                        {ficheChangee.c.base !== undefined && (
                          <Text style={styles.message}>
                            {tf('fiche.change_base', { avant: formatFcfa(ficheChangee.c.base.avant), apres: formatFcfa(ficheChangee.c.base.apres) })}
                          </Text>
                        )}
                        {ficheChangee.c.commission !== undefined && (
                          <Text style={styles.message}>
                            {tf('fiche.change_commission', { avant: formatFcfa(ficheChangee.c.commission.avant), apres: formatFcfa(ficheChangee.c.commission.apres) })}
                          </Text>
                        )}
                        {ficheChangee.c.epuise === true && <Text style={styles.message}>{t('fiche.change_epuise')}</Text>}
                        <Text style={styles.noteLine}>{tf('fiche.change_choix', { amount: formatFcfa(viewOfOffer(opp).markup) })}</Text>
                        {viewOfOffer(opp).markup > viewOfOffer(opp).cap && (
                          <Text style={styles.noteLine}>{t('fiche.change_plafond')}</Text>
                        )}
                        <GhostButton label={t('fiche.retour_produits')} onPress={back} />
                      </Card>
                    )}
                    <Card style={styles.ficheMoneyCard}>
                      <Text style={styles.cardTitle}>{t('fiche.offre_titre')}</Text>
                      <View style={styles.ficheLigne}>
                        <Text style={styles.ficheLigneLibelle}>{t('fiche.prix_base')}</Text>
                        <Text style={styles.ficheLigneMontant}>{formatFcfa(opp.basePrice)}</Text>
                      </View>
                      <View style={styles.ficheLigne}>
                        <Text style={styles.ficheLigneLibelle}>{t('fiche.commission')}</Text>
                        <Text style={styles.ficheLigneMontant}>{formatFcfa(opp.resellerCommission)}</Text>
                      </View>
                      <View style={styles.ficheLigne}>
                        <Text style={styles.ficheLigneLibelle}>{t('fiche.marge_titre')}</Text>
                        <Text style={styles.ficheLigneMontant}>{formatFcfa(viewOfOffer(opp).markup)}</Text>
                      </View>
                      <View style={styles.ficheLigne}>
                        <Text style={styles.ficheLigneLibelle}>{t('fiche.prix_cliente_hl')}</Text>
                        <Text style={styles.ficheLigneMontant}>{formatFcfa(viewOfOffer(opp).client)}</Text>
                      </View>
                      {/* Asleep while an add is on its way: the amount that add
                          carries is the one on screen now, and a change typed
                          meanwhile would not ride it (verifier minor). */}
                      <SecondaryButton label={t('fiche.modifier_marge')} disabled={publishing} onPress={() => setMargeOuverte(true)} />
                    </Card>
                    <Text style={styles.noteLine}>{t('fiche.gain_note')}</Text>
                    {/* R16 — the marge sheet, for THIS product. Applying writes
                        the same per-product marge the vitrine card writes. */}
                    <FeuilleMarge
                      ouverte={margeOuverte ? { nom: opp.productName, base: opp.basePrice, commission: opp.resellerCommission, marge: viewOfOffer(opp).markup } : null}
                      onAppliquer={(m) => {
                        setMarkups((prev) => ({ ...prev, [opp.productVersionId]: m }));
                        setMargeOuverte(false);
                      }}
                      onAnnuler={() => setMargeOuverte(false)}
                    />
                  </>
                ) : (
                  <Card style={styles.ficheMoneyCard}>
                    <View style={styles.margeHeadRow}>
                      <Overline>{t('fiche.prix_base')}</Overline>
                      <Text style={styles.margeAmount}>{formatFcfa(opp.basePrice)}</Text>
                    </View>
                  </Card>
                )}
                {/* protections chips — the trust affordances */}
                <View style={styles.ficheChips}>
                  <StatusChip tone="muted" label={t('fiche.chip_inspection')} />
                  <StatusChip tone="muted" label={t('fiche.chip_refus')} />
                </View>
                {/* DÉJÀ-DANS-MA-VITRINE — the fiche of a product she already has
                    offers the way IN, never a second add. REDESIGN-R4 R17/R18
                    (founder card 2026-12-14) — and right after her add it says
                    what happened, on this page: « Produit ajouté » for a write
                    the service confirmed (her vitrine, or share it now), or
                    « Ajout en attente » for one kept on her phone (not in her
                    shop yet, leaving by itself). One primary action each, and
                    one that can succeed. */}
                {dansVitrine ? (
                  ajouteIci && issueAjout !== null ? (
                    <Card style={styles.accueilCarte}>
                      <View style={styles.ficheIssueTete}>
                        <IconCoche size={dimension.iconSizePx.badge} color={sharedColour.okFg} />
                        <Text style={styles.cardTitle}>{t(issueAjout.titre)}</Text>
                      </View>
                      <Text style={styles.message}>{t(issueAjout.phrase)}</Text>
                      <PrimaryButton label={t('fiche.cta_voir')} onPress={() => toHub('vitrine')} />
                      <SecondaryButton label={t('fiche.partager_produit')} onPress={() => partagerDepuisCarte(opp.productVersionId)} />
                    </Card>
                  ) : ajoutsEnAttente.has(opp.productVersionId) ? (
                    <Card style={styles.accueilCarte}>
                      <Text style={styles.cardTitle}>{t('fiche.attente_titre')}</Text>
                      <View style={styles.ficheEncart}>
                        <Text style={styles.ficheEncartTexte}>{t('fiche.attente')}</Text>
                      </View>
                      <View style={styles.ficheLigne}>
                        <Text style={styles.ficheLigneLibelle}>{t('fiche.ligne_produit')}</Text>
                        <Text style={styles.ficheLigneMontant} numberOfLines={2}>{opp.productName}</Text>
                      </View>
                      <View style={styles.ficheLigne}>
                        <Text style={styles.ficheLigneLibelle}>{t('fiche.ligne_etat')}</Text>
                        <Text style={styles.ficheLigneMontant}>{t('fiche.etat_attente')}</Text>
                      </View>
                      {liveStorefront !== null && liveStorefront !== undefined && liveStorefront.name.trim() !== '' && (
                        <View style={styles.ficheLigne}>
                          <Text style={styles.ficheLigneLibelle}>{t('fiche.ligne_boutique')}</Text>
                          <Text style={styles.ficheLigneMontant} numberOfLines={2}>{liveStorefront.name}</Text>
                        </View>
                      )}
                      <PrimaryButton label={t('fiche.cta_voir')} onPress={() => toHub('vitrine')} />
                      <GhostButton label={t('fiche.continuer')} onPress={back} />
                    </Card>
                  ) : (
                    <>
                      <Text style={styles.noteLine}>{t('fiche.deja')}</Text>
                      <PrimaryButton label={t('fiche.cta_voir')} onPress={() => toHub('vitrine')} />
                    </>
                  )
                ) : (
                  <>
                    <PrimaryButton
                      label={t('fiche.cta')}
                      // ONE HONEST GATE (RESELLER-UX-2, founder walk item 2 — « the
                      // button was dead on arrival »): no seam ⇒ no write is possible,
                      // so the button must not pretend. The old second gate (slider
                      // untouched) is retired WITH its reason: the default it guarded
                      // against is now 0, so an on-arrival publish signs the lowest
                      // cliente price and pays her the commission net — a safe act.
                      disabled={service === null || publishing}
                      onPress={() => void publishListing(opp)}
                    />
                    {/* The reason the button is asleep, stated plainly — never a dead
                        control the user has to guess about. */}
                    {service === null ? (
                      <Text style={styles.noteLine}>{t('fiche.cta_non_relie')}</Text>
                    ) : null}
                    {/* PAS-DE-BOUTIQUE — the same pattern, for the refusal the
                        service just gave: why the add cannot land yet, and the
                        step that is hers, PERSISTENT under the button she
                        pressed. The CTA stays pressable on purpose — once her
                        boutique exists the same tap succeeds and clears this. */}
                    {sansBoutique ? (
                      <Text style={styles.noteLine}>{t('fiche.publier.pas_de_boutique')}</Text>
                    ) : null}
                  </>
                )}
              </ScrollView>
            );
          })(ficheOffer)}

        {/* REDESIGN-R4 R19 — the product left the list (the read before her
            add, or any re-read, no longer carries it): the page says so and
            offers the way back, never a blank screen. */}
        {screen === 'fiche' && ficheOffer === undefined && (
          <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
            <EmptyState
              glyph={<IconProduits size={dimension.iconSizePx.emptyState} color={sharedColour.sub} />}
              title={t('fiche.retire')}
              hint={t('fiche.retire_aide')}
            />
            <SecondaryButton label={t('fiche.retour_produits')} onPress={back} />
          </ScrollView>
        )}

        {/* MA VITRINE — REDESIGN-R4 phase 3 (R20, R21, R22). Her shop first:
            its name and whether it is online; then what still waits on her
            phone (a separate fact, R21); then her acts (add a product, share
            or see her shop, personalise it); then EVERY product her shop
            holds, as rows she can filter, each opening its own page (R23).
            With no product it says so and offers the step that helps (R20).
            The list is virtual: a large shop draws only what is on screen. */}
        {screen === 'vitrine' && (
          <FlatList
            style={styles.screenScroll}
            data={lignesVitrine}
            keyExtractor={(p) => p.pid}
            initialNumToRender={8}
            windowSize={5}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollList}
            ListHeaderComponent={
              <View style={styles.scrollHead}>
                <View style={styles.vitrineHead}>
                  <Text style={styles.screenTitle}>{t('vitrine.title')}</Text>
                  {/* ACCUEIL-PRO — HER shop name (never the demo's), the
                      vérifié mark only when the shop is live. No shop
                      resolved: no row. */}
                  {liveStorefront !== null && liveStorefront !== undefined ? (
                    <View style={styles.homeSubRow}>
                      <Text style={styles.homeSubName} numberOfLines={1}>{liveStorefront.name}</Text>
                      {enLigne === true ? <MarqueEnLigne /> : enLigne === false ? <StatusChip tone="muted" label={t('k.etat_privee')} /> : null}
                    </View>
                  ) : null}
                </View>
                <Text style={styles.noteLine}>{t('vitrine.sous_titre')}</Text>
                {/* FILE-ATTENTE-1 — what waits on HER PHONE, apart from what
                    the shop says (R21: status and sync separate). */}
                {listePerdue ? <ListePerdue onFermer={() => setListePerdue(false)} /> : null}
                <AttenteBandeau
                  nAttente={ajoutsEnAttente.size + retraitsEnAttente.size + (identiteEnAttente ? 1 : 0)}
                  echecs={echecsAttente}
                  nomDe={nomAttente}
                  rejeu={rejeu}
                  onEnvoyer={() => void rejouer()}
                  onAbandonner={annulerAttente}
                  boutiqueEnAttente={identiteEnAttente}
                  onDemanderAbandonBoutique={() => setAbandonDemande(PID_BOUTIQUE)}
                />
                {/* PAS-DE-BOUTIQUE (founder screenshot, 2026-08-13) — with no
                    shop, creating it is the step everything waits on, and the
                    door the add's refusal names: it is the primary act. */}
                {liveStorefront === null ? (
                  <>
                    <PrimaryButton label={t('k.entree')} onPress={() => go('personnaliser')} />
                    <SecondaryButton label={t('accueil.cta_trouver')} onPress={() => toHub('opportunites')} />
                  </>
                ) : (
                  <>
                    <PrimaryButton label={t('vitrine.ajouter')} onPress={() => toHub('opportunites')} />
                    {/* R21 — her shop shared or seen from here, with no
                        product to pick first; a closed shop offers neither
                        (the same rule as the accueil's card), and nor does
                        an empty one (R20: no sale is claimed before a product
                        is in it). REDESIGN-R4 R43 — « Partager ma boutique »
                        opens her shop's sharing page (the accueil's still
                        opens the sheet at once). */}
                    {liveShop !== null && liveShop !== undefined && enLigne !== false && vitrineLive.length > 0 ? (
                      <SecondaryButton label={t('accueil.partager_boutique')} onPress={() => go('boutique-partage')} />
                    ) : null}
                    {liveShop !== null && liveShop !== undefined && enLigne === true && vitrineLive.length > 0 ? (
                      <GhostButton
                        label={t('k.publier.voir')}
                        onPress={() => { void Linking.openURL(boutiqueShareUrl(liveShop.slug)).catch(() => undefined); }}
                      />
                    ) : null}
                    {/* PERSONNALISER-LISIBLE (founder orders 2026-08-03) — his
                        full sentence, full width, one line: `k.entree`. */}
                    <Pressable
                      style={({ pressed }) => [styles.vitrinePersoBtn, pressed && styles.pressed]}
                      onPress={() => go('personnaliser')}
                      accessibilityRole="button"
                      accessibilityLabel={t('k.entree')}
                    >
                      <IconVitrine size={dimension.iconSizePx.badge} color={shopColour.deep} />
                      <Text style={styles.vitrinePersoLabel}>{t('k.entree')}</Text>
                    </Pressable>
                  </>
                )}
                <Text style={styles.vitrineSection}>{t('vitrine.mes_produits')}</Text>
                {liveStorefront === undefined && boutiqueNonLue ? (
                  <Card style={styles.accueilCarte}>
                    <Text style={styles.message}>{t('vitrine.boutique_non_lue')}</Text>
                    <GhostButton label={t('opportunites.relire')} onPress={() => setRelectureBoutique((n) => n + 1)} />
                  </Card>
                ) : null}
                {/* R22 — a product the supply could not be asked about is
                    counted, said, and asked again on her press. Only once a
                    read has answered: while the first one is on its way
                    nothing has failed yet. */}
                {nonLusVitrine > 0 && feed !== undefined && (
                  <Card style={styles.accueilCarte}>
                    <Text style={styles.message}>
                      {nonLusVitrine === 1 ? t('vitrine.non_lu_un') : tf('vitrine.non_lus', { n: String(nonLusVitrine) })}
                    </Text>
                    <GhostButton label={t('opportunites.relire')} onPress={relireOffres} />
                  </Card>
                )}
                {/* R11's rule here too: an older list kept is said. */}
                {offresPerimees && produitsVitrine.length > 0 && (
                  <Card style={styles.accueilCarte}>
                    <Text style={styles.message}>{t('opportunites.perimees')}</Text>
                    <GhostButton label={t('opportunites.relire')} onPress={relireOffres} />
                  </Card>
                )}
                {comptesVitrine.tous > 0 && (
                  <FiltresVitrine actif={filtreVitrine} comptes={comptesVitrine} onChoisir={setFiltreVitrine} />
                )}
              </View>
            }
            ListEmptyComponent={
              produitsVitrine.length === 0 && liveStorefront === undefined && service !== null && identity !== null && identity !== undefined ? (
                // R4-SUITE — not read is not empty: no « Aucun
                // produit ajouté » before her shop has answered.
                boutiqueNonLue ? undefined : <Text style={styles.noteLine}>{t('indispo.lecture_encours')}</Text>
              ) : produitsVitrine.length === 0 ? (
                <EmptyState
                  glyph={<IconVitrine size={dimension.iconSizePx.emptyState} color={sharedColour.sub} />}
                  title={t('vitrine.aucun_produit')}
                  hint={t('vitrine.aucun_produit_aide')}
                />
              ) : comptesVitrine.tous > 0 ? (
                <View style={styles.vitrineFiltreVide}>
                  <Text style={styles.noteLine}>{t('vitrine.filtre_vide')}</Text>
                  <GhostButton label={t('vitrine.voir_tous')} onPress={() => setFiltreVitrine('tous')} />
                </View>
              ) : undefined
            }
            renderItem={({ item }) => {
              const photo = item.offre?.assetRefs[0] ?? nomsConnus.current[item.pid]?.photo;
              return (
                <LigneProduit
                  pid={item.pid}
                  nom={nomProduit(item.pid)}
                  photo={photo}
                  // Her gain only where this phone can vouch for it: a price the
                  // service signed, or her amount on an add still waiting.
                  net={item.offre !== undefined && (prixSignes[item.pid] !== undefined || item.etat.attente === 'ajout') ? viewOfOffer(item.offre).net : null}
                  dispo={item.etat.dispo}
                  attente={item.etat.attente}
                  onOuvrir={ouvrirMonProduit}
                />
              );
            }}
          />
        )}

        {/* MON PRODUIT — REDESIGN-R4 phase 3 (R23, R24, R25): one of her
            products, from its row. A product the supply still sends draws its
            page (her gain first); one it no longer sends says so, keeps the
            last price it knew as a price that can change, and keeps her way
            to take it off her shop. */}
        {screen === 'mon-produit' && monProduit !== undefined && (
          <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
            {monProduit.offre !== undefined ? (() => {
              const item = monProduit.offre;
              const v = viewOfOffer(item);
              return (
                <VitrineCard
                  item={item}
                  markup={v.markup}
                  net={v.net}
                  client={v.client}
                  etat={monProduit.etat.dispo}
                  ctl={voice}
                  retiring={retiring}
                  onGalerie={ouvrirGalerie}
                  onVoix={ouvrirVoix}
                  onPartager={partagerDepuisCarte}
                  onRetirer={demanderRetrait}
                  onActualiser={relireOffres}
                  onModifier={ouvrirMarge}
                  attente={attenteDe(item.productVersionId)}
                  onAnnulerAttente={annulerAttente}
                  rejeu={rejeu}
                  signe={prixSignes[item.productVersionId] !== undefined}
                  signature={signatureEnCours === item.productVersionId}
                  enLecture={offresEnLecture}
                  perime={offresPerimees}
                />
              );
            })() : (
              <View style={styles.monProduit}>
                <Text style={styles.monProduitNom} numberOfLines={3}>{nomProduit(monProduit.pid)}</Text>
                {attenteDe(monProduit.pid) !== null ? (
                  <View style={styles.attenteChipRow}>
                    <StatusChip tone="warn" label={t(attenteDe(monProduit.pid) === 'ajout' ? 'attente.chip_ajout' : 'attente.chip_retrait')} />
                  </View>
                ) : null}
                {/* « Not offered » only when the supply answered without it; with no
                    answer yet it says it is reading, and after a failed read
                    that it could not tell (R25: no stock claim on a guess).
                    Her last gain is the signed one (B = signed price − her
                    signed amount): nothing recomputed from today's offer. */}
                {(() => {
                  const s = prixSignes[monProduit.pid];
                  const attente = attenteDe(monProduit.pid);
                  return (
                    <CarteIndisponible
                      raison={listeLue ? 'retire' : feed === undefined || offresEnLecture ? 'lecture' : 'inconnu'}
                      dernierGain={s !== undefined && s.commission !== undefined ? marginBreakdown(s.prix - s.marge, s.commission, s.marge).net : null}
                      dernierPrix={s?.prix ?? null}
                      enLecture={offresEnLecture}
                      perime={offresPerimees}
                      dansBoutique={attente !== 'ajout'}
                      onActualiser={relireOffres}
                      onRetirer={() => demanderRetrait(monProduit.pid)}
                      retraitPossible={attente === null && retiring === null}
                    />
                  );
                })()}
                {/* FILE-ATTENTE-1 — what waits on her phone for it keeps its
                    way out here too: an intent that fires by itself is never
                    left without « Annuler ». */}
                {attenteDe(monProduit.pid) !== null ? (
                  <Pressable
                    style={({ pressed }) => [styles.vitrineRetirer, pressed && styles.pressed]}
                    onPress={() => annulerAttente(monProduit.pid)}
                    disabled={rejeu}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: rejeu }}
                    accessibilityLabel={t(attenteDe(monProduit.pid) === 'ajout' ? 'attente.annuler_ajout' : 'attente.annuler_retrait')}
                  >
                    <Text style={styles.vitrineRetirerLabel}>{t(attenteDe(monProduit.pid) === 'ajout' ? 'attente.annuler_ajout' : 'attente.annuler_retrait')}</Text>
                  </Pressable>
                ) : null}
              </View>
            )}
            {/* R16 — the amount sheet, for THIS product, on today's terms. */}
            <FeuilleMarge
              ouverte={monProduit.offre !== undefined && margeProduit === monProduit.pid
                ? { nom: monProduit.offre.productName, base: monProduit.offre.basePrice, commission: monProduit.offre.resellerCommission, marge: viewOfOffer(monProduit.offre).markup }
                : null}
              onAppliquer={appliquerMargeProduit}
              onAnnuler={() => setMargeProduit(null)}
              envoi={signatureEnCours === monProduit.pid}
              erreur={erreurMarge}
            />
            {/* R24 — the one question before a removal. */}
            <ConfirmRetrait
              nom={retraitDemande === monProduit.pid ? nomProduit(monProduit.pid) : null}
              envoi={retiring === monProduit.pid}
              onConfirmer={confirmerRetrait}
              onGarder={() => setRetraitDemande(null)}
            />
          </ScrollView>
        )}

        {/* REDESIGN-R4 R45 — « Partager ce produit »: one product, in the
            pack's order — the product, its price today, its link, her private
            gain, then the ONE share action (the OS sheet carries WhatsApp,
            Facebook and copy itself). Her shop's link, its QR and its poster
            live on her shop's sharing pages now (R43, R46, R47). The Cercle
            campaign hand-off keeps its own card — a gated demo surface,
            journalled. */}
        {screen === 'lien' && (
          <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
            {/* PRECEDENCE (verifier finding, fixed once): the campaign arm comes
                FIRST. The badge is the discriminator — every Cercle hand-off
                sets it true, the vitrine's Partager sets it false — but shareId
                is never cleared, so a product-first ternary would shadow the
                campaign card for anyone who ever shared a product. */}
            {campShare !== null ? (
              /* CERCLE'S CAMPAIGN CARD — the gated demo surface (SP9) sharing
                 its pack. It keeps its own preview and nothing of the real
                 sections below: mixing demo campaign money with her real links
                 on one screen is how a mock sneaks back. Journalled. */
              <Card>
                <Overline>{t('share.og_titre')}</Overline>
                <Text style={styles.cardTitle}>{cercleProduit(campShare.pid).name}</Text>
                <Text style={styles.shareHeroPrice}>
                  {tf('share.prix', { amount: formatFcfa(cercleProduit(campShare.pid).B + cercleProduit(campShare.pid).marge) })}
                </Text>
                <Text style={styles.campagneLigne}>
                  {campShare.K === 1000
                    ? tf('ce.d5_ligne_offerte', { zone: campShare.zone })
                    : tf('ce.d5_ligne', { part: formatFcfa(1000 - campShare.K), zone: campShare.zone })}
                </Text>
                <Text style={styles.netCarte}>
                  {tf('ce.d5_net_carte', { amount: formatFcfa(cercleProduit(campShare.pid).netNormal - campShare.K) })}
                </Text>
                <View style={styles.ogBadgeRow}>
                  <StatusChip tone="ok" label={t('share.livre_sera')} />
                </View>
              </Card>
            ) : partageProduit !== null && enLigne !== true ? (
              /* R45 shares a link into her shop: offline (or not read yet), it
                 would open on a closed page, so it says why, as R43 does. */
              <Card>
                <Text style={styles.message}>{t(raisonSansPartage)}</Text>
              </Card>
            ) : partageProduit !== null ? (
              <>
                {/* What a cliente sees of it: never the net, never a
                    commission, never the supplier (SP-I03). */}
                <Card>
                  <View style={styles.shareHero}>
                    <View style={styles.artTileStripe} />
                    {partageProduit.offre.assetRefs[0] ? (
                      <Image source={{ uri: partageProduit.offre.assetRefs[0] }} style={styles.artPhoto} resizeMode="cover" />
                    ) : (
                      <Text style={styles.shareHeroGlyph}>{partageProduit.offre.productName.slice(0, 1)}</Text>
                    )}
                  </View>
                  <Text style={styles.cardTitle}>{partageProduit.offre.productName}</Text>
                  <Overline>{t('partager.prix_actuel')}</Overline>
                  {!prixLu(partageProduit.offre.productVersionId) ? (
                    // no signed price read back: no figure at all rather than
                    // one her link does not charge.
                    <Text style={styles.ogValidite}>{t('marge.incertain')}</Text>
                  ) : (
                    <>
                      <Text style={styles.shareHeroPrice}>{formatFcfa(partageProduit.vue.client)}</Text>
                      {/* TODAY, because today is when she is sharing — the frozen
                          « Prix du 13 juillet » was the demo's clock, not hers. */}
                      <Text style={styles.ogValidite}>{tf('share.validite', { date: frenchDate(new Date().toISOString()) })}</Text>
                    </>
                  )}
                  <View style={styles.ogBadgeRow}>
                    <StatusChip tone="ok" label={t('share.livre_sera')} />
                  </View>
                </Card>

                <Card>
                  <Overline>{t('partager.lien_produit')}</Overline>
                  <View style={styles.linkBox}>
                    <Text style={styles.linkText}>{partageProduit.lienProduit}</Text>
                  </View>
                  <Text style={styles.message}>{t('lien.explication')}</Text>
                </Card>

                {/* reseller-only: her net, said as hers alone. Held back with
                    the price while the signed one is unread. */}
                {!prixLu(partageProduit.offre.productVersionId) ? null : (
                  <Text style={styles.netCarte}>{tf('partager.net_carte', { amount: formatFcfa(partageProduit.vue.net) })}</Text>
                )}

                {repliPartage !== null ? <RepliPartage lien={repliPartage} /> : null}
                <PrimaryButton label={t('partager.action_produit')} onPress={() => { void partagerProduit().then((ouvert) => { if (ouvert) noterPartage(); }); }} />
              </>
            ) : (
              /* NO LIVE PRODUCT AND NO SHOP — the honest guard. A screen that
                 invented a link here would print a stranger's demo shop, which
                 is exactly what the founder once saw. */
              <Card>
                <Text style={styles.message}>{t('partager.indisponible')}</Text>
              </Card>
            )}
          </ScrollView>
        )}

        {/* REDESIGN-R4 R43 — « Faites connaître votre boutique »: her live
            shop and its sharing roads, with no product to pick first. Her
            shop's name and its real link, then the ONE share action (her
            shop's message, exactly what the accueil sends), then a product
            (R44 → R45), her code (R46) and her poster (R47). A shop that does
            not exist yet, or is not online, is said in one line and offers no
            share: its link would show a cliente nothing. */}
        {screen === 'boutique-partage' && (
          <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
            <Text style={styles.screenTitle}>{t('partager.faire_connaitre')}</Text>
            {partage !== null && enLigne === true ? (
              <>
                <Card>
                  <Text style={styles.cardTitle} numberOfLines={2}>{partage.nomBoutique}</Text>
                  <View style={styles.homeSubRow}>
                    <MarqueEnLigne />
                  </View>
                  <Overline>{t('partager.lien_boutique')}</Overline>
                  <View style={styles.linkBox}>
                    <Text style={styles.linkText}>{partage.lienBoutique}</Text>
                  </View>
                </Card>
                {repliPartage !== null ? <RepliPartage lien={repliPartage} /> : null}
                <PrimaryButton label={t('partager.action_boutique')} onPress={() => { void partagerBoutique().then((ouvert) => { if (ouvert) noterPartage(); }); }} />
                <SecondaryButton label={t('partager.produit_ouvrir')} onPress={() => setChoixProduit(true)} />
                <GhostButton label={t('partager.mon_qr')} onPress={() => go('code-boutique')} />
                <GhostButton label={t('partager.imprimer_affiche')} onPress={() => go('affiche')} />
                {/* R44 — a tap goes to that product's share page, which reads
                    its signed price again; the sheet keeps no choice. */}
                <FeuilleProduits
                  ouverte={choixProduit}
                  produits={produitsAPartager}
                  enLecture={offresEnLecture || feed === undefined}
                  nonLus={nonLusVitrine}
                  onRelire={relireOffres}
                  onChoisir={(pid) => { setChoixProduit(false); partagerDepuisCarte(pid); }}
                  onAjouter={() => { setChoixProduit(false); toHub('opportunites'); }}
                  onRetour={() => setChoixProduit(false)}
                />
              </>
            ) : (
              <Card>
                <Text style={styles.message}>{t(raisonSansPartage)}</Text>
              </Card>
            )}
          </ScrollView>
        )}

        {/* REDESIGN-R4 R46 — « Mon code boutique »: the code she can say out
            loud, the QR of her real link (the existing encoder), the link
            itself; she shares the code and the link, nothing else. */}
        {screen === 'code-boutique' && (
          <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
            {partage !== null && enLigne === true ? (
              <>
                <Card>
                  <View style={styles.qrCaption}>
                    <Text style={styles.qrLegende}>{t('share.qr_legende')}</Text>
                    <Text style={styles.codeStrong}>{partage.codeDit}</Text>
                  </View>
                  <View style={styles.qrFrame}>
                    <QrCode url={partage.lienBoutique} />
                  </View>
                  <Text style={styles.message}>{t('share.qr_blurb')}</Text>
                </Card>
                <Card>
                  <Overline>{t('partager.lien_public')}</Overline>
                  <View style={styles.linkBox}>
                    <Text style={styles.linkText}>{partage.lienBoutique}</Text>
                  </View>
                </Card>
                {repliPartage !== null ? <RepliPartage lien={repliPartage} /> : null}
                <PrimaryButton label={t('partager.action_code')} onPress={() => { void partagerCode().then((ouvert) => { if (ouvert) noterPartage(); }); }} />
                <SecondaryButton label={t('partager.imprimer_affiche')} onPress={() => go('affiche')} />
              </>
            ) : (
              <Card>
                <Text style={styles.message}>{t(raisonSansPartage)}</Text>
              </Card>
            )}
          </ScrollView>
        )}

        {/* REDESIGN-R4 R47 — « Mon affiche Shop+ »: her name, her QR and her
            code, and the existing poster, which opens in the browser — its
            print dialog reaches a real printer AND saves the PDF a print kiosk
            asks for. Nothing is drawn or exported on the phone. */}
        {screen === 'affiche' && (
          <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
            {partage !== null && enLigne === true ? (
              <>
                <Card>
                  <Text style={styles.cardTitle} numberOfLines={2}>{partage.nomBoutique}</Text>
                  <View style={styles.qrFrame}>
                    <QrCode url={partage.lienBoutique} />
                  </View>
                  <View style={styles.qrCaption}>
                    <Text style={styles.qrRepli}>{tf('share.qr_repli', { code: partage.codeDit })}</Text>
                  </View>
                </Card>
                <Text style={styles.noteLine}>{t('partager.affiche_navigateur')}</Text>
                {repliPartage !== null ? <RepliPartage lien={repliPartage} titre={t('partager.affiche_indisponible')} /> : null}
                <PrimaryButton label={t('partager.action_affiche')} onPress={imprimerQr} />
              </>
            ) : (
              <Card>
                <Text style={styles.message}>{t(raisonSansPartage)}</Text>
              </Card>
            )}
          </ScrollView>
        )}

        {/* SP6.1 — « MES GAINS » ON REAL DATA. Every figure below is a sum of
            nets copied from frozen quotes, sorted onto the eight settlement
            states of the plan by `gains-model.ts`, which cannot express a
            payout at all. REDESIGN-R4 R53 — the « Mes ventes / Mes gains »
            switch on top; her reserved gain stays the one hero (his card
            « Keep her gain first »); the seven other steps sit as rows in one
            card, each with its amount or « Pas encore », none hidden (R53:
            the steps keep their distinctions); a held sale's row opens its
            own page (R54). No « Voir mes ventes » button: the switch already
            goes there (GAINS-OPP-1: two roads to one place read as a stray). */}
        {screen === 'gains' && (
          <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
            <Text style={styles.screenTitle}>{t('gains.title')}</Text>
            <SwitchVentesGains vue="gains" onChoisir={() => toHub('ventes')} />
            {ventesReelles.gains.kind !== 'echelle' && (
              <Text style={styles.accueilGainLibelle}>{t(ventesReelles.gains.titreKey)}</Text>
            )}
            {ventesReelles.gains.sousTitreKey !== undefined && (
              <Text style={styles.oppSub}>{t(ventesReelles.gains.sousTitreKey)}</Text>
            )}
            {/* GAINS-OPP-1 — the second line of the five non-ladder states. */}
            {ventesReelles.gains.hintKey !== undefined && (
              <Text style={styles.noteLine}>{t(ventesReelles.gains.hintKey)}</Text>
            )}

            {ventesReelles.gains.noticeKeys.map((k) => (
              <Text key={k} style={styles.noteLine}>
                {ventesReelles.gains.noticeParams[k] === undefined ? t(k) : tf(k, ventesReelles.gains.noticeParams[k]!)}
              </Text>
            ))}

            {/* THE ONE HERO, « Gain réservé pour vous »: the net on sales whose
                payment the provider confirmed. There is deliberately NO total
                on this screen — a running total is what an ACCOUNT has. */}
            {ventesReelles.gains.paliers.filter((p) => p.etat === 'Locked').map((p) => (
              <Card key={p.etat} style={styles.gainsHeroCard}>
                <CountUpAmount label={t(p.titreKey)} amount={p.netFcfa} template={t('gains.hero_montant')} onAccent />
                <Text style={styles.gainsCompte}>
                  {p.compteN === undefined ? t(p.compteKey) : tf(p.compteKey, { n: p.compteN })}
                </Text>
                <Text style={styles.message}>{t(p.texteKey)}</Text>
              </Card>
            ))}

            {/* THE OTHER STEPS. Reachable ones carry her net; the ones no fact
                can reach yet SAY so — never a 0 FCFA, which would read as « you
                earned nothing » rather than « this step does not exist yet ». */}
            {ventesReelles.gains.kind === 'echelle' && (
              <Card style={styles.accueilCarte}>
                <Text style={styles.cardTitle}>{t('gains.etats_titre')}</Text>
                {ventesReelles.gains.paliers.filter((p) => p.etat !== 'Locked').map((p) => (
                  <View key={p.etat} style={p.enSommeil ? styles.gainsPalierSommeil : undefined}>
                    <View style={styles.accueilGainRang}>
                      <View style={styles.homeSaleBody}>
                        <Text style={styles.accueilGainLibelle}>{t(p.titreKey)}</Text>
                        <Text style={styles.ledgerCardSub}>
                          {p.enSommeil ? t('gains.etape_absente') : p.compteN === undefined ? t(p.compteKey) : tf(p.compteKey, { n: p.compteN })}
                        </Text>
                        <Text style={styles.ledgerCardSub}>{t(p.texteKey)}</Text>
                      </View>
                      {p.enSommeil ? (
                        <Text style={styles.ledgerCardSub}>{t('gains.pas_encore')}</Text>
                      ) : (
                        <Text style={styles.accueilGainMontant}>{formatFcfa(p.netFcfa)}</Text>
                      )}
                    </View>
                    {/* RELATED-PARTY-1 — each held sale opens its own page (R54), where its basis and her one action live. */}
                    {p.etat === 'Held' && !p.enSommeil &&
                      ventesReelles.gains.retenues.map((r) => {
                        const row = ventesReelles.lues?.rows.find((x) => x.orderId === r.orderId);
                        return (
                          <GhostButton
                            key={r.orderId}
                            label={row === undefined ? t('ventes.attention_voir_pourquoi') : tf('gains.retenue_ouvrir', { nom: produitVendu(row.productVersionId).nom ?? t('ventes.produit_inconnu'), jour: frenchDate(row.createdAt) })}
                            onPress={() => ouvrirRetenue(r.orderId)}
                          />
                        );
                      })}
                  </View>
                ))}
              </Card>
            )}

            {ventesReelles.gains.kind === 'hors_ligne' && (
              <SecondaryButton label={t('ventes.actualiser')} onPress={() => { void ventesReelles.recharger(); }} />
            )}
          </ScrollView>
        )}

        {/* RF-1c — « MES VENTES » ON REAL DATA (founder order 2026-08-02):
            every state comes from the feed and says « livrée » only for a sale
            Séra validated. REDESIGN-R4 R49 — the dock's first view: the switch,
            the filters (counts only when the read is whole), and one row per
            sale with her gain first; a sale that stopped, was refunded or is
            held is a row of its own under « Incidents », with no figure (R51
            on its page says why). R52 — the first-sale card only when the read
            answered whole with nothing in it: a partial read is never « no sale ». */}
        {screen === 'ventes' && (() => {
          const e = ventesReelles.ecran;
          const lu = (e.kind === 'liste' || e.kind === 'vide') && ventesReelles.lues !== null;
          const notices = e.noticeKeys.filter((k) => k === 'ventes.reel_incomplet' || k === 'ventes.plafond' || k === 'ventes.reel_non_confirmees');
          return (
            <FlatList
              style={styles.screenScroll}
              data={lu ? filtrerVentes(lignesVentes, filtreVentes) : []}
              keyExtractor={(v) => v.orderId}
              initialNumToRender={6}
              windowSize={5}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollList}
              ListHeaderComponent={
                <View>
                  <Text style={styles.screenTitle}>{t('ventes.titre')}</Text>
                  <SwitchVentesGains vue="ventes" onChoisir={() => toHub('gains')} />
                  {lu && ventesReelles.luA !== null ? (
                    <LectureVentes lu={quandLu(ventesReelles.luA)} etat={ventesReelles.actualisation} onActualiser={() => { void ventesReelles.actualiser(); }} />
                  ) : null}
                  {!lu ? (
                    <>
                      <EmptyState
                        glyph={<IconVitrine size={dimension.iconSizePx.emptyState} color={sharedColour.sub} />}
                        title={t(e.titreKey)}
                        {...(e.hintKey === undefined ? {} : { hint: t(e.hintKey) })}
                      />
                      {e.kind === 'hors_ligne' && (
                        <SecondaryButton label={t('ventes.actualiser')} onPress={() => { void ventesReelles.recharger(); }} />
                      )}
                    </>
                  ) : null}
                  {lu && notices.length > 0 ? (
                    <Card style={styles.problemeEncart}>
                      {notices.map((k) => (
                        <Text key={k} style={styles.message}>{e.noticeParams[k] === undefined ? t(k) : tf(k, e.noticeParams[k]!)}</Text>
                      ))}
                    </Card>
                  ) : null}
                  {lu && lignesVentes.length > 0 ? (
                    <FiltresVentes actif={filtreVentes} comptes={comptesDesVentes} onChoisir={setFiltreVentes} />
                  ) : null}
                </View>
              }
              ListEmptyComponent={
                !lu ? undefined : lignesVentes.length > 0 ? (
                  <View style={styles.vitrineFiltreVide}>
                    <Text style={styles.noteLine}>{t(ventesReelles.lues?.complet === true ? 'ventes.filtre_vide' : 'ventes.filtre_vide_partiel')}</Text>
                    <GhostButton label={t('ventes.filtre_toutes')} onPress={() => setFiltreVentes('toutes')} />
                  </View>
                ) : ventesReelles.lues?.complet === true && ventesReelles.lues.rows.length === 0 ? (
                  <View>
                    <EmptyState
                      glyph={<IconVitrine size={dimension.iconSizePx.emptyState} color={sharedColour.sub} />}
                      title={t('ventes.premiere_titre')}
                      hint={t('ventes.premiere_texte')}
                    />
                    <PrimaryButton label={t('ventes.premiere_partager')} onPress={() => go('boutique-partage')} />
                    <GhostButton label={t('ventes.premiere_produits')} onPress={() => toHub('vitrine')} />
                  </View>
                ) : undefined
              }
              renderItem={({ item }) => {
                const p = produitVendu(item.pid);
                return <LigneVente vente={item} nom={p.nom} photo={p.photo} jour={frenchDate(item.createdAt)} onOuvrir={ouvrirVente} />;
              }}
              ListFooterComponent={lu && e.kind === 'liste' && e.suiteSera ? <Text style={styles.noteLine}>{t('ventes.reel_suite')}</Text> : undefined}
            />
          );
        })()}

        {/* REDESIGN-R4 R50 — one of her sales, from its row and nothing else:
            her gain first, then the facts the row proves (the wire has no
            buyer, no supplier, no address and no payout, so none is shown).
            R51 — a sale that stopped, was refunded or is held says why, here,
            with « Actualiser la vente »; a held one leads to its page (R54). */}
        {screen === 'vente' && (
          <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
            {detailOuvert === null ? (
              <Card style={styles.accueilCarte}>
                <Text style={styles.message}>
                  {ventesReelles.ecran.kind === 'liste' || ventesReelles.ecran.kind === 'vide' ? t('ventes.detail_absente') : t(ventesReelles.ecran.titreKey)}
                </Text>
                {ventesReelles.ecran.kind === 'hors_ligne' && (
                  <SecondaryButton label={t('ventes.actualiser')} onPress={() => { void ventesReelles.recharger(); }} />
                )}
              </Card>
            ) : (() => {
              const d = detailOuvert;
              const p = produitVendu(d.pid);
              const titre = p.nom ?? t('ventes.produit_inconnu');
              return (
                <>
                  <Card style={styles.accueilCarte}>
                    <View style={styles.oppRow}>
                      {p.photo !== undefined ? (
                        <Image source={{ uri: vignette(p.photo) }} style={styles.venteDetailPhoto} resizeMode="cover" />
                      ) : (
                        <View style={styles.artTile}>
                          <View style={styles.artTileStripe} />
                        </View>
                      )}
                      <View style={styles.homeSaleBody}>
                        <Text style={styles.accueilGainLibelle} numberOfLines={2}>{titre}</Text>
                        <Text style={styles.ledgerCardSub}>{tf('ventes.ligne_date', { jour: frenchDate(d.createdAt) })}</Text>
                      </View>
                    </View>
                  </Card>
                  <Card style={styles.accueilCarte}>
                    {/* A held amount is never headed « Votre gain »: it is set aside, not hers while the check runs (§6.5). */}
                    <Overline>{t(d.gain.kind === 'retenu' ? 'ventes.ligne_retenue' : 'ventes.detail_gain')}</Overline>
                    {d.gain.kind === 'net' ? (
                      <>
                        <Text style={styles.gainsMontant}>{formatFcfa(d.gain.netFcfa)}</Text>
                        <Text style={styles.gainsCompte}>{t(d.gain.etapeKey)}</Text>
                      </>
                    ) : d.gain.kind === 'retenu' ? (
                      <>
                        <Text style={styles.gainsMontant}>{formatFcfa(d.gain.netFcfa)}</Text>
                        <Text style={styles.gainsCompte}>{t('gains.held_titre')}</Text>
                        <Text style={styles.message}>{t('ventes.gain_retenu')}</Text>
                      </>
                    ) : (
                      <Text style={styles.message}>{t('ventes.gain_aucun')}</Text>
                    )}
                  </Card>
                  {d.attention !== undefined ? (
                    <View style={styles.departNote}>
                      <Text style={styles.departNoteTexte}>{t(d.attention.titreKey)}</Text>
                      <Text style={styles.message}>{t(d.attention.texteKey)}</Text>
                      {d.attention.retenue ? (
                        <GhostButton label={t('ventes.attention_voir_pourquoi')} onPress={() => go('gain-retenu')} />
                      ) : null}
                      {ventesReelles.actualisation === 'echec' ? (
                        <Text style={styles.ledgerCardSub}>{t('accueil.manque_titre')}</Text>
                      ) : null}
                      <SecondaryButton
                        label={t('ventes.actualiser_vente')}
                        onPress={() => { void ventesReelles.actualiser(); }}
                        disabled={ventesReelles.actualisation === 'en_cours'}
                      />
                    </View>
                  ) : null}
                  <Card style={styles.accueilCarte}>
                    <Text style={styles.cardTitle}>{t('ventes.faits_titre')}</Text>
                    {d.faits.map((f) => (
                      <View key={f.libelleKey} style={styles.venteFait}>
                        <Text style={styles.ledgerCardSub}>{t(f.libelleKey)}</Text>
                        <Text style={styles.accueilGainLibelle}>{t(f.valeurKey)}</Text>
                      </View>
                    ))}
                  </Card>
                  <PrimaryButton label={t('ventes.detail_voir_gains')} onPress={() => go('gains')} />
                </>
              );
            })()}
          </ScrollView>
        )}

        {/* REDESIGN-R4 R54 — one held gain: the sale it belongs to and the
            amount set aside, the reason the order gave, where the check
            stands, and her one sentence to contest it (RELATED-PARTY-1). No
            date, no forfeit, no payout promise: the order says none of those. */}
        {screen === 'gain-retenu' && (
          <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {retenueOuverte === undefined ? (
              <Card style={styles.accueilCarte}>
                <Text style={styles.message}>
                  {ventesReelles.gains.kind === 'echelle' ? t('gains.retenu_absent') : t(ventesReelles.gains.titreKey)}
                </Text>
                {ventesReelles.gains.kind === 'hors_ligne' && (
                  <SecondaryButton label={t('ventes.actualiser')} onPress={() => { void ventesReelles.recharger(); }} />
                )}
              </Card>
            ) : (() => {
              const r = retenueOuverte;
              const row = ventesReelles.lues?.rows.find((x) => x.orderId === r.orderId);
              const p = row === undefined ? null : produitVendu(row.productVersionId);
              return (
                <>
                  <Card style={styles.accueilCarte}>
                    <Overline>{t('gains.retenu_vente')}</Overline>
                    <Text style={styles.accueilGainLibelle} numberOfLines={2}>{p?.nom ?? t('ventes.produit_inconnu')}</Text>
                    {row !== undefined ? (
                      <Text style={styles.ledgerCardSub}>{tf('ventes.ligne_date', { jour: frenchDate(row.createdAt) })}</Text>
                    ) : null}
                    <Text style={styles.gainsMontant}>{formatFcfa(r.netFcfa)}</Text>
                    {/* A check that ended in a violation is not « en attente » any more. */}
                    <Text style={styles.gainsCompte}>{t(r.etat === 'refusee' ? 'gains.retenu_non_verse' : 'gains.held_titre')}</Text>
                  </Card>
                  <Card style={styles.accueilCarte}>
                    <Overline>{t('gains.retenu_motif')}</Overline>
                    {r.etat === 'a_contester' ? <Text style={styles.message}>{t('gains.retenu_en_cours')}</Text> : null}
                    <LienProcheLigne key={r.orderId} ligne={r} contester={ventesReelles.contester} avecMontant={false} />
                  </Card>
                  {row !== undefined ? (
                    <GhostButton label={t('gains.retenu_voir_vente')} onPress={() => go('vente')} />
                  ) : null}
                </>
              );
            })()}
          </ScrollView>
        )}

        {/* VITRINE PUBLIQUE — APERÇU CLIENTE (frame L714–740): read-only, the
            cliente's exact view. Client price ONLY — never net, never marge, never a
            vendor. The « Lecture seule » pill + the ink banner state the boundary. */}
        {screen === 'personnaliser' && (
          <CustomizeStack
            onClose={back}
            onToast={setToast}
            onPublishOnline={publishOnline}
            // REVENDEUSE-VRAIE-1 (AUDIT-3 A-05) — offered only on the road it can
            // serve: no account yet. With an account her address cannot change
            // here, so the row could only refuse her; while the account is still
            // being read from the phone, nothing is offered yet.
            onRecommencer={compte === null ? () => { void recommencer(); } : undefined}
            // REDESIGN-R4 R39 — awaited by the offline card, so its button rests while the publish is out.
            onRemettreEnLigne={() => remettreEnLigne()}
            // Her sales from the offline card: the state the accueil's « Toutes mes ventes » reaches (accueil, then ventes).
            onVoirVentes={() => toHub('ventes')}
            onListStorefronts={listOnline}
            serviceUnconfigured={service === null}
            // PERSONNALISER-REAL-1 — HER shop, read back from the service, and the
            // save that persists every edit. A null read (not live yet) leaves the
            // screens on their local draft, which the K1 note states plainly.
            storefront={storefrontVu}
            // REDESIGN-R4 R26 — her shop as the service stores it, beside the
            // view above (which carries a waiting change): each K1 row says
            // whether ITS part waits on the phone.
            stocke={liveStorefront ?? undefined}
            // REDESIGN-R4 R27/R35/R36 — a refused save answers only `false`; the
            // sentence this App chose for it (its toast) is shown on the screen.
            toastApp={toast}
            onSaveIdentity={saveIdentity}
            identiteEnAttente={identiteEnAttente}
            savesPersist={liveStorefront !== null && liveStorefront !== undefined}
            // Her shop EXISTS (the admin list saw it) but its settings have not
            // loaded yet — a different sentence from « you are not online yet ».
            shopIsLive={liveShop !== null && liveShop !== undefined}
            // PERSONNALISER-MEDIA-1 — the real upload. Absent ⇒ the cover slot
            // stays inert rather than opening a picker that leads nowhere.
            onUploadCover={uploadCover}
            onUploadAvatar={uploadAvatar}
            // PERSONNALISER-PARITY-1 round 2 (verifier blocker B1) — the catalog
            // joins the SERVICE's curatedItems against the live offers. The first
            // version joined against `vitrineLive` — the SESSION-LOCAL event log,
            // initialized empty on every launch and never hydrated — so after any
            // relaunch her real pids resolved to nothing and K5 was blank: the
            // exact defect the slice claimed to close, surviving it. curatedItems
            // is the service's persisted truth; offers is the live supply detail.
            // No liveStorefront yet ⇒ undefined ⇒ the demo/seed fallback.
            catalog={
              liveStorefront === null || liveStorefront === undefined
                ? undefined
                : offers
                    .filter((o) => liveStorefront.curatedItems.includes(o.productVersionId))
                    .map((o) => ({
                      pid: o.productVersionId,
                      name: o.productName,
                      priceFcfa: viewOfOffer(o).client,
                      inStock: o.available > 0,
                      assetRefs: o.assetRefs,
                    }))
            }
            // RESELLER-UX-1 item 6 — her shop's REAL slug, read back from the
            // service; null/undefined ⇒ not live (or not yet known), so the
            // publish CTA shows and « voir » keeps the listing fallback.
            liveSlug={liveShop?.slug}
            onOpenBoutique={(slug) => {
              // Opens HER PUBLIC PAGE — the same URL a cliente gets. Read-back
              // slug only; best-effort open (a browserless device is not an error).
              void Linking.openURL(boutiqueShareUrl(slug)).catch(() => undefined);
            }}
          />
        )}
        {/* APERÇU-CLIENTE RETIRÉ (founder order 2026-08-03: « on ma vitrine
            remove the aperçu cliente screen and its button »). The screen that
            stood here was a REPLICA of the cliente view, drawn from the same
            offers with a neutral crown — a second thing claiming to be the shop
            page. « Voir comme cliente » inside Personnaliser already opens the
            REAL page once the shop is live, which is the view that cannot drift.
            Removing the replica removes the only copy that could. */}
        {/* ── LE CERCLE (SP9, scoped override — UI + certified mock) ── */}
        {screen === 'cercle' && (
          <CercleHub
            ctl={cercle}
            onToast={setToast}
            go={(s2) => { if (s2 === 'lien') setShareCampBadge(true); go(s2); }}
          />
        )}
        {screen === 'campnew' && (
          <CampWizard
            ctl={cercle}
            onClose={back}
            onToast={setToast}
            onLaunched={() => { cercle.resetDraft(); setShareCampBadge(true); go('lien'); }}
          />
        )}
        {screen === 'campaign' && (
          <CampaignActive ctl={cercle} onBack={back} onPack={() => { setShareCampBadge(true); go('lien'); }} />
        )}
        {screen === 'funding' && <CampaignFunding ctl={cercle} onBack={back} onToast={setToast} />}
        {screen === 'reput' && <CercleReputation onBack={back} />}
        {screen === 'membres' && <CercleMembres onBack={back} />}
        {/* ── PROFIL-REVENDEUR-1 / PROFIL-PRO-1 — her page: the hub, then one leaf per task ── */}
        {screen === 'profil' && (
          <EcranProfil
            compte={compte}
            profil={profil}
            onRecharger={rechargerProfil}
            onInfos={() => go('profil-infos')}
            onRayons={() => go('profil-rayons')}
            onMdp={() => go('profil-mdp')}
            envoisResume={
              !fileOuverte
                ? t(listePerdue ? 'profil.envois_perdue' : 'profil.envois_lecture')
                : resumeEnvois(envoisR4(attentes)).map((p) => (p.n === undefined ? t(p.key) : tf(p.key, { n: String(p.n) }))).join(' ')
            }
            onEnvois={() => {
              setResultatEnvois(null);
              go('profil-envois');
            }}
            onDeconnexion={() => setDeconnexionDemandee(true)}
          />
        )}
        {screen === 'profil-infos' && (
          <EcranProfilInfos compte={compte} profil={profil} onRecharger={rechargerProfil} onSauver={sauverProfil} onRetour={() => retourDe('profil-infos')} />
        )}
        {screen === 'profil-rayons' && (
          <EcranProfilRayons
            compte={compte}
            profil={profil}
            rayons={categoriesPresentes(offers)}
            onRecharger={rechargerProfil}
            onSauver={sauverProfil}
            onRetour={() => retourDe('profil-rayons')}
          />
        )}
        {screen === 'profil-mdp' && (
          <EcranProfilMdp compte={compte} profil={profil} onRecharger={rechargerProfil} onSauver={sauverProfil} onRetour={() => retourDe('profil-mdp')} />
        )}
        {/* REDESIGN-R4 R59 — her outbox: hers only (the file shows its titulaire's entries). */}
        {screen === 'profil-envois' && (
          <EcranEnvois
            envois={envoisR4(attentes)}
            ouverte={fileOuverte}
            perdue={listePerdue}
            rejeu={rejeu}
            dejaParti={(pid) => fileAttente.current?.dejaParti(pid) ?? false}
            nomDe={nomAttente}
            raisonKey={raisonEchecKey}
            resultatKey={resultatEnvois}
            onVerifier={() => {
              setResultatEnvois(null);
              void rejouer().then((b) => setResultatEnvois(b === null ? 'envois.resultat_pas_maintenant' : resultatVerification(b)));
            }}
            onAbandonner={setAbandonDemande}
            onRetirer={annulerAttente}
          />
        )}
        {/* REDESIGN-R4 phase 1 — R07 « Votre première boutique ». Five rows,
            each a fact the app already holds; nothing here gates anything.
            ONE primary action: the first of her shop steps not done yet.
            « Passer pour le moment » leaves it; the accueil card brings her
            back until she hides it. */}
        {screen === 'premiere-boutique' && (
          <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
            <View style={styles.departNote}>
              <Text style={styles.departNoteTexte}>{t('depart.note')}</Text>
            </View>
            <View style={styles.entreeCarte}>
              <Text style={styles.cardTitle}>{t('depart.liste_titre')}</Text>
              {etapesDepart.map((e) => (
                <View key={e.cle} style={styles.profilRang}>
                  {e.etat === 'confirme' || e.etat === 'lance' ? (
                    <IconCoche size={dimension.iconSizePx.listRow} color={shopColour.primary} />
                  ) : (
                    <View style={styles.departAnneau} />
                  )}
                  <View style={styles.profilRangTexte}>
                    <Text style={e.cle === suiteDepart ? styles.profilRangTitre : styles.departRangTitre}>{t(ETAPE_KEY[e.cle])}</Text>
                    <Text style={styles.profilAide}>{t(ETAT_KEY[e.etat])}</Text>
                  </View>
                </View>
              ))}
            </View>
            <PrimaryButton
              label={t(
                suiteDepart === 'perso' ? 'depart.etape_perso'
                : suiteDepart === 'produit' ? 'depart.action_produit'
                : suiteDepart === 'partage' ? 'depart.etape_partage'
                : 'depart.action_fini',
              )}
              onPress={() => {
                if (suiteDepart === 'perso') return go('personnaliser');
                if (suiteDepart === 'produit') return go('opportunites');
                // REDESIGN-R4 R43 — « Partager ma boutique » opens her shop's own
                // sharing page: her link, no product to pick first.
                if (suiteDepart === 'partage') return go('boutique-partage');
                back();
              }}
            />
            {suiteDepart !== null && <GhostButton label={t('depart.passer')} onPress={back} />}
          </ScrollView>
        )}
      </View>
      </ScreenTransition>
      </KeyboardAvoidingView>

      {/* the toast — the toggle/add confirmations (auto-clears); pointerEvents none
          so it never eats a tap. Honest, brief, above the chrome. */}
      {toast !== null && (
        <View style={[styles.toast, { bottom: styles.toast.bottom + basSur }]} pointerEvents="none">
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}

      {/* Note vocale — the per-product record sheet (opened from a card mic). */}
      <VoiceNoteSheet product={voiceSheet} ctl={voice} onClose={() => setVoiceSheet(null)} />
      {/* RESELLER-UX-2 — every product photo's full gallery (fiche héro + Ma
          Vitrine card both open it; refs carry the hero AND the proof shot). */}
      <PhotoGallery product={gallery} onClose={() => setGallery(null)} />
      {/* REDESIGN-R4 R12 — the filters sheet over Opportunités; the list
          behind keeps its place whatever she does here. */}
      <FeuilleFiltres
        ouverte={filtresOuverts ? { rayon: catActive, filtres: filtresOpp } : null}
        rayons={categoriesOpp}
        libelle={labelCategorie}
        onAppliquer={(choix) => {
          setCatFiltre(choix.rayon);
          setFiltresOpp(choix.filtres);
          setFiltresOuverts(false);
        }}
        onAnnuler={() => setFiltresOuverts(false)}
      />

      {/* REDESIGN-R4 R60 — the one question before a waiting send is let go.
          A send that leaves meanwhile closes it: nothing is left to abandon. */}
      <ConfirmAbandon
        action={(() => {
          const e = abandonDemande === null ? undefined : attentes.find((x) => x.pid === abandonDemande && x.status === 'pending');
          return e === undefined ? null : texteAction(e, nomAttente);
        })()}
        dejaParti={abandonDemande !== null && (fileAttente.current?.dejaParti(abandonDemande) ?? false)}
        rejeu={rejeu}
        onConfirmer={() => {
          // A pass may have started since the last render: the question stays
          // open and says so on the next one, the send untouched.
          if (rejouEnCours.current) return;
          const pid = abandonDemande;
          setAbandonDemande(null);
          if (pid !== null) annulerAttente(pid);
        }}
        onGarder={() => setAbandonDemande(null)}
      />
      {/* REDESIGN-R4 R61 — « Me déconnecter ? » before the phone forgets her session. */}
      <ConfirmDeconnexion
        ouverte={deconnexionDemandee}
        nAttente={envoisR4(attentes).nAttente}
        onConfirmer={() => {
          setDeconnexionDemandee(false);
          void deconnecter();
        }}
        onRester={() => setDeconnexionDemandee(false)}
      />

      {/**
        * BANDEAUX-RETIRÉS (founder order 2026-08-14): « On Shop+ remove the
        * demo banner at bottom ». The strip that stood here carried « Données
        * d'essai », the build stamp, the resolved storefront host, the
        * operator line (key PRESENCE + feed state) and « Recommencer la
        * démo » — operator and developer chrome, which the operator line's
        * own comment had already marked for deletion at onboarding.
        *
        * WHAT HE LOSES, NAMED IN THE JOURNAL RATHER THAN DISCOVERED LATER:
        * that operator line was the ONLY place the feed's true state showed,
        * because the empty card deliberately wears the same face for
        * unconfigured, 401, unreachable and genuinely-empty. Diagnosing a
        * blank Opportunités now needs the service, not the screen.
        */}

      {HUBS.includes(screen) && (
        <TabBar
          items={[
            { key: 'accueil', icon: <IconAccueil size={dimension.iconSizePx.tab} color={navColor(screen === 'accueil')} />, label: t('nav.tab_accueil'), active: screen === 'accueil', onPress: () => toHub('accueil') },
            { key: 'opportunites', icon: <IconProduits size={dimension.iconSizePx.tab} color={navColor(screen === 'opportunites')} />, label: t('nav.tab_opportunites'), active: screen === 'opportunites', onPress: () => toHub('opportunites') },
            { key: 'vitrine', icon: <IconVitrine size={dimension.iconSizePx.tab} color={navColor(screen === 'vitrine')} />, label: t('nav.tab_vitrine'), active: screen === 'vitrine', onPress: () => toHub('vitrine') },
            // REDESIGN-R4 R49 — « Ventes »: her sales first, « Mes gains » one tap away on the same tab.
            { key: 'ventes', icon: <IconGains size={dimension.iconSizePx.tab} color={navColor(screen === 'ventes' || screen === 'gains')} />, label: t('nav.tab_ventes'), active: screen === 'ventes' || screen === 'gains', onPress: () => toHub('ventes') },
            { key: 'profil', icon: <IconProfil size={dimension.iconSizePx.tab} color={navColor(screen === 'profil')} />, label: t('nav.tab_profil'), active: screen === 'profil', onPress: () => toHub('profil') },
          ]}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: sharedColour.paper },
  // POLICE-MESURE — the few frames before the faces land: the app's own
  // paper, nothing on it. Never a spinner: at this length one would flash.
  attentePolices: { flex: 1, backgroundColor: sharedColour.paper },
  /**
   * OPPORTUNITÉS-BLANC — the white ground for the opportunités hub ONLY,
   * composed OVER `screen` (never replacing it), so every other hub keeps the
   * warm paper untouched. `card` is the system's own white — and it is ALSO
   * what the product tiles are filled with, which is the honest trade of this
   * change: the tile's FILL stops separating it from the ground entirely
   * (1.15:1 → 1.00:1), so the card is drawn by its hairline and its
   * photograph alone. The hairline itself gains against white rather than
   * losing (1.10:1 → 1.26:1 — measured, both pinned in
   * `test/opportunites-blanc.test.ts`), but 1.26:1 is faint on a hot phone in
   * sunlight: the reference this came from carries full-bleed photography
   * where ours carries a tinted art block, so the card edge is the thing to
   * judge with eyes on a real screen, not with a ratio.
   */
  screenBlanc: { backgroundColor: sharedColour.card },
  content: { flex: 1 },
  // FULL-BLEED SCROLL (founder ruling — the « small window » defect): the screen
  // IS the scroll surface (flex:1, edge-to-edge under the chrome); the padding
  // lives in the scroll CONTENT and footers scroll with it. No nested scroll
  // container, no fixed sub-region.
  screenScroll: { flex: 1 },
  scrollBody: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxl, gap: spacing.md },
  scrollList: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxl, gap: spacing.sm },
  // In-scroll header/footer wrappers (list screens) — spacing lives with the content.
  scrollHead: { gap: spacing.md, paddingBottom: spacing.sm },
  // RESELLER-PHOTOS-1 — the photograph fills its art container; every container
  // already clips (overflow hidden) and carries the token radius.
  artPhoto: { width: '100%', height: '100%' },
  // OPPORTUNITES-LEGER-1 — the clip surface over the tile's photograph: the
  // same frame, laid on top, so the photograph underneath never unmounts.
  oppTileClip: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  // FILE-ATTENTE-1 — the waiting card's chip row, and the banner: the warm
  // pending pair (warnBg / warnFgAlt), the family's own « in progress » tone.
  attenteChipRow: { flexDirection: 'row' },
  attenteBandeau: { gap: spacing.sm, backgroundColor: sharedColour.warnBg },
  attenteTexte: {
    color: sharedColour.warnFgAlt,
    fontFamily: TEXT_FAMILY,
    fontSize: rmax(t2.scale.body.size),
  },
  attenteEnvoyer: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: touch.minTargetPx,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.buttonSecondary.max,
    borderWidth: interaction.hairline.thin,
    borderColor: sharedColour.hairlineStrong,
    backgroundColor: sharedColour.card,
  },
  attenteEnvoyerLabel: {
    color: shopColour.deep,
    fontFamily: TEXT_FAMILY_BOLD,
    fontSize: rmax(t2.scale.body.size),
    fontWeight: '700',
  },
  attenteEchec: { gap: spacing.xs, paddingTop: spacing.sm },
  attenteEchecNom: {
    color: sharedColour.ink,
    fontFamily: TEXT_FAMILY_BOLD,
    fontSize: t2.scale.row.size,
    fontWeight: '700',
  },
  // RESELLER-UX-1 item 2 — the one money card on the fiche: three named rows.
  ficheMoneyCard: { gap: spacing.sm },
  // REDESIGN-R4 R14/R18 — a named line of « Votre offre » (label left, figure
  // right), the waiting card's calm notice, and the receipt's check + title.
  ficheLigne: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: touch.minTargetPx, borderBottomWidth: interaction.hairline.medium, borderBottomColor: sharedColour.hairline },
  ficheLigneLibelle: { flex: 1, color: sharedColour.body, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  ficheLigneMontant: { flexShrink: 1, textAlign: 'right', color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght), fontVariant: ['tabular-nums'] },
  ficheEncart: { backgroundColor: sharedColour.warnBg, borderRadius: rmax(radius.buttonSecondary), padding: spacing.md },
  ficheEncartTexte: { color: sharedColour.warnFg, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  ficheIssueTete: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  // ── ACCUEIL frame (planche L54–110) — sizes snap to the v2 type scale (token fidelity). ──
  pressed: { opacity: interaction.pressedOpacity, transform: [{ scale: interaction.pressScale }] },
  monogram: {
    width: spacing.xl + spacing.lg,
    height: spacing.xl + spacing.lg,
    borderRadius: rmax(radius.art),
    backgroundColor: shopColour.primary,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  monogramText: { color: shopColour.onPrimary, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.row.size), fontWeight: w(t2.scale.view.wght) },
  homeSubRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  enLigne: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 0 },
  enLigneMot: { color: shopColour.primary, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.pill.size), fontWeight: w(t2.scale.pill.wght) },
  homeSubName: { flexShrink: 1, color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  // `flexShrink: 1` because this sits in a ROW (`homeSubRow`) where RN's
  // default shrink of 0 would paint a long quartier past the screen edge.
  homeSubZone: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size), flexShrink: 1 },
  greeting: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: t2.scale.screen.size, fontWeight: w(t2.scale.screen.wght) },
  homeTagline: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  // ACCESS-GATE-1 — the entrance. Generous, centred, nothing else on it.
  accesEcran: { flex: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.xxl, gap: spacing.md },
  accesDefile: { paddingHorizontal: spacing.lg, paddingTop: spacing.xxl, paddingBottom: spacing.xxl, gap: spacing.md },
  accesTitre: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: t2.scale.screen.size, fontWeight: w(t2.scale.screen.wght) },
  accesSous: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: t2.scale.pill.size },
  accesMessage: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: t2.scale.pill.size },
  // ENTREE-POLI-1 (founder 2026-09-05: « go with A ») — the entrance as ONE
  // white card on the paper: a label above every field, the WhatsApp note in
  // green, the chosen rayons ticked in plum, and a two-step rail that says
  // what comes after. Every number below is a token ON the scale (the
  // verifier's MAJOR, handled once: no `token + 2` offsets).
  entreeContenu: { paddingHorizontal: spacing.lg, paddingTop: spacing.xxl - spacing.xs, paddingBottom: spacing.xxl, gap: spacing.lg },
  entreeEntete: { gap: spacing.sm },
  entreeSous: { color: sharedColour.body, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  rail: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  railEtape: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  railBulle: { width: spacing.xl, height: spacing.xl, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: interaction.hairline.strong, borderColor: sharedColour.hairlineStrong },
  railBulleOn: { backgroundColor: shopColour.primary, borderColor: shopColour.primary },
  railBulleFait: { backgroundColor: sharedColour.okBg, borderColor: sharedColour.okBg },
  railBulleTexte: { color: sharedColour.sub, fontFamily: TEXT_FAMILY_BOLD, fontSize: t2.scale.pill.size, fontWeight: w(t2.scale.pill.wght) },
  railBulleTexteOn: { color: shopColour.onPrimary },
  railLabel: { flexShrink: 1, color: sharedColour.sub, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.caps.size), fontWeight: w(t2.scale.caps.wght), letterSpacing: rmax(t2.scale.caps.size) * CAPS_TRACK, textTransform: 'uppercase' },
  railLabelOn: { color: sharedColour.ink },
  railLabelFait: { color: sharedColour.okFg },
  railTrait: { flex: 1, height: interaction.hairline.strong, borderRadius: radius.pill, backgroundColor: sharedColour.hairlineStrong },
  railTraitFait: { backgroundColor: sharedColour.okBg },
  entreeCarte: { backgroundColor: sharedColour.card, borderWidth: interaction.hairline.thin, borderColor: sharedColour.hairline, borderRadius: radius.card, paddingHorizontal: spacing.lg, paddingVertical: spacing.lg, gap: spacing.lg },
  carteTrait: { height: interaction.hairline.thin, backgroundColor: sharedColour.hairline },
  champ: { gap: spacing.sm },
  champLabel: { color: sharedColour.sub, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.caps.size), fontWeight: w(t2.scale.caps.wght), letterSpacing: rmax(t2.scale.caps.size) * CAPS_TRACK, textTransform: 'uppercase' },
  champInput: { minHeight: touch.minTargetPx, borderWidth: interaction.hairline.medium, borderColor: sharedColour.hairlineInput, borderRadius: rmax(radius.buttonSecondary), paddingHorizontal: spacing.md, color: sharedColour.ink, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size), backgroundColor: sharedColour.paper },
  telRangee: { flexDirection: 'row', alignItems: 'stretch', minHeight: touch.minTargetPx, borderWidth: interaction.hairline.medium, borderColor: sharedColour.hairlineInput, borderRadius: rmax(radius.buttonSecondary), backgroundColor: sharedColour.paper, overflow: 'hidden' },
  telPrefixe: { paddingHorizontal: spacing.md, justifyContent: 'center', borderRightWidth: interaction.hairline.medium, borderRightColor: sharedColour.hairlineInput },
  telPrefixeTexte: { color: shopColour.deep, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  telInput: { flex: 1, minHeight: touch.minTargetPx, paddingHorizontal: spacing.md, color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size) },
  mdpInput: { flex: 1, minHeight: touch.minTargetPx, paddingHorizontal: spacing.md, color: sharedColour.ink, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  mdpBascule: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: touch.minTargetPx, paddingHorizontal: spacing.md, borderLeftWidth: interaction.hairline.medium, borderLeftColor: sharedColour.hairlineInput },
  mdpBasculeTexte: { color: shopColour.deep, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.caps.size), fontWeight: w(t2.scale.caps.wght), letterSpacing: rmax(t2.scale.caps.size) * CAPS_TRACK, textTransform: 'uppercase' },
  noteVerte: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: sharedColour.okBg, borderRadius: rmax(radius.buttonSecondary), paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  noteVerteTexte: { flex: 1, color: sharedColour.okFg, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  noteVerteTitre: { color: sharedColour.okFg, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  // REDESIGN-R4 phase 1 — the checklist's calm note (soft ground, deep text),
  // the open ring of a step not done, and a row title at body weight (the
  // NEXT step alone takes the bold row title).
  departNote: { backgroundColor: shopColour.soft, borderRadius: rmax(radius.buttonSecondary), paddingVertical: spacing.md, paddingHorizontal: spacing.md },
  departNoteTexte: { color: shopColour.deep, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size) },
  departAnneau: { width: dimension.iconSizePx.listRow, height: dimension.iconSizePx.listRow, borderRadius: radius.pill, borderWidth: interaction.hairline.strong, borderColor: sharedColour.hairlineInput },
  departRangTitre: { color: sharedColour.ink, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.row.size) },
  chipRangee: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  lienRangee: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, minHeight: touch.minTargetPx },
  lienTexte: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  lienAction: { color: shopColour.primary, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  confianceRangee: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  confianceTexte: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  codeInput: { minHeight: dimension.controlHeightPx.primaryButton, borderWidth: interaction.hairline.medium, borderColor: sharedColour.hairlineInput, borderRadius: rmax(radius.buttonSecondary), paddingHorizontal: spacing.lg, color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.view.size), fontWeight: w(t2.scale.view.wght), letterSpacing: rmax(t2.scale.view.size) * CAPS_TRACK, backgroundColor: sharedColour.paper, fontVariant: ['tabular-nums'] },
  // EN-LIGNE-1 — the closed-shop card on the accueil (it was ACCUEIL-HONESTY-1's
  // no-figure block until the R4 home put her gains in their own card).
  ledgerSilence: { gap: spacing.xs, alignItems: 'flex-start' },
  // REDESIGN-R4 R08/R09 — the accueil's cards: one subject each, the card's
  // own content gap, the button filling the card's width.
  accueilCarte: { gap: spacing.sm },
  // REDESIGN-R4 R50 — the sale's product photograph (as on her rows) and one fact per line.
  venteDetailPhoto: { width: touch.minTargetPx + spacing.lg, height: touch.minTargetPx + spacing.lg, borderRadius: rmax(radius.buttonSecondary), backgroundColor: shopColour.soft },
  venteFait: { gap: spacing.xs, paddingVertical: spacing.xs, borderBottomWidth: interaction.hairline.thin, borderBottomColor: sharedColour.hairline },
  accueilGainRang: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: touch.minTargetPx },
  accueilGainLibelle: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  accueilGainMontant: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.row.size), fontWeight: w(t2.scale.row.wght), fontVariant: ['tabular-nums'] },
  ledgerCardSub: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: t2.scale.pill.size },
  homeSaleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: sharedColour.card,
    borderRadius: radius.tile,
    borderWidth: interaction.hairline.thin,
    borderColor: sharedColour.hairline,
    padding: spacing.md,
  },
  artTile: {
    width: touch.minTargetPx,
    height: touch.minTargetPx,
    borderRadius: rmax(radius.art),
    backgroundColor: shopColour.soft,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  artTileStripe: { position: 'absolute', bottom: 0, left: 0, right: 0, height: interaction.hairline.strong, backgroundColor: shopColour.gold },
  homeSaleBody: { flex: 1, minWidth: 0, gap: spacing.xs },
  homeSaleTitle: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.row.size), fontWeight: w(t2.scale.row.wght) },
  // ── OPPORTUNITÉS frame (planche L110–138) ──
  // Shared in-content screen heading (Bricolage 800/28) — the display type lands.
  screenTitle: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: t2.scale.screen.size, fontWeight: w(t2.scale.screen.wght) },
  oppHead: { gap: spacing.xs, paddingBottom: spacing.md },
  // REDESIGN-R4 R11 — the search field and the « Filtres » chip on one row.
  oppOutils: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.sm },
  oppRecherche: { flex: 1 },
  oppSub: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  // The compact row — STILL the ventes/detail row idiom (those screens list
  // transactions, not photography; their small art goes through `artTile`).
  oppRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: sharedColour.card,
    borderRadius: radius.tile,
    borderWidth: interaction.hairline.thin,
    borderColor: sharedColour.hairline,
    padding: spacing.md,
  },
  // RESELLER-UX-3 — the MARKETPLACE GRID (founder reference, 2026-07-27): two
  // columns of photo-first tiles, SQUARE cover photos edge-to-edge (the square
  // frame is what makes cover honest — it barely trims), compact named detail
  // under. Replaces the single-column card of UX-2.
  /**
   * RESELLER-UX-4 — THE WIDER OPPORTUNITÉS GRID (founder reference 2026-08-03).
   *
   * He sent a two-up marketplace grid whose cards run nearly edge-to-edge and
   * asked for « card sizes to be like this ». The card was already half-width;
   * what made his reference's cards bigger was the CHROME AROUND them, not the
   * column count. So the two numbers that decide card width come down — outer
   * padding `lg`→`xs`, gutter `md`→`xs` — and the photograph, being square,
   * grows in BOTH dimensions with it.
   *
   * FOUNDER OVERRIDE, LOGGED (§6): I first stopped at `spacing.sm`, arguing §5's
   * « generous whitespace even on small screens ». He answered « you can make
   * the spacing scale to be like the reference ». His call, and it costs nothing
   * I was right about: `spacing.xs` is a REAL STEP ON OUR SCALE, so the tighter
   * grid is still token-pure — no snowflake value entered the app to get here.
   *
   * MEASURED, not eyeballed, on a 390pt phone:
   *   original  390 − (16×2) − 12 = 346 ⇒ 173pt card (44.4%)
   *   interim   390 − ( 8×2) −  8 = 366 ⇒ 183pt card (46.9%)
   *   NOW       390 − ( 4×2) −  4 = 378 ⇒ 189pt card (48.5%) · 189×189 photo
   * The reference measures ~206pt of a 428pt screen = 48.1%. We are within half
   * a point of it, which is as close as arithmetic on this scale can land.
   */
  oppGrid: { paddingHorizontal: spacing.xs, paddingTop: spacing.sm, paddingBottom: spacing.xxl, gap: spacing.sm },
  /**
   * RESELLER-UX-5 — the two INDEPENDENT column stacks (founder correction: the
   * cards must NOT line up across the two columns). `oppColumns` is the pair
   * side by side with the gutter between them; each `oppColumn` is a stack whose
   * cards sit directly under one another. Nothing here aligns anything to the
   * other column — that absence IS the feature, and it is why the old
   * `oppGridRow` (a FlatList row wrapper) no longer exists.
   */
  oppColumns: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  oppColumn: { flex: 1, gap: spacing.xs },
  oppTile: {
    // RESELLER-UX-5 — `flex: 1` REMOVED, and this is a correctness fix, not
    // tidying. It used to give the tile its half-width as a child of a flex ROW.
    // The tile is now a child of a COLUMN, where flex governs the MAIN axis =
    // HEIGHT: leaving it would have asked every card to share the column's
    // height and stretch, which is precisely the row-locked look the founder
    // asked me to remove. Width now comes from the column's own `flex: 1`, and
    // the card fills it by the default cross-axis stretch. Height is the card's
    // content — which is what lets the two columns fall out of step.
    backgroundColor: sharedColour.card,
    borderRadius: radius.tile,
    borderWidth: interaction.hairline.thin,
    borderColor: sharedColour.hairline,
    overflow: 'hidden',
  },
  oppTileArt: {
    width: '100%',
    // CADRE — NO `aspectRatio` HERE ANY MORE (founder order 2026-08-03: « Drop
    // the square rule »). The ratio is supplied per card at the call site from
    // the photograph's own measured shape, because a value pinned in the
    // stylesheet is by definition the same for every product — which is exactly
    // what kept the two columns in lockstep. The fiche héro and the Ma Vitrine
    // card KEEP their square: this order was about the opportunités stagger,
    // and those two surfaces were not in it.
    backgroundColor: shopColour.soft,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // RESELLER-UX-5 — the odd-count ghost spacer is DELETED, not orphaned. It
  // existed to stop a lone last tile stretching across its ROW; there are no
  // rows any more, so an odd count just ends one column a card early, which is
  // the staggered look the founder asked for. Left in place it would have been
  // dead style nobody could explain in six months.
  oppTileName: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: '700', lineHeight: rmax(t2.scale.body.size) * 1.3 },
  oppTileBase: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size), fontVariant: ['tabular-nums'] },
  // RESELLER-UX-4 — the text block tightens by one step (`md`→`sm`) so the
  // PHOTOGRAPH holds more of the taller card, which is what the founder's
  // reference actually looks like. NOTHING IS REMOVED to buy that room: the
  // net line, the base whisper, the source mark and the épuisé chip are each
  // a standing ruling, and dropping one to win pixels would be me editing his
  // product. Padding is the only thing here that was never load-bearing.
  oppCardBody: { padding: spacing.sm, gap: spacing.xs },
  // The thumbnail strip (fiche + Ma Vitrine) — every capture visible, the
  // reference's « Photos 1/6 » made tangible. Square thumbs, hairline, the
  // active one keylined in the shop accent on the fiche.
  thumbRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  thumb: {
    width: touch.minTargetPx + spacing.sm,
    height: touch.minTargetPx + spacing.sm,
    borderRadius: rmax(radius.art),
    borderWidth: interaction.hairline.thin,
    borderColor: sharedColour.hairline,
    overflow: 'hidden',
    backgroundColor: shopColour.soft,
  },
  thumbOn: { borderColor: shopColour.primary, borderWidth: interaction.hairline.strong },
  // Net-forward money line (SP-I04/I12 net-first) — deep, bold, tabular.
  // BROWSE-SUPPLY-1 — THE SOURCE MARK. A provenance chip, not a location line: a
  // place answers WHERE and a source answers WHOSE, so this reads as a mark rather
  // than an address. Same pill family as the vitrine's « livré par Séra » (soft
  // surface, radius 99, small bold caps-weight text) and DELIBERATELY QUIETER than
  // « Vérifiée » — Shop+ is offering these goods, not vouching for them, and that
  // distinction is what the hub-assurance slice exists to protect.
  // CATEGORIES-OPPORTUNITES-1 — the rayons row: quiet pills, the active one
  // filled in the shop accent (the tabActive/tabLabelActive pairing, worn as
  // pills). 44px min height keeps the touch floor on a horizontal row.
  // RAYONS-REVENDEUR-1 — the signup picker: the CO-1 pills, wrapped instead
  // of scrolled (a form reads top to bottom; a hidden overflow would hide
  // choices she is asked to make).
  compteRayonsTitre: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  compteRayonsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.xs },
  oppFiltres: { marginBottom: spacing.md, flexGrow: 0 },
  oppFiltresRow: { gap: spacing.xs, paddingRight: spacing.lg, alignItems: 'center' },
  oppChip: { minHeight: touch.minTargetPx, justifyContent: 'center', borderRadius: radius.pill, borderWidth: interaction.hairline.strong, borderColor: shopColour.soft, backgroundColor: sharedColour.card, paddingHorizontal: spacing.md },
  oppChipOn: { backgroundColor: shopColour.soft, borderColor: shopColour.primary },
  oppChipText: { color: sharedColour.sub, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.pill.size), fontWeight: w(t2.scale.pill.wght) },
  oppChipTextOn: { color: shopColour.deep },
  oppSourcePill: { alignSelf: 'flex-start', borderRadius: radius.pill, backgroundColor: shopColour.soft, paddingVertical: spacing.xs, paddingHorizontal: spacing.sm, marginTop: spacing.xs },
  oppSourcePillText: { color: shopColour.deep, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.pill.size), fontWeight: w(t2.scale.pill.wght) },
  oppNet: { color: shopColour.deep, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.row.size), fontWeight: w(t2.scale.row.wght), fontVariant: ['tabular-nums'] },
  // ── PARTAGER frame (planche L193–236) — the hero share-card ──
  // PARTAGER art heights per format (planche §4 L74): card 150 · story 250 · affiche 190.
  shareHero: {
    height: touch.minTargetPx * 3 + spacing.xs,
    borderRadius: rmax(radius.art),
    backgroundColor: shopColour.soft,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareHeroGlyph: { color: shopColour.deep, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.heroMoney.size), fontWeight: w(t2.scale.heroMoney.wght) },
  shareHeroPrice: { color: shopColour.deep, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.heroMoney.size), fontWeight: w(t2.scale.heroMoney.wght), fontVariant: ['tabular-nums'] },
  // ── VITRINE frame (planche L239–267) — in-content header (title + name + vérifié) ──
  vitrineHead: { gap: spacing.xs },
  // ── GAINS frame (planche L641–677) — the accent pending hero (magenta card) ──
  gainsHeroCard: { backgroundColor: shopColour.primary, borderColor: shopColour.primary },
  ogBadgeRow: { flexDirection: 'row', paddingTop: spacing.xs },
  ogValidite: {
    color: sharedColour.sub,
    fontFamily: TEXT_FAMILY,
    fontSize: rmax(t2.scale.body.size),
    paddingTop: spacing.xs,
    fontVariant: ['tabular-nums'],
  },
  /* SP6.1 — the ladder. A dormant rung is QUIETER, never hidden: same card,
     same geometry, lower contrast, so the road ahead is visible without
     competing with the money she actually has. */
  gainsPalierSommeil: { opacity: 0.55 },
  gainsMontant: { color: shopColour.deep, fontFamily: DISPLAY_FAMILY, fontSize: t2.scale.cardMoney.size, fontWeight: w(t2.scale.cardMoney.wght), fontVariant: ['tabular-nums' as const] },
  gainsCompte: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  problemeEncart: { gap: spacing.sm },
  message: {
    color: sharedColour.ink,
    fontFamily: TEXT_FAMILY,
    fontSize: rmax(t2.scale.body.size),
  },
  noteLine: {
    color: sharedColour.sub,
    fontFamily: TEXT_FAMILY,
    fontSize: rmax(t2.scale.body.size),
  },
  cardTitle: {
    color: sharedColour.ink,
    fontFamily: DISPLAY_FAMILY,
    fontSize: rmax(t2.scale.view.size),
    fontWeight: w(t2.scale.view.wght),
  },
  linkBox: {
    backgroundColor: sharedColour.dim,
    borderRadius: radius.tile,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: sharedColour.hairlineStrong,
    padding: spacing.lg,
    gap: spacing.xs,
    alignItems: 'center',
  },
  linkText: {
    color: sharedColour.ink,
    fontFamily: TEXT_FAMILY_BOLD,
    fontSize: rmax(t2.scale.row.size),
    fontWeight: w(t2.scale.row.wght),
    textAlign: 'center',
  },
  // WO-7.2b — the on-screen QR. Frame hugs the derived side (alignSelf), sits
  // on the tinted surface so the QR's own paper quiet zone reads as a scannable card.
  qrFrame: {
    alignSelf: 'center',
    backgroundColor: sharedColour.dim,
    borderRadius: radius.tile,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: sharedColour.hairlineStrong,
    padding: spacing.lg,
  },
  qrCaption: { alignItems: 'center', gap: spacing.xs },
  qrLegende: {
    color: sharedColour.sub,
    fontFamily: TEXT_FAMILY,
    fontSize: rmax(t2.scale.body.size),
    textAlign: 'center',
  },
  codeStrong: {
    color: sharedColour.ink,
    fontFamily: DISPLAY_FAMILY,
    fontSize: rmax(t2.scale.view.size),
    fontWeight: w(t2.scale.view.wght),
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  qrRepli: {
    color: sharedColour.sub,
    fontFamily: TEXT_FAMILY,
    fontSize: rmax(t2.scale.body.size),
    textAlign: 'center',
  },
  previewBanner: {
    backgroundColor: sharedColour.dim,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: sharedColour.hairline,
    paddingVertical: spacing.xs,
    alignItems: 'center',
  },
  previewBannerText: {
    color: sharedColour.sub,
    fontFamily: TEXT_FAMILY,
    fontSize: rmax(t2.scale.body.size),
  },
  // ── FICHE frame (planche L140–191) ──
  ficheTierRow: { flexDirection: 'row' },
  ficheHero: {
    // RESELLER-UX-3 — SQUARE product-page héro (was a wide 156px banner: the
    // frame shape that made cover crop badly and contain letterbox).
    width: '100%',
    aspectRatio: 1,
    borderRadius: rmax(radius.art),
    backgroundColor: shopColour.soft,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ficheHeroGlyph: { color: shopColour.deep, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.heroMoney.size), fontWeight: w(t2.scale.heroMoney.wght) },
  ficheTitle: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: t2.scale.cardMoney.size, fontWeight: w(t2.scale.screen.wght) },
  ficheIdentity: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  // R4 sizes — wraps: in a half-width tile on a 320 px phone, « PRIX DE BASE »
  // and a seven-figure price do not fit on one line, and the price was cut by
  // the card's edge. The price drops under its label instead.
  margeHeadRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  margeAmount: { color: shopColour.deep, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.view.size), fontWeight: w(t2.scale.cardMoney.wght), fontVariant: ['tabular-nums'] },
  ficheChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  // ── MA VITRINE frame (planche L239–267) — header row + toggle + tile net ──
  /**
   * PERSONNALISER-LISIBLE — the labelled entry to Personnaliser. Same pill
   * family and same minimum height as the toggle beside it, so the header row
   * still reads as one band; it simply carries a WORD instead of two letters.
   * `flexShrink` lets the label give way before the toggle does on a narrow
   * phone — French is long, and « Personnaliser » must not push the public/
   * private switch off the screen.
   */
  vitrinePersoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: touch.minTargetPx,
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: interaction.hairline.thin,
    borderColor: sharedColour.hairlineStrong,
    backgroundColor: sharedColour.card,
  },
  vitrinePersoLabel: {
    color: sharedColour.ink,
    fontFamily: TEXT_FAMILY_BOLD,
    fontSize: rmax(t2.scale.body.size),
    fontWeight: '700',
  },
  /* VITRINE-RETRAIT — the quiet exit. The touch token's box (CIBLES-TACTILES-1,
     F-45: it was 46 under a comment that said « 44px+ »), no border and no fill:
     reachable and legible, never competing with « Partager », which is what she
     came to do. */
  vitrineRetirer: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: touch.minTargetPx,
    paddingHorizontal: spacing.md,
    marginTop: spacing.xs,
  },
  vitrineRetirerLabel: {
    color: sharedColour.sub,
    fontFamily: TEXT_FAMILY,
    fontSize: rmax(t2.scale.pill.size),
    fontWeight: '600',
  },
  // ── PARTAGER frame (planche L193–236) — select-to-feature + share channels ──
  netCarte: {
    color: shopColour.deep,
    fontFamily: TEXT_FAMILY_BOLD,
    fontSize: rmax(t2.scale.body.size),
    fontWeight: w(t2.scale.row.wght),
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  // ── the toast + the build stamp ──
  toast: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: touch.minTargetPx + spacing.lg,
    backgroundColor: sharedColour.ink,
    borderRadius: radius.tile,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
  },
  toastText: { color: sharedColour.paper, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght), textAlign: 'center' },
  // ── FICHE money line (« Gagnez ≈ {net} net », §4 L70/L72) — net-forward, deep ──
  ficheGagnez: {
    color: shopColour.deep,
    fontFamily: DISPLAY_FAMILY,
    fontSize: t2.scale.cardMoney.size,
    fontWeight: w(t2.scale.cardMoney.wght),
    fontVariant: ['tabular-nums'],
  },
  // ── REDESIGN-R4 R23 — her product's page (the card Ma Vitrine drew before) ──
  monProduit: { gap: spacing.sm },
  monProduitNom: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.view.size), fontWeight: w(t2.scale.view.wght) },
  // ── REDESIGN-R4 R21/R22 — « Mes produits » under her shop's acts ──
  vitrineSection: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.row.size), fontWeight: w(t2.scale.row.wght), marginTop: spacing.md },
  vitrineFiltreVide: { gap: spacing.xs, paddingVertical: spacing.md },
  campagneLigne: { marginTop: spacing.sm, color: shopColour.deep, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size) },
  vitrineVoiceBtn: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    minHeight: touch.minTargetPx, paddingVertical: spacing.sm, paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
    borderRadius: radius.card, borderWidth: interaction.hairline.thin,
    borderColor: sharedColour.hairline, backgroundColor: shopColour.soft,
  },
  vitrineVoiceDisc: {
    width: spacing.xxl, height: spacing.xxl, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center', backgroundColor: shopColour.primary,
  },
  vitrineVoiceTexte: { flex: 1, gap: spacing.xs / 2 },
  vitrineVoiceLabel: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size) },
  vitrineVoiceSous: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  vitrineCardArt: {
    // RESELLER-UX-3 — SQUARE product-page photo on HER card (founder reference).
    width: '100%',
    aspectRatio: 1,
    borderRadius: rmax(radius.art),
    backgroundColor: shopColour.soft,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  vitrineCardGlyph: { color: shopColour.deep, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.heroMoney.size), fontWeight: w(t2.scale.heroMoney.wght) },
  // net-first: her gain is the hero figure on her own vitrine (deep, heroMoney).
  vitrineNetHero: {
    color: shopColour.deep,
    fontFamily: DISPLAY_FAMILY,
    fontSize: rmax(t2.scale.heroMoney.size),
    fontWeight: w(t2.scale.heroMoney.wght),
    fontVariant: ['tabular-nums'],
  },
  // the cliente price — the secondary context line under the net hero.
  // ── PARTAGER format segments (planche piste r14 p4; active = white card) ──
  // ── PROFIL-REVENDEUR-1 / PROFIL-PRO-1 — identity header, the hub's rows, the leaves ──
  profilEntete: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  profilEnteteBody: { flex: 1, minWidth: 0 },
  profilNom: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.view.size), fontWeight: w(t2.scale.view.wght) },
  profilId: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size), fontVariant: ['tabular-nums'] },
  profilCarte: { gap: spacing.sm },
  // CERCLE-PROFIL-1, generalised by PROFIL-PRO-1 to every door on the hub:
  // glyph · title + one quiet line · chevron, sized to the touch law. The
  // title style also heads each shelf of the rayons picker.
  profilRang: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: touch.minTargetPx },
  profilRangTexte: { flex: 1, minWidth: 0, gap: spacing.xs / 2 },
  profilRangTitre: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.row.size), fontWeight: w(t2.scale.row.wght) },
  // The pending state: a row-sized bar where each door will be.
  profilSquelette: { height: touch.minTargetPx, borderRadius: radius.pill },
  profilDeconnexion: { marginTop: spacing.lg },
  // The rayons leaf's sticky footer: the count or the sentence, then the one
  // button, always under her thumb.
  profilPied: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
    gap: spacing.sm,
    borderTopWidth: interaction.hairline.medium,
    borderTopColor: sharedColour.hairlineStrong,
    backgroundColor: sharedColour.card,
  },
  // A refused save: the warm wash of « Accès en pause » (the noteVerte idiom
  // on the warn pair), one calm sentence.
  profilRefus: { backgroundColor: sharedColour.warnBg, borderRadius: rmax(radius.buttonSecondary), paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  profilRefusTexte: { color: sharedColour.warnFg, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  profilChampLabel: { color: sharedColour.sub, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.pill.size), fontWeight: w(t2.scale.pill.wght), marginTop: spacing.xs },
  profilAide: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: t2.scale.pill.size },
  // The margeInput frame, reading-aligned: names and emails read left-to-right
  // (the right-align there is for FIGURES she types toward a total).
  profilInput: {
    minHeight: touch.minTargetPx,
    borderWidth: interaction.hairline.medium,
    borderColor: sharedColour.hairlineInput,
    borderRadius: rmax(radius.buttonSecondary),
    paddingHorizontal: spacing.md,
    color: sharedColour.ink,
    fontFamily: TEXT_FAMILY_BOLD,
    fontSize: t2.scale.row.size,
    backgroundColor: sharedColour.paper,
  },
});

/**
 * RESELLER-ACCOUNTS-1d — THE ENTRANCE, now an account.
 *
 * Two modes on one screen — « Créer mon compte » (nom · email · téléphone ·
 * mot de passe) and « J'ai déjà un compte » (email · mot de passe) — because a
 * woman handed a phone in a market must not hunt across screens for the one
 * she needs. One primary action per mode (§5). Errors name the field and the
 * way out; a refused login is ONE sentence, because the server is not an email
 * oracle and this screen does not paint one.
 *
 * MOT-DE-PASSE-OUBLIE-1 — a third form, reached from the sign-in: the code the
 * Shop+ team gives her by phone, and the password she wants from now on.
 */
/** The country prefix the entrance SHOWS beside her number, never typed: the
 *  service's wa.me normal form (`whatsappDigits`, customer-projection) prefixes
 *  exactly this to an 8-digit number, so what she reads here is what her buyers
 *  will dial. The wire still carries what she typed. */
const INDICATIF_BF = '+226';

/**
 * ENTREE-POLI-1 — the two-step rail at the entrance: « 1 Votre compte », then
 * « 2 Votre code d'accès ». It says what comes after (the trust test: what
 * happens next is always stated), and it is the SAME object on both screens,
 * so the door she reaches after signing up reads as the second half of what
 * she just did, not as a new wall. A label only: it decides nothing.
 */
function RailEntree({ etape }: { etape: 'compte' | 'code' }) {
  const compteFait = etape === 'code';
  return (
    <View style={styles.rail}>
      <View style={styles.railEtape}>
        <View style={[styles.railBulle, compteFait ? styles.railBulleFait : styles.railBulleOn]}>
          {compteFait ? (
            <IconCoche size={dimension.iconSizePx.badge} color={sharedColour.okFg} />
          ) : (
            <Text style={[styles.railBulleTexte, styles.railBulleTexteOn]}>1</Text>
          )}
        </View>
        <Text style={[styles.railLabel, compteFait ? styles.railLabelFait : styles.railLabelOn]}>{t('compte.etape_compte')}</Text>
      </View>
      <View style={[styles.railTrait, compteFait && styles.railTraitFait]} />
      <View style={styles.railEtape}>
        <View style={[styles.railBulle, compteFait && styles.railBulleOn]}>
          <Text style={[styles.railBulleTexte, compteFait && styles.railBulleTexteOn]}>2</Text>
        </View>
        <Text style={[styles.railLabel, compteFait && styles.railLabelOn]}>{t('admission.champ')}</Text>
      </View>
    </View>
  );
}

function EcranCompte({ service, envoi, erreurKey, modeInitial = 'creer', onEnvoi, onErreur, onCompte }: {
  service: CompteServicePort | null;
  envoi: boolean;
  erreurKey: string | null;
  /** SESSION-VIE-1 — the form the entrance opens on. The screen mounts fresh
   *  each time the door closes, so the initial value is the whole contract.
   *  REDESIGN-R4 phase 1 — « creer » now opens on the welcome (R01) first. */
  modeInitial?: 'creer' | 'connexion';
  onEnvoi: (v: boolean) => void;
  onErreur: (k: string | null) => void;
  onCompte: (c: CompteLocal, session: string) => void;
}) {
  // R01 « Votre boutique. Votre avenir. » greets a phone that has never held
  // an account: what Shop+ is and how she gets in, BEFORE any field. A phone
  // whose session ended opens straight on the sign-in (R03), where the
  // sentence above the form says why (SESSION-VIE-1).
  const [mode, setMode] = useState<'bienvenue' | 'creer' | 'connexion' | 'recuperation'>(modeInitial === 'creer' ? 'bienvenue' : 'connexion');
  const [nom, setNom] = useState('');
  const [email, setEmail] = useState('');
  const [tel, setTel] = useState('');
  const [mdp, setMdp] = useState('');
  // ENTREE-POLI-1 (founder 2026-09-05: « mask with the option to view ») — the
  // password is MASKED by default and she can reveal it with one tap; the
  // toggle is the same control in both modes and says what it will do next.
  const [mdpVisible, setMdpVisible] = useState(false);
  // MOT-DE-PASSE-OUBLIE-1 — apart from the password she tried to sign in with.
  const [codeRecup, setCodeRecup] = useState('');
  const [mdpNouveau, setMdpNouveau] = useState('');
  // R02 — when the book refuses a field BY NAME, the sentence names that
  // field and the cursor goes to it (the server's own `field`, never a guess).
  const [champFautif, setChampFautif] = useState<'name' | 'phone' | 'email' | 'password' | 'newPassword' | null>(null);
  const refNom = useRef<TextInputInstance>(null);
  const refTel = useRef<TextInputInstance>(null);
  const refEmail = useRef<TextInputInstance>(null);
  const refMdp = useRef<TextInputInstance>(null);
  const refMdpNouveau = useRef<TextInputInstance>(null);
  // The cursor moves only once the send is over: while it runs the fields are
  // locked (`editable={!envoi}`) and a locked field refuses focus on a phone.
  useEffect(() => {
    if (envoi || champFautif === null) return;
    const ref = champFautif === 'name' ? refNom : champFautif === 'phone' ? refTel : champFautif === 'email' ? refEmail : champFautif === 'newPassword' ? refMdpNouveau : refMdp;
    ref.current?.focus?.();
  }, [champFautif, envoi]);
  // SAISIE-RETOUR-1 — Android's Back on the sign-up or sign-in form returns to
  // the welcome, as « ← Retour » goes back one step inside the app; what she
  // typed stays in the fields. Only the welcome lets the phone leave. While
  // her details are on their way, Back waits, as the locked fields do. The
  // recovery form is one step past the sign-in, so its Back stops there.
  const modeRetour = useRef(mode);
  modeRetour.current = mode;
  const envoiRetour = useRef(envoi);
  envoiRetour.current = envoi;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (service === null || modeRetour.current === 'bienvenue') return false;
      if (envoiRetour.current) return true;
      onErreur(null);
      setChampFautif(null);
      setMode(modeRetour.current === 'recuperation' ? 'connexion' : 'bienvenue');
      return true;
    });
    return () => sub.remove();
  }, [service, onErreur]);

  if (service === null) {
    return (
      <View style={styles.accesEcran}>
        <Text style={styles.accesTitre}>{t('acces.titre')}</Text>
        <Text style={styles.accesMessage}>{t('acces.non_branche')}</Text>
      </View>
    );
  }

  if (mode === 'bienvenue') {
    // Two plain statements and one start. No earnings figure, no promise:
    // the business and the way in, said before she types anything.
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.entreeContenu}>
        <Text style={styles.accesTitre}>{t('bienvenue.titre')}</Text>
        <View style={styles.entreeCarte}>
          <View style={styles.entreeEntete}>
            <Text style={styles.cardTitle}>{t('bienvenue.stock_titre')}</Text>
            <Text style={styles.entreeSous}>{t('bienvenue.stock_texte')}</Text>
          </View>
          <View style={styles.carteTrait} />
          <View style={styles.entreeEntete}>
            <Text style={styles.cardTitle}>{t('bienvenue.acces_titre')}</Text>
            <Text style={styles.entreeSous}>{t('bienvenue.acces_texte')}</Text>
          </View>
        </View>
        <PrimaryButton label={t('bienvenue.commencer')} onPress={() => { onErreur(null); setMode('creer'); }} />
        <Pressable
          onPress={() => { onErreur(null); setMode('connexion'); }}
          accessibilityRole="button"
          style={({ pressed }) => [styles.lienRangee, pressed && styles.pressed]}
        >
          <Text style={styles.lienAction}>{t('compte.deja')}</Text>
          <IconChevron size={dimension.iconSizePx.listRow} color={shopColour.primary} />
        </Pressable>
      </ScrollView>
    );
  }

  const soumettre = () => {
    onEnvoi(true);
    onErreur(null);
    setChampFautif(null);
    void (async () => {
      // REDESIGN-R4 phase 1 (founder card 2026-12-14) — signup carries no
      // rayons any more: they are asked on their own screen after her code.
      const res = mode === 'creer'
        ? await service.inscrire({ name: nom.trim(), email: email.trim(), phone: tel.trim(), password: mdp })
        : mode === 'recuperation'
          ? await service.recuperer(email.trim(), codeRecup.trim(), mdpNouveau)
          : await service.connecter(email.trim(), mdp);
      onEnvoi(false);
      if (res.ok) {
        onCompte(res.compte, res.session);
        return;
      }
      if (res.reason === 'champ_invalide') {
        const f = 'field' in res ? res.field : undefined;
        const nomme = f === 'name' || f === 'phone' || f === 'email' || f === 'password' || f === 'newPassword' ? f : null;
        setChampFautif(nomme);
      }
      onErreur(
        res.reason === 'email_pris' ? 'compte.email_pris'
        : res.reason === 'champ_invalide' ? 'compte.champ_invalide'
        : res.reason === 'refuse' ? (mode === 'recuperation' ? 'compte.recup_refuse' : 'compte.refuse')
        : res.reason === 'trop_vite' ? 'compte.trop_vite'
        : res.reason === 'trop_essais' ? 'compte.trop_essais'
        : res.reason === 'trop_inscriptions' ? 'compte.trop_inscriptions'
        : 'compte.reseau',
      );
    })();
  };

  const pret = mode === 'creer'
    ? nom.trim() !== '' && email.trim() !== '' && tel.trim() !== '' && mdp.length >= 8
    : mode === 'recuperation'
      ? email.trim() !== '' && codeRecup.trim() !== '' && mdpNouveau.length >= 8
      : email.trim() !== '' && mdp !== '';
  const labelFautif = champFautif === 'name' ? t('compte.nom')
    : champFautif === 'phone' ? t('compte.telephone')
    : champFautif === 'email' ? t('compte.email')
    : champFautif === 'password' ? t('compte.mot_de_passe')
    : champFautif === 'newPassword' ? t('profil.mdp_nouveau')
    : null;
  const messages = (
    <>
      {envoi && <Text style={styles.accesMessage}>{t('compte.envoi')}</Text>}
      {!envoi && erreurKey !== null && (
        <Text style={styles.accesMessage}>
          {erreurKey === 'compte.champ_invalide' && labelFautif !== null ? tf('compte.champ_a_revoir', { champ: labelFautif }) : t(erreurKey)}
        </Text>
      )}
    </>
  );

  if (mode === 'recuperation') {
    // Who gives the code and how is said before any field; that her shop stays
    // hers, and that her other phones go out, before she presses.
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.entreeContenu} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <View style={styles.entreeEntete}>
          <Text style={styles.accesTitre}>{t('compte.recup_titre')}</Text>
          <Text style={styles.entreeSous}>{t('compte.recup_sous')}</Text>
        </View>
        <View style={styles.entreeCarte}>
          <View style={styles.champ}>
            <Text style={styles.champLabel}>{t('compte.email')}</Text>
            <TextInput ref={refEmail} style={styles.champInput} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" accessibilityLabel={t('compte.email')} editable={!envoi} />
          </View>
          <View style={styles.champ}>
            <Text style={styles.champLabel}>{t('compte.recup_code')}</Text>
            <TextInput
              style={styles.codeInput}
              value={codeRecup}
              onChangeText={setCodeRecup}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="SPM-"
              accessibilityLabel={t('compte.recup_code')}
              editable={!envoi}
            />
          </View>
          <View style={styles.champ}>
            <Text style={styles.champLabel}>{t('profil.mdp_nouveau')}</Text>
            <View style={styles.telRangee}>
              <TextInput
                ref={refMdpNouveau}
                style={styles.mdpInput}
                value={mdpNouveau}
                onChangeText={setMdpNouveau}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry={!mdpVisible}
                accessibilityLabel={t('profil.mdp_nouveau')}
                editable={!envoi}
              />
              <Pressable
                onPress={() => setMdpVisible((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ selected: mdpVisible }}
                style={({ pressed }) => [styles.mdpBascule, pressed && styles.pressed]}
              >
                <IconOeil size={dimension.iconSizePx.listRow} color={shopColour.deep} />
                <Text style={styles.mdpBasculeTexte}>{t(mdpVisible ? 'compte.cacher' : 'compte.voir')}</Text>
              </Pressable>
            </View>
          </View>
          <Text style={styles.profilAide}>{t('compte.recup_garde')}</Text>
        </View>
        {messages}
        <PrimaryButton label={t('compte.recup_valider')} onPress={soumettre} disabled={envoi || !pret} />
        <Pressable
          onPress={() => { onErreur(null); setChampFautif(null); setMode('connexion'); }}
          disabled={envoi}
          accessibilityRole="button"
          style={({ pressed }) => [styles.lienRangee, pressed && styles.pressed]}
        >
          <Text style={styles.lienAction}>{t('compte.recup_retour')}</Text>
          <IconChevron size={dimension.iconSizePx.listRow} color={shopColour.primary} />
        </Pressable>
      </ScrollView>
    );
  }

  // ENTREE-POLI-1 — one white card holds the form; a label sits ABOVE every
  // field (the placeholder no longer carries the field's name, so a filled
  // field still says what it is); the primary act stands alone under the card.
  // R02 « Créons votre compte » / R03 « Heureuse de vous revoir »: each form
  // says which one it is in its own title.
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.entreeContenu} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <View style={styles.entreeEntete}>
        <Text style={styles.accesTitre}>{t(mode === 'creer' ? 'compte.creer_titre' : 'compte.connexion_titre')}</Text>
        <Text style={styles.entreeSous}>{t(mode === 'creer' ? 'compte.creer_sous' : 'compte.connexion_sous')}</Text>
      </View>
      {mode === 'creer' && <RailEntree etape="compte" />}

      <View style={styles.entreeCarte}>
        {mode === 'creer' && (
          <>
            <View style={styles.champ}>
              <Text style={styles.champLabel}>{t('compte.nom')}</Text>
              <TextInput ref={refNom} style={styles.champInput} value={nom} onChangeText={setNom} autoCorrect={false} accessibilityLabel={t('compte.nom')} editable={!envoi} />
            </View>
            <View style={styles.champ}>
              <Text style={styles.champLabel}>{t('compte.telephone')}</Text>
              <View style={styles.telRangee}>
                <View style={styles.telPrefixe}>
                  <Text style={styles.telPrefixeTexte}>{INDICATIF_BF}</Text>
                </View>
                <TextInput ref={refTel} style={styles.telInput} value={tel} onChangeText={setTel} keyboardType="phone-pad" accessibilityLabel={t('compte.telephone')} editable={!envoi} />
              </View>
              {/* CONTACT-WHATSAPP-1 — said BEFORE she signs, not discovered on her
                  boutique: this number becomes the tap her buyers write to. */}
              <View style={styles.noteVerte}>
                <IconTelephone size={dimension.iconSizePx.listRow} color={sharedColour.okFg} />
                <Text style={styles.noteVerteTexte}>{t('compte.telephone_aide')}</Text>
              </View>
            </View>
          </>
        )}
        <View style={styles.champ}>
          <Text style={styles.champLabel}>{t('compte.email')}</Text>
          <TextInput ref={refEmail} style={styles.champInput} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" accessibilityLabel={t('compte.email')} editable={!envoi} />
        </View>
        <View style={styles.champ}>
          <Text style={styles.champLabel}>{t('compte.mot_de_passe')}</Text>
          {/* Masked, with the way to check what she typed one tap away (the
              founder's ask of 2026-09-05 — before it, the field was visible on
              purpose so a woman alone with her screen could read her own word). */}
          <View style={styles.telRangee}>
            <TextInput
              ref={refMdp}
              style={styles.mdpInput}
              value={mdp}
              onChangeText={setMdp}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry={!mdpVisible}
              accessibilityLabel={t('compte.mot_de_passe')}
              editable={!envoi}
            />
            <Pressable
              onPress={() => setMdpVisible((v) => !v)}
              accessibilityRole="button"
              accessibilityState={{ selected: mdpVisible }}
              style={({ pressed }) => [styles.mdpBascule, pressed && styles.pressed]}
            >
              <IconOeil size={dimension.iconSizePx.listRow} color={shopColour.deep} />
              <Text style={styles.mdpBasculeTexte}>{t(mdpVisible ? 'compte.cacher' : 'compte.voir')}</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {messages}

      <PrimaryButton
        label={t(mode === 'creer' ? 'compte.creer' : 'compte.se_connecter')}
        onPress={soumettre}
        disabled={envoi || !pret}
      />
      {mode === 'connexion' && (
        <Pressable
          onPress={() => { onErreur(null); setChampFautif(null); setMode('recuperation'); }}
          disabled={envoi}
          accessibilityRole="button"
          style={({ pressed }) => [styles.lienRangee, pressed && styles.pressed]}
        >
          <Text style={styles.lienAction}>{t('compte.recup_lien')}</Text>
          <IconChevron size={dimension.iconSizePx.listRow} color={shopColour.primary} />
        </Pressable>
      )}
      <Pressable
        onPress={() => { onErreur(null); setChampFautif(null); setMode(mode === 'creer' ? 'connexion' : 'creer'); }}
        accessibilityRole="button"
        style={({ pressed }) => [styles.lienRangee, pressed && styles.pressed]}
      >
        {mode === 'creer' ? (
          <>
            <Text style={styles.lienTexte}>{t('compte.deja')}</Text>
            <Text style={styles.lienAction}>{t('compte.se_connecter')}</Text>
          </>
        ) : (
          <Text style={styles.lienAction}>{t('compte.nouveau')}</Text>
        )}
        <IconChevron size={dimension.iconSizePx.listRow} color={shopColour.primary} />
      </Pressable>
      {mode === 'creer' && (
        <View style={styles.confianceRangee}>
          <IconCoche size={dimension.iconSizePx.badge} color={sharedColour.okFg} />
          <Text style={styles.confianceTexte}>{t('compte.gratuit')}</Text>
        </View>
      )}
    </ScrollView>
  );
}

/**
 * RESELLER-ACCOUNTS-1d — THE ADMISSION SCREEN. Her account exists; the app
 * stays closed until the one-time code the founder minted for HER account
 * opens it. One field, one action, and the sentence says who gives the code —
 * the founder's access gate, in her words.
 */
function EcranAdmission({ code, onCode, envoi, erreurKey, onEntrer, onDeconnexion }: {
  code: string;
  onCode: (v: string) => void;
  envoi: boolean;
  erreurKey: string | null;
  onEntrer: () => void;
  /** R05 — a created-but-not-admitted account always has a way out. */
  onDeconnexion: () => void;
}) {
  // ENTREE-POLI-1 — the second half of the rail she saw at signup: step 1 is
  // ticked, step 2 is hers now; the code lives in the same white card.
  // REDESIGN-R4 phase 1 — R04 « Votre accès Shop+ » with R05 inline above
  // the field: her account IS created, her access is not active yet, and
  // nothing pretends to know when it will be (no waiting estimate). The code
  // is the team's admission code: not a payment, not a password.
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.entreeContenu} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <View style={styles.entreeEntete}>
        <Text style={styles.accesTitre}>{t('admission.titre')}</Text>
      </View>
      <RailEntree etape="code" />
      <View style={styles.noteVerte}>
        <IconCoche size={dimension.iconSizePx.listRow} color={sharedColour.okFg} />
        <View style={styles.profilRangTexte}>
          <Text style={styles.noteVerteTitre}>{t('admission.cree_titre')}</Text>
          <Text style={styles.noteVerteTexte}>{t('admission.cree_texte')}</Text>
        </View>
      </View>
      <View style={styles.entreeCarte}>
        <View style={styles.champ}>
          <View style={styles.chipRangee}>
            <IconCle size={dimension.iconSizePx.listRow} color={shopColour.primary} />
            <Text style={styles.champLabel}>{t('admission.champ')}</Text>
          </View>
          <TextInput
            style={styles.codeInput}
            value={code}
            onChangeText={onCode}
            autoCapitalize="characters"
            autoCorrect={false}
            placeholder="SPA-"
            accessibilityLabel={t('admission.champ')}
            editable={!envoi}
          />
        </View>
        <View style={styles.entreeEntete}>
          <Text style={styles.champLabel}>{t('admission.ou_titre')}</Text>
          <Text style={styles.profilAide}>{t('admission.ou_texte')}</Text>
        </View>
      </View>
      {envoi && <Text style={styles.accesMessage}>{t('acces.verification')}</Text>}
      {!envoi && erreurKey !== null && <Text style={styles.accesMessage}>{t(erreurKey)}</Text>}
      <PrimaryButton label={t('admission.action')} onPress={onEntrer} disabled={envoi || code.trim() === ''} />
      <GhostButton label={t('profil.deconnexion')} onPress={onDeconnexion} />
    </ScrollView>
  );
}

/**
 * REDESIGN-R4 phase 1 — R06 « Qu'aimeriez-vous vendre ? » (founder card
 * 2026-12-14: « Own step, right after the code »). The picker that used to sit
 * inside « Créer mon compte » (RAYONS-REVENDEUR-1), on its own screen, with
 * its laws unchanged: Boutik+'s whole taxonomy plus what the live feed carries
 * that the mirror does not know (RAYONS-CANON-1), five at most, and the sixth
 * tap SPEAKS. « Plus tard » is a real way on: choosing nothing still shows
 * her everything, and « Mes rayons » on her profile takes the choice later.
 * Saved through the profile's own port, so the book holds exactly what the
 * profile leaf would have saved.
 */
function EcranRayonsDepart({ rayons, envoi, erreurKey, onEnregistrer, onPlusTard }: {
  rayons: readonly string[];
  envoi: boolean;
  erreurKey: string | null;
  onEnregistrer: (cats: readonly string[]) => void;
  onPlusTard: () => void;
}) {
  const [cats, setCats] = useState<readonly string[]>([]);
  const [plein, setPlein] = useState(false);
  const basculer = (c: string) => {
    setPlein(false);
    setCats((prev) => {
      if (prev.includes(c)) return prev.filter((x) => x !== c);
      if (prev.length >= 5) {
        setPlein(true);
        return prev;
      }
      return [...prev, c];
    });
  };
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.entreeContenu} keyboardShouldPersistTaps="handled">
      <View style={styles.entreeEntete}>
        <Text style={styles.accesTitre}>{t('rayons.depart_titre')}</Text>
        <Text style={styles.entreeSous}>{t(plein ? 'compte.rayons_max' : 'compte.rayons_aide')}</Text>
      </View>
      <View style={styles.entreeCarte}>
        <Text style={styles.compteRayonsTitre}>{t('compte.rayons_titre')}</Text>
        <ChoixRayons choisis={cats} autres={autresRayons(cats, rayons)} onBasculer={basculer} desactive={envoi} />
        <Text style={styles.profilAide}>{t('profil.rayons_plus_tard')}</Text>
      </View>
      {envoi && <Text style={styles.accesMessage}>{t('compte.envoi')}</Text>}
      {!envoi && erreurKey !== null && <Text style={styles.accesMessage}>{t(erreurKey)}</Text>}
      <PrimaryButton label={t('rayons.depart_enregistrer')} onPress={() => onEnregistrer(cats)} disabled={envoi || cats.length === 0} />
      <GhostButton label={t('rayons.depart_plus_tard')} onPress={onPlusTard} />
    </ScrollView>
  );
}

/**
 * PROFIL-REVENDEUR-1 (founder order 2026-08-25) — « a profile tab and screen
 * where resellers can view and modify their registration data and their
 * rayons as well ».
 *
 * PROFIL-PRO-1 (founder order 2026-09-12) — « the profile screen on shop+ is
 * so unprofessional and not nice looking, make it be like a real professional
 * and well structured profile screen ». The one long page with three forms
 * and three « Enregistrer » became a HUB and three leaves. The hub says who
 * the book believes she is and what stands behind each door — her number,
 * her rayons' count, the password's quiet line, the Cercle — and asks her to
 * type nothing. Each leaf is ONE task: one form, one « Enregistrer », and
 * « Retour » in the header whatever the wire is doing.
 *
 * THE READ AND THE SAVES LIVE IN ONE HOOK AT APP LEVEL (`useProfil`), read
 * ONCE per visit to the family: hub ↔ leaf never re-reads (2G), and the hub
 * shows the saved value the instant a leaf returns. A save still carries ONLY
 * its own section's fields (the Personnaliser discipline), so a patch can
 * never blank what it did not mention.
 *
 * THE DATA IS THE SERVER'S, NEVER THE DISK'S: email and phone live only in
 * the account book (the compte file stores neither, by design), so the family
 * reads /reseller/profile on entry and renders honest loading and network
 * states until that answer lands. A saved WhatsApp number reaches her
 * boutique's buyer taps by itself — /contact-of reads the same record.
 */
type ProfilEtat = ProfilCompte | 'chargement' | 'reseau' | 'coupe' | 'trop_vite';
/** What a leaf's save gets back. `key: null` = the session ended and the
 *  entrance has already taken over — nothing left to say on the leaf. */
type Sauvegarde = { readonly ok: true } | { readonly ok: false; readonly key: string | null };

function useProfil({ compte, service, lireBearer, ouvert, onSessionFinie, onCompte, onToast }: {
  compte: CompteLocal | null | undefined;
  service: CompteServicePort | null;
  lireBearer: () => Promise<string | null>;
  /** Screen ∈ the profile family — the read fires only while she is there. */
  ouvert: boolean;
  /** SESSION-VIE-1 — the book said this session is over (a 401 that is not
   *  `bad_password`): the App ends it as a designed state. */
  onSessionFinie: () => void;
  onCompte: (c: CompteLocal) => void;
  onToast: (m: string) => void;
}): { profil: ProfilEtat; recharger: () => void; sauver: (patch: ProfilPatch, toastKey: string) => Promise<Sauvegarde> } {
  const [profil, setProfil] = useState<ProfilEtat>('chargement');
  const [recharge, setRecharge] = useState(0);

  useEffect(() => {
    // Leaving the family, or a changed account, resets the read: the next
    // visit reads fresh (what the old screen's remount gave for free).
    setProfil('chargement');
    if (!ouvert || compte === null || compte === undefined || service === null) return;
    let vivant = true;
    void (async () => {
      const bearer = await lireBearer();
      if (!vivant) return;
      if (bearer === null || !bearer.startsWith('SPS-')) {
        setProfil('reseau');
        return;
      }
      const res = await service.profil(bearer);
      if (!vivant) return;
      if (res.ok) {
        setProfil(res.profil);
      } else if (res.reason === 'invalide') {
        // SESSION-VIE-1 — a dead session is no longer dressed as a dead
        // network: the App ends it and the entrance says why.
        onSessionFinie();
      } else {
        // A dead network is one honest card with a retry; a founder's pause
        // and the per-address ceiling each speak as themselves.
        setProfil(res.reason === 'coupe' ? 'coupe' : res.reason === 'trop_vite' ? 'trop_vite' : 'reseau');
      }
    })();
    return () => { vivant = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvert, compte?.accountId, service, recharge]);

  const recharger = () => {
    setProfil('chargement');
    setRecharge((n) => n + 1);
  };

  const sauver = async (patch: ProfilPatch, toastKey: string): Promise<Sauvegarde> => {
    const bearer = await lireBearer();
    const res = bearer === null || !bearer.startsWith('SPS-') || service === null
      ? ({ ok: false, reason: 'unreachable' } as const)
      : await service.profil(bearer, patch);
    if (res.ok) {
      setProfil(res.profil);
      // The local mirror follows the book at once, so Opportunités filters
      // and the accueil greet on what she JUST saved, not on a stale disk.
      onCompte({
        accountId: res.profil.accountId,
        name: res.profil.name,
        state: res.profil.state,
        ...(res.profil.categories !== undefined && res.profil.categories.length > 0
          ? { categories: res.profil.categories }
          : {}),
      });
      onToast(t(toastKey));
      return { ok: true };
    }
    // SESSION-VIE-1 — a session dead mid-save ends the session (the road out
    // now exists); the unsent edit is lost with it, which is the truth.
    if (res.reason === 'invalide') {
      onSessionFinie();
      return { ok: false, key: null };
    }
    return {
      ok: false,
      key:
        // A woman already logged in is never told « connectez-vous plutôt »:
        // the profile's 409 has its own sentence (signup keeps its own).
        res.reason === 'email_pris' ? 'profil.email_pris'
        : res.reason === 'champ_invalide' ? 'compte.champ_invalide'
        : res.reason === 'mdp_refuse' ? 'profil.mdp_refuse'
        : res.reason === 'trop_vite' ? 'compte.trop_vite'
        : res.reason === 'trop_essais' ? 'compte.trop_essais'
        : res.reason === 'coupe' ? 'coupe.texte'
        : 'compte.reseau',
    };
  };

  return { profil, recharger, sauver };
}

/** One door on the hub: glyph · title + one line saying what is behind it
 *  right now · chevron, sized to the touch law. The line wraps — French long
 *  text never truncates meaning. */
function RangProfil({ icone, titre, resume, onPress }: { icone: ReactNode; titre: string; resume: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.profilRang, pressed && styles.pressed]}>
      {icone}
      <View style={styles.profilRangTexte}>
        <Text style={styles.profilRangTitre}>{titre}</Text>
        <Text style={styles.profilAide}>{resume}</Text>
      </View>
      <IconChevron size={dimension.iconSizePx.tab} color={sharedColour.sub} />
    </Pressable>
  );
}

/** The honest states, ONE component for the hub and the three leaves:
 *  loading = skeleton rows (never a spinner); no network = the sentence and
 *  a retry that RE-CALLS; a founder's pause = its own words WITH the same
 *  retry — an act that fires by itself must leave a way out. */
function CarteEtatProfil({ etat, onRecharger }: { etat: 'chargement' | 'reseau' | 'coupe' | 'trop_vite'; onRecharger: () => void }) {
  if (etat === 'chargement') {
    return (
      <Card style={styles.profilCarte}>
        <Skeleton style={styles.profilSquelette} />
        <Skeleton style={styles.profilSquelette} />
        <Skeleton style={styles.profilSquelette} />
      </Card>
    );
  }
  return (
    <Card style={styles.profilCarte}>
      {etat === 'coupe' && <Overline>{t('coupe.titre')}</Overline>}
      <Text style={styles.message}>{t(etat === 'coupe' ? 'coupe.texte' : etat === 'trop_vite' ? 'compte.trop_vite' : 'compte.reseau')}</Text>
      <SecondaryButton label={t('coupe.reessayer')} onPress={onRecharger} />
    </Card>
  );
}

/** A leaf with nothing to edit yet — no account, or the read still loading,
 *  refused or paused. No form, no button; the AppHeader above carries
 *  « Retour » in every state, so the tree stands and there is always a way
 *  out (a stack left on a leaf across a re-login is a real path). */
function FeuilleHorsLigne({ etat, onRecharger }: { etat: 'sans_compte' | 'chargement' | 'reseau' | 'coupe' | 'trop_vite'; onRecharger: () => void }) {
  return (
    <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
      {etat === 'sans_compte' ? (
        <Card style={styles.profilCarte}>
          <Overline>{t('profil.sans_compte')}</Overline>
          <Text style={styles.message}>{t('profil.sans_compte_texte')}</Text>
        </Card>
      ) : (
        <CarteEtatProfil etat={etat} onRecharger={onRecharger} />
      )}
    </ScrollView>
  );
}

/** The refusal, where her eye already is: one calm sentence on the warm wash
 *  (the « Accès en pause » family), saying what to do next. */
function RefusProfil({ msgKey }: { msgKey: string }) {
  return (
    <View style={styles.profilRefus}>
      <Text style={styles.profilRefusTexte}>{t(msgKey)}</Text>
    </View>
  );
}

/**
 * RAYONS-CANON-1 — the profile picker: Boutik+'s shelves in source order,
 * each category rendered ONCE, then « Autres rayons » for what the mirror
 * does not know (a legacy canon id on her account, a feed value Boutik+ added
 * since). Shelf titles are taxonomy data, printed raw; chips print wire values
 * through `labelCategorie` (a legacy id reads as words, saved back untouched).
 * No « Vos choix » chip strip: a category is one control, never two.
 */
function ChoixRayons({ choisis, autres, onBasculer, desactive }: {
  choisis: readonly string[];
  autres: readonly string[];
  onBasculer: (c: string) => void;
  desactive: boolean;
}) {
  const chip = (c: string) => {
    // `choisis` are RAYONS already (the leaf seeds her book through
    // `rayonCanon`, the entrance picks from the shelves), so the exact match
    // is the whole test — a canonical compare here would guard nothing.
    const choisi = choisis.includes(c);
    return (
      <Pressable
        key={c}
        accessibilityRole="button"
        accessibilityState={{ selected: choisi }}
        disabled={desactive}
        onPress={() => onBasculer(c)}
        style={({ pressed }) => [styles.oppChip, styles.chipRangee, choisi && styles.oppChipOn, pressed && styles.pressed]}
      >
        {choisi && <IconCoche size={dimension.iconSizePx.badge} color={shopColour.primary} />}
        <Text style={[styles.oppChipText, choisi && styles.oppChipTextOn]}>{labelCategorie(c)}</Text>
      </Pressable>
    );
  };
  // The shelves only — each render site picks its surface (the profile leaf
  // wraps them in a Card; the entrance's white card already is one).
  return (
    <View style={styles.profilCarte}>
      {RAYONS.map((rayon) => (
        <View key={rayon.titre} style={styles.profilCarte}>
          <Text style={styles.profilRangTitre}>{rayon.titre}</Text>
          <View style={styles.compteRayonsRow}>{rayon.categories.map(chip)}</View>
        </View>
      ))}
      {autres.length > 0 && (
        <View style={styles.profilCarte}>
          <Text style={styles.profilRangTitre}>{t('profil.rayons_autres')}</Text>
          <View style={styles.compteRayonsRow}>{autres.map(chip)}</View>
        </View>
      )}
    </View>
  );
}

/**
 * THE HUB (screen `profil`). In five seconds she sees who she is on Shop+,
 * whether her account is fine, and where each thing about her account lives.
 * Nothing here asks her to type: the rows are the actions, « Me déconnecter »
 * is the only button — secondary, last.
 */
function EcranProfil({ compte, profil, onRecharger, onInfos, onRayons, onMdp, envoisResume, onEnvois, onDeconnexion }: {
  compte: CompteLocal | null | undefined;
  profil: ProfilEtat;
  onRecharger: () => void;
  onInfos: () => void;
  onRayons: () => void;
  onMdp: () => void;
  /** REDESIGN-R4 R59 — what waits on this phone, in one line. */
  envoisResume: string;
  onEnvois: () => void;
  /** SESSION-VIE-1 — « Me déconnecter »: her own way out, on her page. */
  onDeconnexion: () => void;
}) {
  const enTete = typeof profil === 'object' ? profil.name : compte?.name ?? '';
  // The chip prefers the WIRE's word when it disagrees with the disk mirror —
  // a freshly paused reseller must not read « Compte actif » one card above
  // the pause sentence while the background refresh is still in flight.
  const etatLu = profil === 'coupe' ? 'paused' : compte?.state ?? null;
  // RAYONS-HERITES-1 — counted as RAYONS, like the leaf seeds them: a book that
  // holds `shoes` beside « Chaussures » is one rayon, not two.
  const nRayons = typeof profil === 'object' ? rayonsDuLivre(profil.categories).length : 0;
  const resumeRayons =
    nRayons === 0 ? t('profil.rayons_aucun')
    : nRayons === 1 ? t('profil.rayons_resume_un')
    : tf('profil.rayons_resume', { n: String(nRayons) });

  return (
    <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
      <Text style={styles.screenTitle}>{t('profil.titre')}</Text>

      {compte === null && (
        <Card style={styles.profilCarte}>
          <Overline>{t('profil.sans_compte')}</Overline>
          <Text style={styles.message}>{t('profil.sans_compte_texte')}</Text>
        </Card>
      )}

      {compte !== null && compte !== undefined && (
        <>
          <Card>
            <View style={styles.profilEntete}>
              <View style={styles.monogram}>
                <Text style={styles.monogramText}>{enTete.slice(0, 1).toUpperCase()}</Text>
              </View>
              <View style={styles.profilEnteteBody}>
                <Text style={styles.profilNom} numberOfLines={1}>{enTete}</Text>
                <Text style={styles.profilId}>{tf('profil.compte', { id: compte.accountId })}</Text>
              </View>
              <StatusChip
                tone={etatLu === 'active' ? 'ok' : etatLu === 'paused' ? 'warn' : 'info'}
                label={t(
                  etatLu === 'active' ? 'profil.etat_actif'
                  : etatLu === 'paused' ? 'profil.etat_pause'
                  : 'profil.etat_attente',
                )}
              />
            </View>
          </Card>

          {(profil === 'reseau' || profil === 'coupe' || profil === 'trop_vite') && <CarteEtatProfil etat={profil} onRecharger={onRecharger} />}

          {/* The index: one card, one door per task, each with what stands
              behind it now. Loading = skeleton rows where the doors will be.
              No book to read = no index card at all — a row that leads to a
              form she cannot save is a lie, so the three are absent, not
              disabled, and an empty card would be a frame around nothing. */}
          {(profil === 'chargement' || typeof profil === 'object') && (
            <Card style={styles.profilCarte}>
              {profil === 'chargement' && (
                <>
                  <Skeleton style={styles.profilSquelette} />
                  <View style={styles.carteTrait} />
                  <Skeleton style={styles.profilSquelette} />
                  <View style={styles.carteTrait} />
                  <Skeleton style={styles.profilSquelette} />
                </>
              )}
              {typeof profil === 'object' && (
                <>
                  <RangProfil
                    icone={<IconProfil size={dimension.iconSizePx.tab} color={shopColour.deep} />}
                    titre={t('profil.infos_titre')}
                    resume={profil.phone}
                    onPress={onInfos}
                  />
                  <View style={styles.carteTrait} />
                  <RangProfil
                    icone={<IconProduits size={dimension.iconSizePx.tab} color={shopColour.deep} />}
                    titre={t('profil.rayons_titre')}
                    resume={resumeRayons}
                    onPress={onRayons}
                  />
                  <View style={styles.carteTrait} />
                  <RangProfil
                    icone={<IconCle size={dimension.iconSizePx.tab} color={shopColour.deep} />}
                    titre={t('profil.mdp_titre')}
                    resume={t('profil.mdp_aide')}
                    onPress={onMdp}
                  />
                </>
              )}
            </Card>
          )}

          {/* REDESIGN-R4 R55/R59 — the fourth door, last in the pack's order.
              Her outbox lives on this phone, not in the book, so its door
              stands whatever the book read came to: offline above all. */}
          <Card style={styles.profilCarte}>
            <RangProfil
              icone={<IconHorloge size={dimension.iconSizePx.tab} color={shopColour.deep} />}
              titre={t('profil.envois_titre')}
              resume={envoisResume}
              onPress={onEnvois}
            />
          </Card>

          {/* SESSION-VIE-1 — her way out, whatever the wire is doing (it stands
              beside the network card too: a phone that cannot reach the book
              can still forget the session). Secondary and last: the hub is an
              index, its rows are the acts. */}
          <View style={styles.profilDeconnexion}>
            <SecondaryButton label={t('profil.deconnexion')} onPress={onDeconnexion} />
          </View>
        </>
      )}
    </ScrollView>
  );
}

/** « Mes informations » (screen `profil-infos`): name, WhatsApp number,
 *  email — one form, one button. The number stays a plain input over the
 *  stored value (no « +226 » row: recomposing the stored format here would be
 *  a new bug surface). */
function EcranProfilInfos({ compte, profil, onRecharger, onSauver, onRetour }: {
  compte: CompteLocal | null | undefined;
  profil: ProfilEtat;
  onRecharger: () => void;
  onSauver: (patch: ProfilPatch, toastKey: string) => Promise<Sauvegarde>;
  onRetour: () => void;
}) {
  const [nom, setNom] = useState(typeof profil === 'object' ? profil.name : '');
  const [tel, setTel] = useState(typeof profil === 'object' ? profil.phone : '');
  const [email, setEmail] = useState(typeof profil === 'object' ? profil.email : '');
  const [mdpActuel, setMdpActuel] = useState('');
  const [mdpVisible, setMdpVisible] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [msgKey, setMsgKey] = useState<string | null>(null);
  // Seeded from the profile, and RE-SEEDED when it arrives late (a stack left
  // on this leaf across a re-login). A refused save leaves `profil` untouched,
  // so what she typed is never overwritten; an accepted save leaves the leaf.
  useEffect(() => {
    if (typeof profil !== 'object') return;
    setNom(profil.name);
    setTel(profil.phone);
    setEmail(profil.email);
  }, [profil]);

  if (compte === null || compte === undefined) return <FeuilleHorsLigne etat="sans_compte" onRecharger={onRecharger} />;
  if (typeof profil === 'string') return <FeuilleHorsLigne etat={profil} onRecharger={onRecharger} />;

  // A new number or a new email needs her current password (the book asks it
  // too); compared the way the book compares — trimmed, the email lowercased.
  const contactChange = tel.trim() !== profil.phone || email.trim().toLowerCase() !== profil.email.toLowerCase();

  const enregistrer = () => {
    setMsgKey(null);
    setEnvoi(true);
    void (async () => {
      const r = await onSauver(
        { name: nom.trim(), phone: tel.trim(), email: email.trim(), ...(contactChange ? { currentPassword: mdpActuel } : {}) },
        'profil.enregistre',
      );
      setEnvoi(false);
      if (r.ok) onRetour();
      else if (r.key !== null) setMsgKey(r.key);
    })();
  };

  return (
    <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
      <Card style={styles.profilCarte}>
        <Text style={styles.profilChampLabel}>{t('compte.nom')}</Text>
        <TextInput style={styles.profilInput} value={nom} onChangeText={setNom} autoCorrect={false} accessibilityLabel={t('compte.nom')} editable={!envoi} />
        <Text style={styles.profilChampLabel}>{t('compte.telephone')}</Text>
        <TextInput style={styles.profilInput} value={tel} onChangeText={setTel} keyboardType="phone-pad" accessibilityLabel={t('compte.telephone')} editable={!envoi} />
        <Text style={styles.profilAide}>{t('compte.telephone_aide')}</Text>
        <Text style={styles.profilChampLabel}>{t('compte.email')}</Text>
        <TextInput style={styles.profilInput} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" accessibilityLabel={t('compte.email')} editable={!envoi} />
        <Text style={styles.profilAide}>{t('profil.email_aide')}</Text>
        {contactChange && (
          <>
            <Text style={styles.profilChampLabel}>{t('profil.mdp_actuel')}</Text>
            <TextInput style={styles.profilInput} value={mdpActuel} onChangeText={setMdpActuel} autoCapitalize="none" autoCorrect={false} secureTextEntry={!mdpVisible} accessibilityLabel={t('profil.mdp_actuel')} editable={!envoi} />
            <Text style={styles.profilAide}>{t('profil.infos_mdp_aide')}</Text>
            <Pressable
              onPress={() => setMdpVisible((v) => !v)}
              accessibilityRole="button"
              accessibilityState={{ selected: mdpVisible }}
              style={({ pressed }) => [styles.mdpBascule, pressed && styles.pressed]}
            >
              <IconOeil size={dimension.iconSizePx.listRow} color={shopColour.deep} />
              <Text style={styles.mdpBasculeTexte}>{t(mdpVisible ? 'compte.cacher' : 'compte.voir')}</Text>
            </Pressable>
          </>
        )}
        {msgKey !== null && <RefusProfil msgKey={msgKey} />}
        <PrimaryButton
          label={t('profil.enregistrer')}
          onPress={enregistrer}
          disabled={envoi || nom.trim() === '' || tel.trim() === '' || email.trim() === '' || (contactChange && mdpActuel === '')}
        />
        {envoi && <Text style={styles.accesMessage}>{t('compte.envoi')}</Text>}
        {/* REDESIGN-R4 R56 — « Annuler »: back to the hub, nothing sent, what she typed let go. */}
        <GhostButton label={t('profil.annuler')} onPress={onRetour} disabled={envoi} />
      </Card>
    </ScrollView>
  );
}

/**
 * « Mes rayons » (screen `profil-rayons`): up to five rayons from everything
 * Boutik+ sells, her choice at a glance in plain words, save once. The count,
 * the sixth-tap sentence and a refused save all speak in the STICKY FOOTER —
 * where her eye returns while her thumb is deep in the shelves — beside the
 * one button, always on screen.
 */
function EcranProfilRayons({ compte, profil, rayons, onRecharger, onSauver, onRetour }: {
  compte: CompteLocal | null | undefined;
  profil: ProfilEtat;
  /** The live browse wire's rayons: whatever it carries that the mirror does
   *  not know lands under « Autres rayons » — the data-driven law as the
   *  safety net, never the picker's whole list (RAYONS-CANON-1). */
  rayons: readonly string[];
  onRecharger: () => void;
  onSauver: (patch: ProfilPatch, toastKey: string) => Promise<Sauvegarde>;
  onRetour: () => void;
}) {
  // RAYONS-HERITES-1 — her picks are RAYONS, not spellings: a canon-era id
  // the book still holds (`shoes`) is seeded as its shelf's category
  // (« Chaussures »), so one chip stands for it, and the next save SHE makes
  // writes the label back — the only migration, and never a silent one.
  const [cats, setCats] = useState<readonly string[]>(typeof profil === 'object' ? rayonsDuLivre(profil.categories) : []);
  const [plein, setPlein] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [msgKey, setMsgKey] = useState<string | null>(null);
  useEffect(() => {
    if (typeof profil !== 'object') return;
    setCats(rayonsDuLivre(profil.categories));
  }, [profil]);

  if (compte === null || compte === undefined) return <FeuilleHorsLigne etat="sans_compte" onRecharger={onRecharger} />;
  if (typeof profil === 'string') return <FeuilleHorsLigne etat={profil} onRecharger={onRecharger} />;

  // Her picks, capped at five — the cap DECISION is made in the handler (never
  // inside a state updater, which React may replay), a refused sixth tap
  // speaks instead of dying, and any tap clears a stale refusal.
  const basculer = (c: string) => {
    setMsgKey(null);
    if (cats.includes(c)) {
      setCats(cats.filter((x) => x !== c));
      setPlein(false);
      return;
    }
    if (cats.length >= 5) {
      setPlein(true);
      return;
    }
    setCats([...cats, c]);
  };
  // What the mirror does not know: her saved rayons FIRST (a saved rayon never
  // vanishes under her thumb — the PROFIL-REVENDEUR-1 verifier finding, kept
  // by construction), her unsaved picks, then the feed's own values.
  const autres = autresRayons(profil.categories ?? [], cats, rayons);
  const liste = cats.map(labelCategorie).join(' · ');
  const enregistrer = () => {
    setMsgKey(null);
    setEnvoi(true);
    void (async () => {
      // `[]` is the explicit clear — saving zero rayons is a valid choice.
      const r = await onSauver({ categories: cats }, 'profil.rayons_enregistres');
      setEnvoi(false);
      if (r.ok) onRetour();
      else if (r.key !== null) setMsgKey(r.key);
    })();
  };

  return (
    <View style={styles.screenScroll}>
      <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
        <Card style={styles.profilCarte}>
          <Text style={styles.profilAide}>{t('compte.rayons_aide')}</Text>
          <Text style={styles.message}>{cats.length === 0 ? t('profil.rayons_aucun') : tf('profil.rayons_choisis', { liste })}</Text>
        </Card>
        <Card style={styles.profilCarte}>
          <ChoixRayons choisis={cats} autres={autres} onBasculer={basculer} desactive={envoi} />
        </Card>
      </ScrollView>
      <View style={styles.profilPied}>
        {envoi ? (
          <Text style={styles.accesMessage}>{t('compte.envoi')}</Text>
        ) : msgKey !== null ? (
          <RefusProfil msgKey={msgKey} />
        ) : plein ? (
          <Text style={styles.message}>{t('compte.rayons_max')}</Text>
        ) : (
          <Text style={styles.profilRangTitre}>{tf('profil.rayons_compte', { n: String(cats.length) })}</Text>
        )}
        <PrimaryButton label={t('profil.enregistrer')} onPress={enregistrer} disabled={envoi} />
        {/* REDESIGN-R4 R57 — « Annuler »: her saved rayons stay as they were. */}
        <GhostButton label={t('profil.annuler')} onPress={onRetour} disabled={envoi} />
      </View>
    </View>
  );
}

/** « Mot de passe » (screen `profil-mdp`): two fields, one eye, one button.
 *  A paused or offline account is told BEFORE she types a secret. */
function EcranProfilMdp({ compte, profil, onRecharger, onSauver, onRetour }: {
  compte: CompteLocal | null | undefined;
  profil: ProfilEtat;
  onRecharger: () => void;
  onSauver: (patch: ProfilPatch, toastKey: string) => Promise<Sauvegarde>;
  onRetour: () => void;
}) {
  const [mdpActuel, setMdpActuel] = useState('');
  const [mdpNouveau, setMdpNouveau] = useState('');
  // REDESIGN-R4 R58 — the new one typed twice. The secrets live only in this
  // leaf's state: leaving it unmounts them, and nothing writes them anywhere.
  const [mdpConfirme, setMdpConfirme] = useState('');
  const [mdpVisible, setMdpVisible] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [msgKey, setMsgKey] = useState<string | null>(null);

  if (compte === null || compte === undefined) return <FeuilleHorsLigne etat="sans_compte" onRecharger={onRecharger} />;
  if (typeof profil === 'string') return <FeuilleHorsLigne etat={profil} onRecharger={onRecharger} />;

  const enregistrer = () => {
    setMsgKey(null);
    setEnvoi(true);
    void (async () => {
      const r = await onSauver({ currentPassword: mdpActuel, newPassword: mdpNouveau }, 'profil.mdp_enregistre');
      setEnvoi(false);
      if (r.ok) onRetour();
      // A wrong CURRENT keeps both fields so she can fix one character.
      else if (r.key !== null) setMsgKey(r.key);
    })();
  };

  return (
    <ScrollView style={styles.screenScroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
      <Card style={styles.profilCarte}>
        <Text style={styles.profilChampLabel}>{t('profil.mdp_actuel')}</Text>
        {/* RAISON-NOMMEE-1 (F-41) — MASKED, like the entrance (founder order
            2026-09-05), with the same one-tap « Voir / Cacher » for both
            fields; they rendered in clear text here. */}
        <TextInput style={styles.profilInput} value={mdpActuel} onChangeText={setMdpActuel} autoCapitalize="none" autoCorrect={false} secureTextEntry={!mdpVisible} accessibilityLabel={t('profil.mdp_actuel')} editable={!envoi} />
        <Text style={styles.profilChampLabel}>{t('profil.mdp_nouveau')}</Text>
        <TextInput style={styles.profilInput} value={mdpNouveau} onChangeText={setMdpNouveau} autoCapitalize="none" autoCorrect={false} secureTextEntry={!mdpVisible} accessibilityLabel={t('profil.mdp_nouveau')} editable={!envoi} />
        <Text style={styles.profilChampLabel}>{t('profil.mdp_confirmer')}</Text>
        <TextInput style={styles.profilInput} value={mdpConfirme} onChangeText={setMdpConfirme} autoCapitalize="none" autoCorrect={false} secureTextEntry={!mdpVisible} accessibilityLabel={t('profil.mdp_confirmer')} editable={!envoi} />
        {/* Said once the second one is as long as the first: never while she is still typing it. */}
        {mdpConfirme.length >= mdpNouveau.length && mdpConfirme !== '' && mdpConfirme !== mdpNouveau && (
          <Text style={styles.message}>{t('profil.mdp_pas_pareils')}</Text>
        )}
        <Pressable
          onPress={() => setMdpVisible((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ selected: mdpVisible }}
          style={({ pressed }) => [styles.mdpBascule, pressed && styles.pressed]}
        >
          <IconOeil size={dimension.iconSizePx.listRow} color={shopColour.deep} />
          <Text style={styles.mdpBasculeTexte}>{t(mdpVisible ? 'compte.cacher' : 'compte.voir')}</Text>
        </Pressable>
        {msgKey !== null && <RefusProfil msgKey={msgKey} />}
        <PrimaryButton
          label={t('profil.enregistrer')}
          onPress={enregistrer}
          disabled={envoi || mdpActuel === '' || mdpNouveau.length < 8 || mdpConfirme !== mdpNouveau}
        />
        {envoi && <Text style={styles.accesMessage}>{t('compte.envoi')}</Text>}
        <GhostButton label={t('profil.annuler')} onPress={onRetour} disabled={envoi} />
      </Card>
    </ScrollView>
  );
}
