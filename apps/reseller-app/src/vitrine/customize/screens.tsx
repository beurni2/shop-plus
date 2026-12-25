/**
 * PERSONNALISATION — K1…K5 (+K2b/K3b states), HANDOFF §5, Shop+ chrome §1.3.
 *
 * Values are the Phase-0 table's bytes (bp-K* blueprints): row 64/pad 10 16/
 * icon 38 r12 #F8E4EC/#701134, titles IS700 14.5, subs IS400 12 #6F6355,
 * theme cards r18 with the woven band, selected border 2 #A31D4E + check 26,
 * counted fields r14 border 1.5 #E5DCC9 focus #A31D4E, K5 rows 62, pills 9/800.
 * The dock is hidden by construction ('personnaliser' is not a HUB screen).
 *
 * REDESIGN-R4 phase 3b (R26–R30, R35, R36): the hub's four rows each say
 * their own state; identity reads in the pack's order and can be left with
 * « Annuler »; each photo has « Choisir une photo » and « Ajuster le cadrage »;
 * the framing sheet is validated or cancelled and has move buttons; K5 is two
 * screens — the products à la une (saved once) and their order (saved once).
 * Actions are the kit's buttons and chips.
 *
 * RN-medium adaptations (documented in the Phase-4 audit — the PIXEL surface
 * is the buyer web; K is chrome on the reseller device):
 *  - woven bands render as striped Views (RN core has no CSS gradients);
 *  - cover art states use the soft/sand fills + monogram, no rayures pattern;
 *  - IS-800 pills map to the Bold(700) face — the planche's variable font
 *    clamps at 700 anyway (Instrument ships no 800);
 *  - the camera and star row glyphs are SVG (no-emoji gate); « Aa ◐ ≡ » stay text (lawful).
 */

import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, findNodeHandle, type ImageStyle, type ScrollViewInstance, type TextInputInstance, type TextStyle, type ViewStyle } from 'react-native';
// R4 sizes — this full-screen sheet keeps clear of the phone's bars: React
// Native's own SafeAreaView pads iOS only, and Android draws edge to edge.
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { t, tf } from '../../i18n';
import { pwaColour } from '@platform/ui-tokens';
import { sharedColour, shopColour } from '../../ui/couleurs';
import {
  DEFAULT_STOREFRONT,
  FEATURED_CAP,
  NAME_MIN,
  PICKABLE_HEADER_STYLES,
  ZONE_MAX,
  THEMES,
  coverTo,
  headerStyleOf,
  moveItem,
  saveIdentity,
  setTheme,
  togglePin,
  withFocus,
  type HeaderStyleKey,
  type PhotoFocus,
  type Storefront,
  type VitrineThemeKey,
} from './storefront';
// ENTETES-C — the framing sheet (drag-to-frame) + its kind. The sheet's
// geometry is the PURE math in framing-math.ts, executed by Node tests.
import { FramingSheet } from './framing';
import { apercuBox, frameSpecFor, type FrameKind, type FrameSpec } from './framing-math';

import { fromCatalog, type KCatalogItem } from './catalog';
import { vignette } from '../vignette';
// PERSONNALISER-REAL-1 — the WIRE shape, imported rather than re-declared: two
// copies of a patch shape are two shapes that drift on the first field added.
import type { SaveIssue, StorefrontIdentityPatch } from '../service';
// The SAME rule the service applies to the shop it hands out, imported by path
// like the name rules in `service.ts` (never through the package's entry).
import { zoneWithCity, zoneWithoutDelivery } from '../../../../../packages/commerce-core/src/shop-zone';
import { pickPhoto } from './photo-pick';
import { cadreRatio } from '../../ui/cadre';
import { EnteteApercu } from './screens-apercu';
import { EnteteApercuSheet } from './entete-sheet';
import { uploadFailureCopy } from './upload-outcome';
import { K_RAW_STYLES } from './k-styles';
import { boutiqueShareUrl } from '../../qr/identity';
import { Card, GhostButton, Overline, PrimaryButton, SecondaryButton, StatusChip, type ChipTone } from '../../ui/kit';

// PERSONNALISER-JETONS-1 (F-44) — the chrome reads the Faso Premium tokens
// that carry its bytes; the woven band's buyer gold is the PWA's own token.
const SHOP = { accent: shopColour.primary, deep: shopColour.deep, soft: shopColour.soft }; // §1.3 chrome fixe
const GOLD_K = shopColour.gold; // §1.3 liseré or (K chrome)
const GOLD_BUYER = pwaColour.gold;

/* SECTIONS RETIRÉES (founder order, 2026-08-13: « remove 'Sections' from
   personnaliser ») — the k6/k6b routes, their two screens, the K1 row and the
   four pure actions are gone. The canon Storefront keeps `sections` and the
   service keeps accepting the field on the wire (absent = untouched, never
   cleared — storefront-core's own merge law), but NOTHING DRAWS IT any more:
   the in-app replica left with its only door on 2026-08-18, and the buyer page
   stopped grouping by it on 2026-08-19 (« remove sections on buyers page as
   well »). The field is stored, not shown. */
// REDESIGN-R4 R35/R36 — K5 is two screens: 'k5' chooses the products à la
// une, 'k5b' orders her products. Each saves once, from its own button.
// R37 — 'publier' is the review before her first publish.
type KRoute = 'k1' | 'k2' | 'k3' | 'k4' | 'k5' | 'k5b' | 'publier';

export interface CustomizeProps {
  onClose: () => void;
  onToast: (msg: string) => void;
  storefront?: Storefront | undefined;
  onStorefrontChange?: (sf: Storefront) => void;
  /** RESELLER-STOREFRONT-WRITE-1 — publish this storefront's identity to the LIVE
   * service (create + publish). Absent (default/tests) ⇒ the button is hidden.
   * REDESIGN-R4 R37 — sent from the review page; awaited only to know when it
   * is out. Its outcome is read from `liveSlug` (the service's read-back). */
  onPublishOnline?: (sf: Storefront) => Promise<void> | void;
  /** Show what the founder has already put online (the admin list). */
  onListStorefronts?: () => void;
  /** RECOMMENCER — a fresh identity + a new storefront under the shop's current
   *  name, so the address reads that name. Absent ⇒ the action stays hidden. */
  onRecommencer?: (() => void) | undefined;
  /** EN-LIGNE-1 — put a created shop that is not en ligne back online (the
   *  service's publish door). Absent ⇒ the action stays hidden. R39: awaited
   *  only to know when it is out; the outcome is `stocke.discoverable`. */
  onRemettreEnLigne?: (() => Promise<void> | void) | undefined;
  /** REDESIGN-R4 R39 — her sales screen, from the offline card. Absent ⇒ hidden. */
  onVoirVentes?: (() => void) | undefined;
  /** RESELLER-UX-1 item 6 — her shop's REAL slug once it is live (read back from
   * the service, never computed). Present ⇒ the publish CTA is retired and
   * « voir » opens the public page; absent ⇒ first-time flow, unchanged. */
  liveSlug?: string | undefined;
  onOpenBoutique?: (slug: string) => void;
  /** PERSONNALISER-REAL-1 — persist the presentation. Absent (tests/default) ⇒
   *  the screens stay local-only, exactly as they were. */
  /** PERSONNALISER-HONESTY-1 — resolves TRUE only when the service accepted and
   *  the read-back landed. A screen may not draw a stored state without it. */
  onSaveIdentity?: (patch: StorefrontIdentityPatch) => Promise<SaveIssue>;
  /** REVENDEUSE-VRAIE-1 (AUDIT-3 A-06) — a change of hers waits on the phone
   *  for the network (queued = pending, never done): K1 says so. */
  identiteEnAttente?: boolean;
  /** Does a save actually reach the service today? False before she goes live —
   *  stated on K1 rather than left for her to discover when it vanishes. */
  savesPersist?: boolean;
  /** Her shop exists on the service, even if its settings have not loaded yet.
   *  Distinguishes « pas encore en ligne » from « pas encore chargé ». */
  shopIsLive?: boolean;
  /** PERSONNALISER-MEDIA-1 — send the REAL bytes. The App owns the service call
   *  (same idiom as onPublishOnline); absent ⇒ the slot stays inert, never a
   *  tap that pretends. Resolves to the honest outcome so the screen can state it. */
  onUploadCover?: (bytes: Uint8Array, contentType: string, petite?: Uint8Array) => Promise<{ ok: boolean; reason?: string }>;
  /** MEDIA-2 — the same seam for her PORTRAIT. The service half (uploadAvatar,
   *  decideSetMedia kind:'avatar') shipped in MEDIA-1 with NO caller: the « Photo »
   *  segment rendered a camera-icon slot that was a plain View — she tapped it and
   *  nothing happened, which is exactly the « still some mocks » the founder named. */
  onUploadAvatar?: (bytes: Uint8Array, contentType: string, petite?: Uint8Array) => Promise<{ ok: boolean; reason?: string }>;
  /** RESELLER-SEAM-HONESTY-1 — `true` when the write seam resolved to `null` (the
   * `EXPO_PUBLIC_STOREFRONT_*` pair is not inlined in this build). The CTA STAYS
   * VISIBLE and an honest note sits under it: a button that vanishes hides the truth
   * too, just more quietly. NOT an error state — nothing is broken and she did
   * nothing wrong; this build simply has not been told where to write. */
  serviceUnconfigured?: boolean;
  /** PERSONNALISER-PARITY-1 — her REAL listings for K5/K7 (K6b left with the
   *  sections editor, 2026-08-13). Absent ⇒ no live shop ⇒ zero articles
   *  (SEED-NEUTRE: the K_SEED count fallback printed a demo « 8 » here). */
  catalog?: readonly KCatalogItem[] | undefined;
  /** REDESIGN-R4 R26 — her shop AS STORED on the service (no waiting change laid
   *  over it). Beside `storefront` (which carries a waiting change), it tells
   *  each K1 row whether ITS part waits on the phone. Absent ⇒ nothing stored. */
  stocke?: Storefront | undefined;
  /** REDESIGN-R4 R27/R35/R36 — the App's current toast. A refused save answers
   *  only `false`; the sentence the App chose for the refusal is its toast, and
   *  the screen that made the save shows that same sentence where it belongs. */
  toastApp?: string | null | undefined;
}

/* -------------------------------------------------------------- helpers -- */

/** Exported for the property tests — the test pins its own independently
 *  derived literals against these, so a silent value change fails there. */
export const S = StyleSheet.create(K_RAW_STYLES as unknown as Record<keyof typeof K_RAW_STYLES, ViewStyle & TextStyle>);

function IconCamera({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1.4-2h5.8l1.4 2h1.2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z" />
      <Circle cx={12} cy={12.2} r={3.4} />
    </Svg>
  );
}

function IconStarK({ size, filled }: { size: number; filled: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? SHOP.accent : 'none'} stroke={filled ? SHOP.accent : sharedColour.disabledCtaFg} strokeWidth={1.8} strokeLinejoin="round">
      <Path d="M12 3.4l2.7 5.4 6 .9-4.3 4.2 1 6-5.4-2.8-5.4 2.8 1-6L3.3 9.7l6-.9z" />
    </Svg>
  );
}

function IconBackK({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={sharedColour.ink} strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M14.5 6l-6 6 6 6" />
    </Svg>
  );
}

function IconCheckK({ size, color, width = 2.8 }: { size: number; color: string; width?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M5 12.5l4.5 4.5L19 7.5" />
    </Svg>
  );
}

function IconDevantureK({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4.5 9.5L5.8 5h12.4l1.3 4.5" />
      <Path d="M5.5 9.5V19h13V9.5" />
      <Path d="M10 19v-5.5h4V19" />
    </Svg>
  );
}


/** Woven band — the §1.2/§1.3 liseré as striped Views (RN adaptation). */
export function WovenBand({ accent, gold, height }: { accent: string; gold: string; height: number }) {
  const seq: { c: string; w: number }[] = [];
  for (let i = 0; i < 12; i++) {
    seq.push({ c: accent, w: 18 }, { c: sharedColour.paper, w: 6 }, { c: gold, w: 8 }, { c: sharedColour.paper, w: 6 });
  }
  return (
    <View style={{ height, flexDirection: 'row', overflow: 'hidden' }}>
      {seq.map((s, i) => (
        <View key={i} style={{ width: s.w, height, backgroundColor: s.c }} />
      ))}
    </View>
  );
}

function KHeader({ title, onBack, pill }: { title: string; onBack: () => void; pill?: React.ReactNode }) {
  // R4-SUITE — the phone's Back presses THIS back, the editor's
  // own: one page at a time, and asleep while a save is answered (each page
  // hands in a no-op then). Registered after the App's, so it is asked first.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);
  return (
    <View style={S.header}>
      <Pressable style={({ pressed }) => [S.backBtn, pressed && S.pressed]} onPress={onBack} accessibilityRole="button" accessibilityLabel={t('k.retour')}>
        <IconBackK size={17} />
      </Pressable>
      <Text style={S.headerTitle} numberOfLines={1}>{title}</Text>
      {pill}
    </View>
  );
}

/* ------------------------------------------------------------- the stack -- */

export function CustomizeStack({ onClose, onToast, storefront, onStorefrontChange, onPublishOnline, onRecommencer, onRemettreEnLigne, onVoirVentes, onListStorefronts, serviceUnconfigured, liveSlug, onOpenBoutique, onSaveIdentity, savesPersist, shopIsLive, onUploadCover, onUploadAvatar, catalog, identiteEnAttente, stocke, toastApp }: CustomizeProps) {
  const [route, setRouteRaw] = useState<KRoute>('k1');
  /**
   * REDESIGN-R4 R27/R35/R36 — A REFUSAL IS TOLD WHERE IT HAPPENED. The save
   * answers only `false`; the App has already put the sentence it chose for
   * the reason in its toast. A refused save arms ONE capture, and the toast
   * that answer produced (or the same sentence still showing) becomes the
   * screen's own refusal line, which stays while she corrects — the toast
   * leaves after a few seconds. Leaving the screen, or sending again, clears it.
   */
  const [refusArme, setRefusArme] = useState(0);
  const [refus, setRefus] = useState<string | null>(null);
  // The capture fires ONCE, on the render that carries the refusal: every
  // refusing path of the App's save sets its toast before it answers, so a
  // capture never stays armed to catch a later, unrelated toast.
  useEffect(() => {
    if (refusArme === 0) return;
    setRefus(toastApp ?? null);
    setRefusArme(0);
  }, [refusArme, toastApp]);
  const armerRefus = (): void => setRefusArme((n) => n + 1);
  const effacerRefus = (): void => {
    setRefus(null);
    setRefusArme(0);
  };
  const setRoute = (r: KRoute): void => {
    effacerRefus();
    setRouteRaw(r);
  };
  // R35 — her selection while she chooses, kept across a visit to « Organiser
  // mes produits » and back; `null` = the stored one. Opened from K1, it starts
  // from what is stored.
  const [selection, setSelection] = useState<readonly string[] | null>(null);
  // R37 — « Compléter mon identité » on the review page comes back to it.
  const [retourK2, setRetourK2] = useState<KRoute>('k1');
  const ouvrir = (r: KRoute): void => {
    if (r === 'k5') setSelection(null);
    if (r === 'k2') setRetourK2('k1');
    setRoute(r);
  };
  /**
   * REDESIGN-R4 R37/R39 — ONE PUBLISH AT A TIME, AND ITS OUTCOME IS THE
   * SERVICE'S. The App's publish answers nothing; what moves is its read-back:
   * her shop's address (`liveSlug`, R37) or its `discoverable` (`stocke`, R39),
   * both set before the call returns. So once it has returned, a shop still
   * without an address (or still offline) is a « no », and the App's sentence
   * for it (its toast, set on every refusing path) is shown where she pressed.
   */
  const publicationEnCours = useRef(false);
  const [publication, setPublication] = useState<{ acte: 'publier' | 'remettre'; repondu: boolean } | null>(null);
  const envoyerPublication = async (acte: 'publier' | 'remettre', envoi: () => Promise<void> | void): Promise<void> => {
    if (publicationEnCours.current) return;
    publicationEnCours.current = true;
    effacerRefus();
    setPublication({ acte, repondu: false });
    try {
      await envoi();
    } finally {
      publicationEnCours.current = false;
      setPublication({ acte, repondu: true });
    }
  };
  // R37 — the page is for a shop with no address: once the service gave one,
  // she is back on the hub, which shows it online.
  useEffect(() => {
    if (route === 'publier' && liveSlug !== undefined) setRouteRaw('k1');
  }, [route, liveSlug]);
  useEffect(() => {
    if (publication === null || !publication.repondu) return;
    setPublication(null);
    const oui = publication.acte === 'publier' ? liveSlug !== undefined : stocke?.discoverable === true;
    // Said only where she pressed: had she left that screen, the App's toast said it.
    if (!oui && route === (publication.acte === 'publier' ? 'publier' : 'k1')) setRefus(toastApp ?? null);
  }, [publication, liveSlug, stocke, route, toastApp]);
  const [sf, setSfRaw] = useState<Storefront>(storefront ?? DEFAULT_STOREFRONT);
  // PERSONNALISER-HONESTY-1 — which header save is in flight, so K4 can say
  // « Enregistrement… » on that card instead of drawing a check it has not earned.
  const [enteteEnCours, setEnteteEnCours] = useState<HeaderStyleKey | undefined>(undefined);
  // MEDIA-2 — the error SLOT must say the same true thing the toast says. It
  // used to be hard-coded « Image trop lourde — 2 Mo max. », which was honest
  // only for the [DEMO] button that once drove it; rewiring that state to real
  // failures made it a wrong cause AND a wrong number on the surface she is
  // still reading ten seconds after the toast has gone.
  const [coverError, setCoverError] = useState<{ title: string; body: string } | null>(null);
  // MEDIA-2 — the portrait upload had NO visible state: she tapped the square and
  // nothing changed for the whole round-trip, so on patchy data she taps again and
  // starts a second pick. The cover has its five states; the portrait gets the one
  // that matters, and the square is inert while it is in flight.
  const [avatarSending, setAvatarSending] = useState(false);
  // ENTETES-C — which kind the framing sheet is open on (null = closed). It
  // opens automatically after a successful upload, and from « Ajuster le
  // cadrage » next to each live photo on K3.
  const [framing, setFraming] = useState<FrameKind | null>(null);
  // SEED-NEUTRE (verifier) — no catalog means NO LIVE SHOP, and a shop that
  // does not exist has zero articles. The K_SEED fallback printed « 8
  // articles » on the first-run K1 row — a demo number on the exact surface
  // this slice cleaned.
  const catalogTotal = catalog !== undefined ? catalog.length : 0;
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // PERSONNALISER-REAL-1 — HER shop arrives asynchronously (the service read
  // resolves after mount), so adopt it when it lands. Guarded on `updatedAt` so a
  // re-render cannot stomp an edit she just made with the value we loaded first.
  const adopted = useRef<string | null>(null);
  useEffect(() => {
    if (storefront === undefined || adopted.current === storefront.updatedAt) return;
    adopted.current = storefront.updatedAt;
    setSfRaw(storefront);
  }, [storefront]);
  // NOTE: per-product voice notes moved OUT of « Aa »/K8 to the Ma Vitrine card
  // mic (founder Option A — recording lives with the product). See voice-sheet.tsx.

  /**
   * PERSONNALISER-REAL-1 — every edit both RENDERS and PERSISTS.
   *
   * The presentation fields ride on every save rather than only the changed
   * one: the service compares field by field and answers `unchanged` for a no-op,
   * so sending them all costs nothing and makes it impossible to forget one at a
   * call site. Cover cycles through here too and simply never matches a patch
   * field — it is not part of the presentation patch (its own slice).
   *
   * SECTIONS RETIRÉES (founder order, 2026-08-13): `sections` no longer rides.
   * This app has no sections editor any more, so carrying `next.sections` would
   * only ever echo a value it can no longer change — and the wire's own law is
   * that an ABSENT field is UNTOUCHED, never cleared (storefront-core merges
   * `...(sections !== undefined ? { sections } : {})`), so a shop already
   * holding sections keeps them through every save made here.
   */
  const appliquer = (next: Storefront): void => {
    setSfRaw(next);
    onStorefrontChange?.(next);
  };
  /**
   * REVENDEUSE-VRAIE-1 (AUDIT-3 A-03) — THE SERVICE FIRST, THEN HER SCREEN.
   * This used to draw her change and announce it before the save had an
   * answer; a refused save left the unsaved text standing as hers. Now her
   * screen takes the change only when the service has it (`true`) or when
   * the phone keeps it for the network (`'attente'`, A-06); a refusal leaves
   * the screen on what is stored, and the App says why. Before her shop is
   * live (`savesPersist === false`) there is nothing to save to: the change
   * is her draft, applied here and said as one by the caller.
   */
  // ONE SAVE AT A TIME (verifier MINOR): the next change is built from `sf`,
  // which moves only once the answer lands — a second tap meanwhile would
  // carry the shop as it was and undo the first. It is not sent.
  const envoiEnCours = useRef(false);
  const enregistrer = async (next: Storefront, opts?: { readonly withOrder?: boolean }): Promise<SaveIssue | 'brouillon'> => {
    if (onSaveIdentity === undefined || savesPersist === false) {
      appliquer(next);
      return 'brouillon';
    }
    if (envoiEnCours.current) return false;
    envoiEnCours.current = true;
    try {
      const issue = await onSaveIdentity(patchDe(next, opts));
      if (issue !== false) appliquer(next);
      return issue;
    } finally {
      envoiEnCours.current = false;
    }
  };
  const patchDe = (next: Storefront, opts?: { readonly withOrder?: boolean }): StorefrontIdentityPatch => ({
      name: next.name,
      tagline: next.tagline,
      bio: next.bio,
      zone: next.zone, // VITRINE-QUARTIER-1 — her quartier finally has a write path
      theme: next.theme,
      featuredItems: next.featuredItems,
      // K5 ▲▼ ONLY (verifier finding): carrying the order on EVERY save let a
      // STALE membership refuse an unrelated edit — publish a product, re-enter,
      // tap a theme before the re-read lands, and the theme was rejected for a
      // curation mismatch it had nothing to do with. The order rides only the
      // save that actually changes it. The service accepts a PERMUTATION only.
      ...(opts?.withOrder === true ? { curatedItems: next.curatedItems } : {}),
  });
  const th = THEMES[sf.theme];

  /**
   * PERSONNALISER-MEDIA-1 — PICK, THEN UPLOAD, THEN SAY WHAT HAPPENED.
   *
   * The states are the same five the design specifies; what drives them is now a
   * real file and a real request instead of two timers. `uploading` lasts exactly
   * as long as the network takes — a state that is TRUE rather than 1 400 ms of
   * theatre. Every failure keeps its own name, because « vous avez refusé
   * l'accès » and « la photo est trop lourde » are different things to tell her.
   */
  /** The reason → sentence mapping is a PURE module so it can be tested by
   *  EXECUTING it. It used to live inline here, where the only reachable tests
   *  were source-text greps — and a verifier proved those stayed green with every
   *  arm of the map scrambled. */
  const uploadFailureMessage = (reason?: string): string => t(uploadFailureCopy(reason).body);

  /** MEDIA-2 — her PORTRAIT, through the seam that shipped with no caller. */
  const pickAndUploadAvatar = async (): Promise<void> => {
    if (onUploadAvatar === undefined) return;
    // THE LOCK COVERS THE PICK, NOT ONLY THE UPLOAD. The decode + resize + re-encode
    // of a 12 MP photo is the SLOWEST leg on a 1 GB phone, and it happens back on
    // this screen. Locking only the network leg left the square tappable through
    // exactly the wait that makes her tap again.
    setAvatarSending(true);
    const picked = await pickPhoto('avatar');
    if (!picked.ok) {
      setAvatarSending(false);
      if (picked.reason === 'refused') onToast(t('k.cover.acces_refuse'));
      else if (picked.reason === 'unreadable') onToast(t('k.cover.illisible'));
      else if (picked.reason === 'too_small') onToast(t('k.cover.trop_petite'));
      return;
    }
    const res = await onUploadAvatar(picked.bytes, picked.contentType, picked.petite);
    setAvatarSending(false);
    onToast(res.ok ? t('k.portrait.toast_en_ligne') : uploadFailureMessage(res.reason));
    // ENTETES-C — a fresh photo starts UNFRAMED (the service dropped any old
    // focus with the new URL); the framing sheet opens right away so placing
    // it is one gesture, not a hunt.
    if (res.ok) setFraming('avatar');
  };

  const pickAndUploadCover = async (): Promise<void> => {
    if (onUploadCover === undefined) return;
    // Same law as the portrait: « ENVOI… » covers the decode too, so the slot is
    // not a live target through the longest part of the wait.
    setSfRaw(coverTo(sf, 'uploading'));
    const picked = await pickPhoto('cover');
    if (!picked.ok) {
      // Her own cancel is NOT an error and says nothing; a refusal explains.
      // Returning to the cover she actually has — NOT to 'none', which would erase
      // a live photograph from the screen because she changed her mind.
      setSfRaw(sf);
      if (picked.reason === 'refused') onToast(t('k.cover.acces_refuse'));
      else if (picked.reason === 'unreadable') onToast(t('k.cover.illisible'));
      else if (picked.reason === 'too_small') onToast(t('k.cover.trop_petite'));
      return;
    }
    const res = await onUploadCover(picked.bytes, picked.contentType, picked.petite);
    if (res.ok) {
      // The SERVICE owns the URL and writes it onto her shop; the App re-reads
      // and the real photograph arrives through `storefront`. No local guess.
      //
      // MEDIA-2: the toast used to read « vérifiée par Séra » — a badge this
      // ecosystem cannot spend falsely, and nothing verifies it since the founder
      // flipped covers to live-on-upload. It says what is true and no more.
      setCoverError(null);
      onToast(t('k.cover.toast_en_ligne'));
      // ENTETES-C — same as the portrait: the new (unframed) cover goes
      // straight to the framing sheet, in her header's own silhouette.
      setFraming('cover');
      return;
    }
    const copy = uploadFailureCopy(res.reason);
    setCoverError({ title: t(copy.title), body: t(copy.body) });
    setSfRaw(coverTo(sf, 'error'));
    onToast(t(copy.body));
  };

  /**
   * ENTETES-C — save HER framing. ONE SAVE, ONE THING (the ENTETES-B
   * headerStyle law): the focus rides ALONE on the wire, never the six-field
   * ride-along, so a stale unrelated field can never refuse it. `null` is the
   * CLEAR order (« Réinitialiser » — back to the header's own framing). Local
   * state mirrors the service's tri-state merge (`withFocus`) for the moment
   * between save and re-read; the adopted service truth then arrives via
   * `storefront`, and a refusal lands as a toast through the App's save seam.
   */
  const saveFraming = async (kind: FrameKind, order: PhotoFocus | null): Promise<void> => {
    const next: Storefront =
      kind === 'cover' ? { ...sf, cover: withFocus(sf.cover, order) } : { ...sf, avatar: withFocus(sf.avatar, order) };
    if (onSaveIdentity === undefined || envoiEnCours.current) return;
    // REVENDEUSE-VRAIE-1 (A-03) — « Cadrage enregistré » only once it is; a
    // refusal keeps the sheet open on her framing (the App says why).
    envoiEnCours.current = true;
    const issue = await onSaveIdentity(kind === 'cover' ? { coverFocus: order } : { avatarFocus: order }).finally(() => {
      envoiEnCours.current = false;
    });
    if (issue === false) return;
    appliquer(next);
    if (issue === true) onToast(t(order === null ? 'k.cadrage.toast_defaut' : 'k.cadrage.toast'));
    setFraming(null);
  };

  const back = (): void => {
    if (route === 'k1') onClose();
    else if (route === 'k5b') setRoute('k5');
    else if (route === 'k2') setRoute(retourK2);
    else setRoute('k1');
  };

  // HER products, resolved ONCE against her real catalog, in her order: the
  // selection screen and the order screen read the same list.
  const produits = sf.curatedItems.map((pid) => fromCatalog(catalog, pid)).filter((p): p is KCatalogItem => p !== undefined);

  /**
   * R35/R36 — what one save came to, said the way K2 says it: « Enregistré »
   * only on the service's yes; a draft said as a draft; a change the phone
   * keeps is said by the App and shown waiting on K1. A refusal keeps her on
   * the screen with her choice, and its sentence.
   */
  const apresEnvoi = (issue: SaveIssue | 'brouillon', suite: KRoute): void => {
    if (issue === false) {
      armerRefus();
      return;
    }
    if (issue === true) onToast(t('k.toast_enregistre'));
    else if (issue === 'brouillon') onToast(shopIsLive === true ? t('k.enreg.pas_charge') : t('k.enreg.brouillon_toast'));
    setRoute(suite);
  };

  return (
    <View style={S.root}>
      {route === 'k1' && (
        <K1
          catalogTotal={catalogTotal}
          sf={sf}
          th={th}
          onBack={onClose}
          go={ouvrir}
          // R37 — the tap opens the review page; nothing is sent from the hub.
          onPublishOnline={onPublishOnline ? () => setRoute('publier') : undefined}
          onListStorefronts={onListStorefronts}
          onRecommencer={onRecommencer}
          onRemettreEnLigne={onRemettreEnLigne ? () => void envoyerPublication('remettre', onRemettreEnLigne) : undefined}
          remettreEnCours={publication?.acte === 'remettre'}
          refus={refus}
          onVoirVentes={onVoirVentes}
          serviceUnconfigured={serviceUnconfigured ?? false}
          liveSlug={liveSlug}
          onOpenBoutique={onOpenBoutique}
          saveWired={onSaveIdentity !== undefined}
          savesPersist={savesPersist ?? false}
          shopIsLive={shopIsLive ?? false}
          enAttente={identiteEnAttente ?? false}
          stocke={stocke}
        />
      )}
      {route === 'publier' && (
        <Publier
          sf={sf}
          th={th}
          catalog={catalog}
          refus={refus}
          envoi={publication?.acte === 'publier'}
          serviceUnconfigured={serviceUnconfigured ?? false}
          onBack={() => setRoute('k1')}
          onCompleter={() => {
            setRetourK2('publier');
            setRoute('k2');
          }}
          onPublier={() => {
            if (onPublishOnline !== undefined) void envoyerPublication('publier', () => onPublishOnline(sf));
          }}
        />
      )}
      {route === 'k2' && (
        <K2
          sf={sf}
          onBack={back}
          refus={refus}
          onSave={async (patch) => {
            const r = saveIdentity(sf, patch);
            if (!r.ok) return;
            effacerRefus();
            // « Enregistré — visible immédiatement » is TRUE only when the save
            // reaches the service — and now only once it HAS (REVENDEUSE-VRAIE-1,
            // A-03): K2 says « Envoi en cours… » meanwhile. Before she is live it
            // is a draft, and saying « visible » would be the fabricated success
            // this project refuses. THREE STATES, THREE SENTENCES (verifier
            // finding): saved for real · her shop exists but its settings have
            // not arrived · not live yet. A refusal keeps her on K2 with what
            // she typed (the App says why); a change the phone keeps for the
            // network goes back to K1, which says it waits.
            const issue = await enregistrer(r.next);
            if (issue === false) {
              armerRefus();
              return;
            }
            if (issue === true) onToast(t(r.toastKey ?? 'k.toast_enregistre'));
            else if (issue === 'brouillon') onToast(shopIsLive === true ? t('k.enreg.pas_charge') : t('k.enreg.brouillon_toast'));
            setRoute(retourK2);
          }}
        />
      )}
      {route === 'k3' && (
        <K3
          sf={sf}
          onBack={back}
          onPickCover={() => void pickAndUploadCover()}
          onRetry={() => {
            setCoverError(null);
            setSfRaw(coverTo(sf, 'none'));
          }}
          coverError={coverError}
          uploadWired={onUploadCover !== undefined && serviceUnconfigured !== true && shopIsLive === true}
          // A slot that cannot succeed says WHY, rather than sitting there dead. She
          // used to be allowed to grant photo access and sit through a full decode
          // before being told to publish her boutique — work that could not help.
          disabledNote={
            serviceUnconfigured === true
              ? t('k.cover.pas_configuree')
              : shopIsLive === true
                ? undefined
                : t('k.cover.pas_encore')
          }
          onPickAvatar={onUploadAvatar !== undefined && serviceUnconfigured !== true && shopIsLive === true ? () => void pickAndUploadAvatar() : undefined}
          avatarSending={avatarSending}
          // ENTETES-C — « Ajuster le cadrage » next to each LIVE photo. Needs a
          // photo to frame AND the save seam (the framing persists through
          // onSaveIdentity, exactly like every K save).
          onAdjustCover={
            onSaveIdentity !== undefined && sf.cover.status === 'live' && sf.cover.url ? () => setFraming('cover') : undefined
          }
          onAdjustAvatar={onSaveIdentity !== undefined && sf.avatar.url ? () => setFraming('avatar') : undefined}
        />
      )}
      {route === 'k4' && (
        <K4
          sf={sf}
          liveSlug={liveSlug}
          // Same guard as K3's « Ajuster le cadrage »: a framing sheet needs a
          // photo to frame AND the save seam the framing persists through.
          onCadrerApres={
            onSaveIdentity !== undefined && sf.cover.status === 'live' && sf.cover.url ? () => setFraming('cover') : undefined
          }
          onBack={back}
          pasCharge={savesPersist !== true && shopIsLive === true}
          // R34 — a palette kept on the phone for the network differs from
          // what the service stores while a change waits: K4 says it waits.
          paletteEnAttente={identiteEnAttente === true && stocke !== undefined && stocke.theme !== sf.theme}
          // The same for a header kept on the phone: its card says it waits.
          enteteEnAttente={identiteEnAttente === true && stocke !== undefined && headerStyleOf(stocke) !== headerStyleOf(sf)}
          refusCouleurs={refus}
          onFermerCouleurs={effacerRefus}
          // R34 — ONE save, through the usual patch (the header never rides it).
          // REVENDEUSE-VRAIE-1 (A-03): « appliquées » only on the service's yes;
          // a draft is said as a draft; a palette the phone keeps is said by the
          // App and shown waiting. A refusal keeps the sheet open on her choice,
          // with the App's sentence (true = the sheet may close).
          onAppliquerCouleurs={async (key) => {
            effacerRefus();
            const issue = await enregistrer(setTheme(sf, key));
            if (issue === false) {
              armerRefus();
              return false;
            }
            if (issue === true) onToast(tf('k.couleurs.toast', { nom: THEMES[key].name }));
            else if (issue === 'brouillon') onToast(shopIsLive === true ? t('k.enreg.pas_charge') : t('k.enreg.brouillon_toast'));
            return true;
          }}
          enteteEnCours={enteteEnCours}
          onPickEntete={(key) => {
            // ENTETES-B — ONE SAVE, ONE THING: the header rides ALONE, never the
            // six-field ride-along, so a stale unrelated field can never refuse
            // it.
            //
            // PERSONNALISER-HONESTY-1 — and it no longer writes local state on
            // the tap. It used to `setSfRaw` immediately, so the card drew its
            // check mark before the service had agreed: the founder tapped
            // « Masque » against a service that still spoke the six-style canon,
            // saw a chosen card AND « Pas enregistré » at once, and nothing was
            // stored. The truth now arrives one way only — the App's read-back
            // lands in `storefront` and the adoption effect sets `sf`.
            //
            // REDESIGN-R4 R33 — it shares the stack's ONE-SAVE guard: two
            // header saves in flight would race their read-backs.
            if (envoiEnCours.current) return;
            // REDESIGN-R4 R37 — before her shop exists there is nothing to save
            // to: the header is her draft, like her colours (the save would only
            // answer a silent no), and it goes out with her first publish.
            if (onSaveIdentity === undefined || savesPersist === false) {
              appliquer({ ...sf, headerStyle: key });
              onToast(shopIsLive === true ? t('k.enreg.pas_charge') : t('k.enreg.brouillon_toast'));
              return;
            }
            envoiEnCours.current = true;
            const avant = sf;
            setEnteteEnCours(key);
            void (async () => {
              try {
                const ok = await onSaveIdentity?.({ headerStyle: key });
                if (ok === true) onToast(tf('k.entete.toast', { nom: t(`k.entete.nom_${key}`) }));
                // A header the phone keeps for the network is shown as hers,
                // waiting (its card and the hub row say so); the App said why.
                // The read-back keeps its `updatedAt`, so it is never adopted.
                else if (ok === 'attente') appliquer({ ...avant, headerStyle: key });
                // a refusal already carries its own true sentence from the App
              } finally {
                envoiEnCours.current = false;
                setEnteteEnCours(undefined);
              }
            })();
          }}
        />
      )}
      {route === 'k5' && (
        <K5
          sf={sf}
          produits={produits}
          choix={selection ?? sf.featuredItems}
          refus={refus}
          onBack={back}
          // A pick is decided by the SAME rule the save used to apply on each
          // tap (togglePin: two at most, never a new sold-out pick); nothing
          // leaves the phone until « Enregistrer la sélection ».
          onChoisir={(pid, inStock) => {
            const r = togglePin({ ...sf, featuredItems: selection ?? sf.featuredItems }, pid, inStock);
            if (!r.ok) return t(r.toastKey);
            setSelection(r.next.featuredItems);
            return null;
          }}
          onSave={async (choix) => {
            effacerRefus();
            const issue = await enregistrer({ ...sf, featuredItems: choix });
            if (issue !== false) setSelection(null);
            apresEnvoi(issue, 'k1');
          }}
          onOrganiser={() => setRoute('k5b')}
        />
      )}
      {route === 'k5b' && (
        <K5b
          sf={sf}
          produits={produits}
          refus={refus}
          onBack={back}
          // THE WHOLE ORDER, ONCE: her new order rides the one save that
          // changes it (the service accepts a permutation only, and never
          // queues one — see App's save).
          onSave={async (ordre) => {
            effacerRefus();
            apresEnvoi(await enregistrer({ ...sf, curatedItems: ordre }, { withOrder: true }), 'k5');
          }}
        />
      )}
      {/* ENTETES-C — ONE framing sheet, two kinds; it reads the LIVE sf, so
          the photo a just-finished upload wrote arrives through adoption. */}
      <FramingSheet
        visible={framing !== null}
        kind={framing ?? 'cover'}
        sf={sf}
        onSave={saveFraming}
        onClose={() => setFraming(null)}
      />
    </View>
  );
}

/* ------------------------------------------------------------------- K1 -- */

/**
 * REDESIGN-R4 R26 — WHERE EACH PART OF HER SHOP STANDS, from facts the app
 * already holds, never guessed: before her shop is on the service everything
 * is a draft (or not loaded yet, if it exists); a part that differs from what
 * the service stores while a change waits on the phone is waiting; anything
 * else is what the service stores.
 */
type EtatPart = 'enregistre' | 'attente' | 'brouillon' | 'pas_charge';
const ETAT_PART: Record<EtatPart, { cle: string; ton: ChipTone }> = {
  enregistre: { cle: 'k.rangee.enregistre', ton: 'ok' },
  attente: { cle: 'k.rangee.attente', ton: 'warn' },
  brouillon: { cle: 'k.rangee.brouillon', ton: 'muted' },
  pas_charge: { cle: 'k.rangee.pas_charge', ton: 'muted' },
};
const PARTS: Record<'k2' | 'k3' | 'k4' | 'k5', (sf: Storefront) => unknown[]> = {
  k2: (sf) => [sf.name, sf.tagline, sf.bio, sf.zone],
  k3: (sf) => [sf.cover.focus, sf.avatar.focus],
  k4: (sf) => [sf.theme, sf.headerStyle],
  k5: (sf) => [sf.featuredItems],
};

function K1({ sf, th, onBack, go, onPublishOnline, onRecommencer, onRemettreEnLigne, remettreEnCours, refus, onVoirVentes, onListStorefronts, serviceUnconfigured, liveSlug, onOpenBoutique, saveWired, savesPersist, shopIsLive, catalogTotal, enAttente, stocke }: { sf: Storefront; th: (typeof THEMES)[VitrineThemeKey]; onBack: () => void; go: (r: KRoute) => void; onPublishOnline?: (() => void) | undefined; onRecommencer?: (() => void) | undefined; onRemettreEnLigne?: (() => void) | undefined; remettreEnCours?: boolean; refus?: string | null | undefined; onVoirVentes?: (() => void) | undefined; onListStorefronts?: (() => void) | undefined; serviceUnconfigured?: boolean; liveSlug?: string | undefined; onOpenBoutique?: ((slug: string) => void) | undefined; saveWired?: boolean; savesPersist?: boolean; shopIsLive?: boolean; catalogTotal?: number | undefined; enAttente?: boolean; stocke?: Storefront | undefined }) {
  // RECOMMENCER — the two-step stays local to K1: a destructive-adjacent act
  // needs its consequences read before its button, and a stray tap must cost
  // nothing (« Garder mon adresse » is the way out). REDESIGN-R4 R40: the
  // second step is a dialog over K1.
  const [confirmeRecommencer, setConfirmeRecommencer] = useState(false);
  const coverSub =
    sf.cover.status === 'live' ? t('k.row.cover_live') : sf.cover.status === 'pending' ? t('k.row.cover_pending') : t('k.row.cover_defaut');
  const etatDe = (part: keyof typeof PARTS): EtatPart => {
    if (savesPersist !== true) return shopIsLive === true ? 'pas_charge' : 'brouillon';
    if (enAttente === true && stocke !== undefined && JSON.stringify(PARTS[part](sf)) !== JSON.stringify(PARTS[part](stocke))) return 'attente';
    return 'enregistre';
  };
  const rows: { key: keyof typeof PARTS; glyph: React.ReactNode; title: string; sub: string }[] = [
    { key: 'k2', glyph: <Text style={S.rowGlyphText}>Aa</Text>, title: t('k.row.identite'), sub: sf.tagline || t('k.row.identite_sub') },
    { key: 'k3', glyph: <IconCamera size={18} color={SHOP.deep} />, title: t('k.row.cover'), sub: coverSub },
    { key: 'k4', glyph: <Text style={S.rowGlyphText}>◐</Text>, title: t('k.row.theme'), sub: sf.theme === 'laterite' ? tf('k.row.theme_defaut', { nom: th.name }) : th.name },
    { key: 'k5', glyph: <IconStarK size={18} filled={false} />, title: t('k.row.une'), sub: tf('k.row.une_sub', { n: String(sf.featuredItems.length), total: String(catalogTotal) }) },
    // SECTIONS RETIRÉES (founder order, 2026-08-13) — the « Sections » row left
    // with its two screens. The canon `sections` FIELD stays on the wire, but
    // nothing renders it now: the buyer page stopped on 2026-08-19.
  ];
  return (
    <ScrollView style={S.screen} contentContainerStyle={S.scrollPad}>
      <KHeader
        title={t('k.title')}
        onBack={onBack}
        pill={<StatusChip tone={sf.discoverable ? 'ok' : 'muted'} label={t(sf.discoverable ? 'k.etat_publiee' : 'k.etat_privee')} />}
      />
      {/* REDESIGN-R4 R39 — HER SHOP IS OFFLINE (the service's own
          `discoverable`, as on the accueil): said before anything else, with
          the one way back. The stored shop does not say who took it offline,
          so the card names no one. */}
      {liveSlug !== undefined && stocke?.discoverable === false ? (
        <Card>
          <Text style={S.recommencerTitre}>{t('k.hors_ligne.titre')}</Text>
          <View>
            <Text style={S.rowTitle}>{t('k.hors_ligne.nouvelles')}</Text>
            <Text style={S.noteCardText}>{t('accueil.hors_ligne_corps')}</Text>
          </View>
          {/* Read from the service: an order already placed never reads the
              shop's `discoverable` (only the shop page, the quote and the
              wish-list doors do), so payment, Séra and her gain go on. */}
          <View>
            <Text style={S.rowTitle}>{t('k.hors_ligne.en_cours')}</Text>
            <Text style={S.noteCardText}>{t('k.hors_ligne.en_cours_corps')}</Text>
          </View>
          {refus !== null && refus !== undefined ? (
            <View style={S.noteWarn}>
              <Text style={S.noteWarnText}>{refus}</Text>
            </View>
          ) : null}
          {onRemettreEnLigne !== undefined ? (
            <PrimaryButton
              label={remettreEnCours === true ? t('k.publier.envoi') : t('accueil.hors_ligne_action')}
              disabled={remettreEnCours === true}
              onPress={onRemettreEnLigne}
            />
          ) : null}
          {onVoirVentes !== undefined ? <SecondaryButton label={t('k.hors_ligne.ventes')} onPress={onVoirVentes} /> : null}
        </Card>
      ) : null}
      {/* REVENDEUSE-VRAIE-1 (AUDIT-3 A-06) — queued is pending, never done:
          a change kept on the phone for the network is SAID here. R38: and,
          while her shop is online, what her clients see meanwhile. */}
      {enAttente === true ? (
        <View style={S.noteRose}>
          <Text style={S.recommencerTitre}>{t('k.attente.titre')}</Text>
          <Text style={S.noteRoseText}>{t('attente.bandeau_un')}</Text>
          {stocke?.discoverable === true ? (
            <View style={S.attenteSuite}>
              <Text style={S.recommencerTitre}>{t('k.attente.en_ligne_titre')}</Text>
              <Text style={S.noteRoseText}>{t('k.attente.en_ligne_corps')}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      {/* C-K1 — carte aperçu en direct */}
      <CarteApercu sf={sf} th={th} />
      {/* The pointer to her real page only where that button opens it: before
          her shop exists, « Voir ma boutique en ligne » lists names (review MINOR). */}
      <Text style={S.previewLegend}>
        {liveSlug !== undefined && onOpenBoutique !== undefined ? `${t('k.apercu_legende')} ${t('k.apercu_vraie_page')}` : t('k.apercu_legende')}
      </Text>
      {/* C-K2 — the four rows, in the pack's order, each with its own state */}
      <View style={S.rowsCard}>
        {rows.map((r, i) => {
          const etat = ETAT_PART[etatDe(r.key)];
          return (
            <Pressable key={r.key} style={({ pressed }) => [S.row, i > 0 && S.rowDivider, pressed && S.pressed]} onPress={() => go(r.key)} accessibilityRole="button">
              <View style={S.rowGlyph}>{r.glyph}</View>
              <View style={S.rowBody}>
                <Text style={S.rowTitle}>{r.title}</Text>
                <Text style={S.rowSub} numberOfLines={1}>{r.sub}</Text>
                <View style={S.rowEtat}>
                  <StatusChip tone={etat.ton} label={t(etat.cle)} />
                </View>
              </View>
              <Text style={S.rowChevron}>›</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={S.kActions}>
        {/* RESELLER-STOREFRONT-WRITE-1 — the app's real calls to the live service.
            Shown only when the seam is wired (App passes the handlers); the K-screen
            tests, which mount nothing here, are unaffected. */}
        {/* RESELLER-UX-1 item 6 (founder walk) — « Mettre ma boutique en ligne » is a
            FIRST-TIME action: once her shop is live (liveSlug read back from the
            service), the CTA retires. A create button on an already-created shop is
            a promise the tap cannot keep — the service would answer `idempotent`
            and nothing would change, a button that appears to work and does not. */}
        {onPublishOnline && liveSlug === undefined && (
          <PrimaryButton label={t('k.publier.cta')} onPress={onPublishOnline} />
        )}
        {/* EN-LIGNE-1 — the way back for a shop closed to buyers (canon 3.27.0
            §4.1) now sits in the offline card above (REDESIGN-R4 R39). */}
        {/* RESELLER-SEAM-HONESTY-1 — the seam resolved to `null`, so this build cannot
            write. The note is stated BEFORE the tap, not only after it: the old
            behaviour showed « En ligne » and wrote nothing. Deliberately NOT styled as
            an error — no red, no icon, quiet secondary type — because nothing is broken
            and she did nothing wrong. */}
        {onPublishOnline && liveSlug === undefined && serviceUnconfigured && (
          <Text style={S.unconfiguredNote}>{t('k.publier.non_relie_note')}</Text>
        )}
        {/* PERSONNALISER-REAL-1 — BEFORE she is live, her shop does not exist on the
            service, so an edit here is a DRAFT: it rides up with « mettre en ligne ».
            Stated before she types, not discovered when it vanishes. Same quiet
            secondary type as the note above — nothing is broken. */}
        {saveWired === true && savesPersist === false && !serviceUnconfigured && (
          <Text style={S.unconfiguredNote}>{shopIsLive === true ? t('k.enreg.pas_charge') : t('k.enreg.brouillon')}</Text>
        )}
        {/* « Voir ma boutique en ligne » — with a LIVE slug it OPENS HER PUBLIC PAGE
            (the founder tapped this and saw nothing: it only ever listed names in a
            toast). Without one it keeps the honest listing fallback. */}
        {liveSlug !== undefined && onOpenBoutique !== undefined ? (
          <SecondaryButton label={t('k.publier.voir')} onPress={() => onOpenBoutique(liveSlug)} />
        ) : onListStorefronts ? (
          <SecondaryButton label={t('k.publier.voir')} onPress={onListStorefronts} />
        ) : null}
        {/* RECOMMENCER (founder, 2026-08-18) — a live shop can start over under a
            NEW address derived from its current name. Two steps: the quiet action
            opens a card that says the consequences in plain words, and only its
            own button sends. Hidden until the shop is live — before that, the
            first publish already derives the address from her name. */}
        {onRecommencer !== undefined && liveSlug !== undefined && (
          <GhostButton label={t('k.recommencer.action')} onPress={() => setConfirmeRecommencer(true)} />
        )}
      </View>
      {onRecommencer !== undefined && liveSlug !== undefined && (
        <FeuilleRecommencer
          ouverte={confirmeRecommencer}
          // The address is made from the STORED name — the one the act copies.
          nom={stocke?.name ?? sf.name}
          adresse={boutiqueShareUrl(liveSlug)}
          onConfirmer={() => { setConfirmeRecommencer(false); onRecommencer(); }}
          onGarder={() => setConfirmeRecommencer(false)}
        />
      )}
      {/* bande encre — jamais modifiable */}
      <View style={S.inkBand}>
        <Text style={S.inkBandText}>
          <Text style={S.inkBandBold}>{t('k.jamais_titre')}</Text> {tf('k.jamais_corps', { slug: sf.slug === '' ? '/v/…' : `/v/${sf.slug}` })}
        </Text>
      </View>
    </ScrollView>
  );
}

/**
 * REDESIGN-R4 R40 — « Repartir avec une nouvelle adresse ? ». Says, before the
 * button, exactly what App's `recommencer` does: the new shop is created from
 * the old one's name, quartier and category only, so its address is new and
 * every other setting starts from the service's default; nothing is deleted,
 * but the old shop is taken offline first, so its old link opens the closed
 * card that names it (« … n’est pas en ligne »). Her sales are not named: the
 * new shop belongs to a new reseller id, so this phone cannot promise where
 * they show. « Garder mon adresse » and the phone's Back send nothing.
 */
function FeuilleRecommencer({ ouverte, nom, adresse, onConfirmer, onGarder }: { ouverte: boolean; nom: string; adresse: string; onConfirmer: () => void; onGarder: () => void }) {
  return (
    <Modal visible={ouverte} transparent={false} animationType="slide" onRequestClose={onGarder}>
      <SafeAreaView style={S.couleursPage}>
        <ScrollView contentContainerStyle={S.couleursCorps}>
          <Text style={S.vSheetTitle}>{t('k.recommencer.titre')}</Text>
          <Card>
            <Text style={S.rowTitle}>{nom}</Text>
            <Text style={S.rowSub}>{t('k.recommencer.adresse')}</Text>
            <Text style={S.noteCardText}>{adresse}</Text>
          </Card>
          <Card>
            <Text style={S.recommencerTitre}>{t('k.recommencer.change_titre')}</Text>
            <Text style={S.noteCardText}>{t('k.recommencer.change_adresse')}</Text>
            <Text style={S.noteCardText}>{t('k.recommencer.change_apparence')}</Text>
            <Text style={S.noteCardText}>{t('k.recommencer.change_textes')}</Text>
            <Text style={S.noteCardText}>{t('k.recommencer.change_produits')}</Text>
            <Text style={S.noteCardText}>{t('k.recommencer.change_ancienne')}</Text>
          </Card>
          <Card>
            <Text style={S.recommencerTitre}>{t('k.recommencer.garde_titre')}</Text>
            <Text style={S.noteCardText}>{t('k.recommencer.garde_nom')}</Text>
          </Card>
          <View style={S.kActions}>
            <PrimaryButton label={t('k.recommencer.confirmer')} onPress={onConfirmer} />
            <GhostButton label={t('k.recommencer.annuler')} onPress={onGarder} />
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

/** C-K1 — the small summary card, drawn by the hub and by the review page
 *  (R37): her name, phrase and palette as the screens hold them. */
function CarteApercu({ sf, th }: { sf: Storefront; th: (typeof THEMES)[VitrineThemeKey] }) {
  const initial = sf.name.replace(/^Chez\s+/i, '').charAt(0).toUpperCase();
  return (
    <View style={S.previewCard}>
      <View style={[S.previewCover, { backgroundColor: th.soft }]}>
        <Text style={[S.previewFiligrane, { color: th.accent }]}>{initial}</Text>
      </View>
      <View style={S.previewBody}>
        <View style={[S.previewAvatar, { backgroundColor: th.accent }]}>
          <Text style={[S.previewAvatarText, { color: th.on }]}>{initial}</Text>
        </View>
        <View style={S.previewNameRow}>
          <Text style={S.previewName} numberOfLines={1}>{sf.name}</Text>
          {/* SEED-NEUTRE — no check mark beside an empty name: a dangling
              badge on a shop with no name yet is a claim about nothing. */}
          {sf.name !== '' ? <IconCheckK size={13} color={th.accent} /> : null}
        </View>
        {sf.tagline ? <Text style={S.previewTagline} numberOfLines={1}>{sf.tagline}</Text> : null}
        <View style={[S.previewChip, { backgroundColor: th.soft }]}>
          <Text style={[S.previewChipText, { color: th.deep }]}>{t('vit.chip_sera')}</Text>
        </View>
      </View>
    </View>
  );
}

/* --------------------------------------------------------------- R37 ---- */

/**
 * REDESIGN-R4 R37 — « Mettre ma boutique en ligne »: what goes out, BEFORE
 * the one send. Her identity as it stands, the same summary card, what her
 * products are today, and her link — which does not exist until the service
 * creates her shop, so none is shown or computed (MONEY-SHAPE-1). The send is
 * the App's publish; the page leaves only when the service gave her shop an
 * address, and a « no » is said here, in the App's sentence.
 */
function Publier({ sf, th, catalog, refus, envoi, serviceUnconfigured, onBack, onCompleter, onPublier }: { sf: Storefront; th: (typeof THEMES)[VitrineThemeKey]; catalog: readonly KCatalogItem[] | undefined; refus: string | null; envoi: boolean; serviceUnconfigured: boolean; onBack: () => void; onCompleter: () => void; onPublier: () => void }) {
  const nomManque = sf.name.trim() === '';
  const quartierManque = sf.zone.trim() === '';
  const ligne = (label: string, valeur: string, requis: boolean) => (
    <View>
      <Text style={S.rowSub}>{label}</Text>
      {valeur.trim() !== '' ? (
        <Text style={S.rowTitle}>{valeur}</Text>
      ) : requis ? (
        <View style={S.rowEtat}>
          <StatusChip tone="warn" label={t('k.publier.a_completer')} />
        </View>
      ) : (
        <Text style={S.noteCardText}>{t('k.publier.sans_phrase')}</Text>
      )}
    </View>
  );
  return (
    <ScrollView style={S.screen} contentContainerStyle={S.scrollPad}>
      {/* While the service answers, she stays: its answer is told on this page. */}
      <KHeader title={t('k.publier.cta')} onBack={envoi ? () => undefined : onBack} />
      <Text style={S.subTitle}>{t('k.publier.page_intro')}</Text>
      <Card>
        <Overline>{t('k.row.identite')}</Overline>
        {ligne(t('k.publier.nom'), sf.name, true)}
        {ligne(t('k.publier.quartier'), sf.zone, true)}
        {ligne(t('k.publier.phrase'), sf.tagline, false)}
        {/* The App refuses a blank name or quartier anyway; the page says so first. */}
        {nomManque || quartierManque ? (
          <>
            <Text style={S.noteCardText}>{t('k.publier.identite_manque')}</Text>
            <SecondaryButton label={t('k.publier.completer')} onPress={onCompleter} disabled={envoi} />
          </>
        ) : null}
      </Card>
      <Card style={S.publierSection}>
        <Overline>{t('k.publier.section_apercu')}</Overline>
        <CarteApercu sf={sf} th={th} />
        <Text style={S.previewLegend}>{t('k.apercu_legende')}</Text>
      </Card>
      <Card style={S.publierSection}>
        <Overline>{t('k.publier.section_produits')}</Overline>
        {/* No shop, no products: the service refuses an add before her shop
            exists (« no boutique, no publication », 2026-08-11). A shop read
            from the service carries its real count. */}
        <Text style={S.noteCardText}>
          {catalog === undefined ? t('k.publier.produits_apres') : tf('k.publier.produits_n', { n: String(catalog.length) })}
        </Text>
      </Card>
      <Card style={S.publierSection}>
        <Overline>{t('k.publier.section_lien')}</Overline>
        <Text style={S.noteCardText}>{t('k.publier.lien_apres')}</Text>
      </Card>
      {refus !== null ? (
        <View style={S.noteWarn}>
          <Text style={S.noteWarnText}>{refus}</Text>
        </View>
      ) : null}
      <View style={S.kActions}>
        <PrimaryButton
          label={envoi ? t('k.publier.envoi') : t('k.publier.publier')}
          disabled={envoi || nomManque || quartierManque}
          onPress={onPublier}
        />
        {serviceUnconfigured ? <Text style={S.unconfiguredNote}>{t('k.publier.non_relie_note')}</Text> : null}
        {/* Back to the hub, nothing sent. */}
        <GhostButton label={t('k.publier.continuer')} onPress={onBack} disabled={envoi} />
      </View>
    </ScrollView>
  );
}

/* ------------------------------------------------------------- K2 / K2b -- */

/** The refusals that name HER SHOP'S NAME — the sentences `saveRefusalToastKey`
 *  gives the name's rules (length and the store-name policy). */
const NOM_REFUS = ['k.identite.nom_requis', 'k.identite.nom_plateforme', 'k.identite.nom_contact', 'k.identite.nom_mots'] as const;

function K2({ sf, onBack, onSave, refus }: { sf: Storefront; onBack: () => void; onSave: (p: { name: string; tagline: string; bio: string; zone: string }) => Promise<void> | void; refus?: string | null | undefined }) {
  // REVENDEUSE-VRAIE-1 (A-03) — while the service has not answered, the button
  // says so and cannot be pressed twice; a refusal gives it back with her text.
  const [envoi, setEnvoi] = useState(false);
  const monte = useRef(true);
  useEffect(() => () => { monte.current = false; }, []);
  const [name, setName] = useState(sf.name);
  const [tagline, setTagline] = useState(sf.tagline);
  const [bio, setBio] = useState(sf.bio);
  // VITRINE-QUARTIER-1 (founder defect report 2026-08-02): the quartier was
  // written once at CREATE and no screen could ever change it — every shop
  // stayed on the seeded « Gounghin, Ouagadougou » for ever. Same required
  // rule as the name: a shop must keep a quartier, so blank disables save.
  const [zone, setZone] = useState(sf.zone);
  const nameInvalid = name.trim().length < NAME_MIN; // K2b state
  const zoneInvalid = zone.trim().length === 0;
  const invalid = nameInvalid || zoneInvalid;
  // REDESIGN-R4 R27 — the service's refusal, in its own sentence, on the
  // field it names (the name's four rules); any other refusal names no field
  // and sits above the button. What she typed stays in the fields either way.
  const refusNom = refus !== null && refus !== undefined && NOM_REFUS.some((k) => t(k) === refus);
  const refusForm = refus !== null && refus !== undefined && !refusNom ? refus : null;
  /**
   * CLAVIER-K2 (founder, 2026-08-15: « fix K2 ») — THE KEYPAD COMES OFF THE FORM.
   *
   * This module had no keyboard handling at all: not one of its scroll surfaces
   * yielded an inch or let a tap through. The app shell's KeyboardAvoidingView
   * covers Android; it is deliberately inert on iOS, where the work is done by
   * the scroll surface itself — so on an iPhone the keypad sat on the BIO, the
   * multiline field at the bottom of four, and on « Enregistrer » beneath it.
   *
   * `automaticallyAdjustKeyboardInsets` only brings the CARET to the keyboard's
   * edge, which would leave the save button underneath, so the focused row also
   * asks to be lifted with slack below it — the same pair the fiche uses.
   *
   * `keyboardShouldPersistTaps="handled"` is SAFE HERE, and that is checked
   * rather than assumed: these four fields write live through `onChange`, and
   * `CountedField`'s blur-time `onCommit` is not passed by this screen. On the
   * fiche the same prop published a markup of 0 precisely because that field
   * committed on blur alone.
   */
  const liste = useRef<ScrollViewInstance>(null);
  /** Enough for the field below plus « Enregistrer l’identité » and the pad under it. */
  const SOUS_LE_CHAMP = 140;
  const lever = (handle: number | null): void => {
    if (handle === null) return;
    liste.current?.scrollResponderScrollNativeHandleToKeyboard?.(handle, SOUS_LE_CHAMP, true);
  };
  return (
    <ScrollView
      ref={liste}
      style={S.screen}
      contentContainerStyle={S.scrollPad}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
    >
      {/* While the service answers, she stays: its answer is told on this screen (review MINOR). */}
      <KHeader title={t('k.identite.title')} onBack={envoi ? () => undefined : onBack} />
      {/* REDESIGN-R4 R27 — the pack's order: name, welcome line, presentation,
          and the quartier last. */}
      <CountedField label={t('k.identite.nom_label')} value={name} max={24} onChange={setName} onFocusField={lever} invalid={nameInvalid || refusNom} invalidNote={nameInvalid ? t('k.identite.nom_requis') : (refus ?? '')} />
      <CountedField label={t('k.identite.tagline_label')} value={tagline} max={40} onChange={setTagline} onFocusField={lever} placeholder={t('k.identite.tagline_ph')} />
      <CountedField label={t('k.identite.bio_label')} value={bio} max={160} onChange={setBio} onFocusField={lever} placeholder={t('k.identite.bio_ph')} multiline />
      <CountedField label={t('k.identite.zone_label')} value={zone} max={ZONE_MAX} onChange={setZone} onFocusField={lever} placeholder={t('k.identite.zone_ph')} invalid={zoneInvalid} invalidNote={t('k.identite.zone_requise')} />
      {/* QUARTIER-SEUL-1 — buyers read her area with its city: when the city is
          written for her she sees what they will read, and when she names a
          place without deliveries she learns it here, not from a lost sale. */}
      {zoneInvalid ? null : zoneWithoutDelivery(zone) ? (
        <View style={S.noteWarn}>
          <Text style={S.noteWarnText}>{t('k.identite.zone_sans_livraison')}</Text>
        </View>
      ) : zoneWithCity(zone.trim()) !== zone.trim() ? (
        <Text style={S.fieldAide}>{tf('k.identite.zone_lue', { zone: zoneWithCity(zone.trim()) })}</Text>
      ) : null}
      <View style={S.noteRose}>
        {/* SEED-NEUTRE — before her shop exists there IS no link; « /v/… » says
            « to come » instead of printing the demo's address. */}
        <Text style={S.noteRoseText}>{tf('k.identite.note_slug', { slug: sf.slug === '' ? '/v/…' : `/v/${sf.slug}` })}</Text>
      </View>
      {refusForm !== null ? (
        <View style={S.noteWarn}>
          <Text style={S.noteWarnText}>{refusForm}</Text>
        </View>
      ) : null}
      <View style={S.kActions}>
        <PrimaryButton
          label={envoi ? t('k.publier.envoi') : t('k.identite.enregistrer')}
          disabled={invalid || envoi}
          onPress={() => {
            setEnvoi(true);
            void Promise.resolve(onSave({ name, tagline, bio, zone })).finally(() => {
              if (monte.current) setEnvoi(false);
            });
          }}
        />
        {/* « Annuler » leaves without sending: what is stored stays as it was. */}
        {!envoi ? <GhostButton label={t('k.annuler')} onPress={onBack} /> : null}
      </View>
    </ScrollView>
  );
}

function CountedField({ label, value, max, onChange, onCommit, placeholder, multiline, invalid, invalidNote, onFocusField }: { label: string; value: string; max: number; onChange: (v: string) => void; onCommit?: (v: string) => void; placeholder?: string; multiline?: boolean; invalid?: boolean; invalidNote?: string; onFocusField?: ((handle: number | null) => void) | undefined }) {
  const [focused, setFocused] = useState(false);
  const champ = useRef<TextInputInstance>(null);
  return (
    <View style={S.field}>
      <View style={S.fieldHead}>
        <Text style={S.fieldLabel}>{label}</Text>
        <Text style={[S.fieldCount, value.length >= max && S.fieldCountLimit]}>{value.length}/{max}</Text>
      </View>
      <TextInput
        ref={champ}
        style={[S.fieldInput, multiline && S.fieldInputMulti, focused && S.fieldInputFocus, invalid && S.fieldInputError]}
        value={value}
        maxLength={max}
        onChangeText={onChange}
        // SEED-NEUTRE — the field carries its own name for a screen reader (it
        // had none), which is also what lets the walks target it exactly.
        accessibilityLabel={label}
        placeholder={placeholder}
        placeholderTextColor={sharedColour.disabledCtaFg}
        multiline={multiline}
        onFocus={() => {
          setFocused(true);
          // CLAVIER-K2 — the screen owns the scroll surface and is the only
          // thing that can lift THIS row clear of the keypad.
          onFocusField?.(findNodeHandle(champ.current) ?? null);
        }}
        onBlur={() => {
          setFocused(false);
          // The COMMIT point (verifier finding): typing is local, leaving the
          // field is the save. Absent `onCommit` ⇒ unchanged behaviour.
          onCommit?.(value);
        }}
      />
      {invalid && invalidNote ? <Text style={S.fieldError}>{invalidNote}</Text> : null}
    </View>
  );
}

/* ------------------------------------------------------------- K3 / K3b -- */

function K3({ sf, onBack, onPickCover, onRetry, uploadWired, onPickAvatar, coverError, avatarSending, disabledNote, onAdjustCover, onAdjustAvatar }: { sf: Storefront; onBack: () => void; onPickCover: () => void; onRetry: () => void; uploadWired?: boolean; onPickAvatar?: (() => void) | undefined; coverError?: { title: string; body: string } | null; avatarSending?: boolean | undefined; disabledNote?: string | undefined; onAdjustCover?: (() => void) | undefined; onAdjustAvatar?: (() => void) | undefined }) {
  const st = sf.cover.status;
  /**
   * CADRE-COUVERTURE (founder order 2026-08-03: « on couverture & portrait
   * change the photo frame and remove the square rule there, cause the frame
   * badly cropped it »).
   *
   * The slot was a FIXED 120px band with `resizeMode="cover"`, so a portrait
   * photograph was beheaded — he sent the screenshot. This is the same defect
   * the opportunités grid and the buyer's product page already had, on the one
   * screen whose whole job is showing him his photograph.
   *
   * The measurement is the photo's own, via `onLoad`, bounded by `cadreRatio`
   * — the SAME rule the product cards use, so « what a frame may do to a photo »
   * has one answer in this app rather than three.
   *
   * UNMEASURED ⇒ the old 120px band, unchanged: the empty, uploading and error
   * states have no photograph to measure and must keep the box they had.
   */
  const [coverRatio, setCoverRatio] = useState<number | null>(null);
  return (
    <ScrollView style={S.screen} contentContainerStyle={S.scrollPad}>
      <KHeader title={t('k.cover.title')} onBack={onBack} />
      <Text style={S.caps}>{t('k.cover.caps')}</Text>
      {/* C-K4 — le slot 5 états */}
      {/* PERSONNALISER-MEDIA-1 — THE SLOT IS THE ACTION. It used to be an inert
          View beside a « [DEMO] simuler » button; tapping it now opens her photos
          and uploads the real bytes. Sans seam (`uploadWired` false) it stays
          inert rather than pretending. */}
      {st === 'none' && (
        <Pressable
          style={({ pressed }) => [S.coverSlot, S.coverSlotDashed, pressed && S.pressed]}
          onPress={uploadWired === true ? onPickCover : undefined}
          accessibilityRole="button"
          accessibilityLabel={t('k.cover.ajouter')}
        >
          <IconCamera size={26} color={SHOP.accent} />
          <Text style={S.coverAddText}>{t('k.cover.ajouter')}</Text>
          <Text style={S.coverSpecs}>{t('k.cover.specs')}</Text>
        </Pressable>
      )}
      {st === 'uploading' && (
        <View style={[S.coverSlot, S.coverSlotFilled]}>
          <Text style={S.coverCapsState}>{t('k.cover.envoi')}</Text>
          <View style={S.coverTrack}><View style={S.coverBar} /></View>
        </View>
      )}
      {(st === 'pending' || st === 'live') && (
        <View style={[S.coverSlot, S.coverSlotPhoto, coverRatio !== null ? { height: undefined, aspectRatio: coverRatio } : null]}>
          {/* HER ACTUAL PHOTOGRAPH — the slot used to draw a coloured field with a
              pill and no image, so « en ligne » was a claim about nothing.
              CADRE-COUVERTURE: the slot now takes THIS photo's proportions, so
              nothing is cut off; `contain` because on this screen he is checking
              his picture, not previewing a crop — « Ajuster le cadrage » is
              where the header's real framing is decided. */}
          {sf.cover.url ? (
            <Image
              source={{ uri: sf.cover.url }}
              style={StyleSheet.absoluteFill}
              resizeMode="contain"
              onLoad={(e) => {
                const src = e.nativeEvent.source as { width?: number; height?: number } | undefined;
                if (src?.width !== undefined && src?.height !== undefined) {
                  const r = cadreRatio(src.width, src.height);
                  setCoverRatio((prev) => (prev === r ? prev : r));
                }
              }}
            />
          ) : null}
        </View>
      )}
      {/* THE BADGE SITS BELOW HER PHOTOGRAPH, never on it (founder, 2026-08-18:
          « on the photo the word "en ligne" hides the face »). It used to be a
          child of the frame above, top-left, which is exactly where a face
          lands in a portrait cover. A state badge must never cost her the view
          of her own picture. */}
      {(st === 'pending' || st === 'live') && (
        <View style={[S.pill, S.pillSous, st === 'pending' ? S.pillWarn : S.pillOk]}>
          <Text style={[S.pillText, { color: st === 'pending' ? sharedColour.warnFgAlt : sharedColour.okFg }]}>{t(st === 'pending' ? 'k.cover.pilule_verif' : 'k.cover.pilule_ligne')}</Text>
        </View>
      )}
      {st === 'error' && (
        <View style={[S.coverSlot, S.coverSlotError]}>
          <Text style={S.coverErrTitle}>{coverError?.title ?? t('k.cover.err_titre')}</Text>
          <Text style={S.coverErrBody}>{coverError?.body ?? t('k.cover.err_corps')}</Text>
          <Pressable style={({ pressed }) => [S.ghostSmall, pressed && S.pressed]} onPress={onRetry}><Text style={S.ghostSmallText}>{t('k.cover.reessayer')}</Text></Pressable>
        </View>
      )}
      {st === 'none' && (
        <View style={S.noteSable}>
          <Text style={S.noteSableText}>{disabledNote ?? t('k.cover.note_defaut')}</Text>
        </View>
      )}
      {st === 'pending' && <View style={S.noteWarn}><Text style={S.noteWarnText}>{t('k.cover.note_verif')}</Text></View>}
      {/* MEDIA-2 — « Retirer la couverture » REMOVED NOTHING. It flipped local
          state only: no remove route exists, so her cliente kept seeing the old
          cover and it reappeared on the next read. A silent fabricated removal on
          real data. Replacing the photo is the thing that genuinely works today —
          the upload overwrites, and goes live as it lands (no candidate is held).
          REDESIGN-R4 R28 — each photo has its two acts, in the pack's order:
          « Choisir une photo », then « Ajuster le cadrage » on a live one. */}
      {(uploadWired === true && st !== 'uploading') || (st === 'live' && onAdjustCover !== undefined) ? (
        <View style={S.kActions}>
          {uploadWired === true && (
            <GhostButton label={t('k.photos.choisir')} accessibilityLabel={t('k.photos.choisir_couverture')} onPress={onPickCover} />
          )}
          {/* ENTETES-C — the second act on a LIVE photo: slide it inside her
              header's own frame. */}
          {st === 'live' && onAdjustCover !== undefined && (
            <GhostButton label={t('k.cadrage.ajuster')} accessibilityLabel={t('k.cadrage.ajuster_couverture')} onPress={onAdjustCover} />
          )}
        </View>
      ) : null}
      {/* The [DEMO] simulate row is GONE (founder: « there are still some mocks in
          every feature »). The states above are now driven by a real upload. */}
      <Text style={[S.caps, S.capsGap]}>{t('k.portrait.caps')}</Text>
      {/* C-K5 — segments portrait */}
      <PortraitSegments sf={sf} onPickAvatar={onPickAvatar} sending={avatarSending} onAdjust={onAdjustAvatar} />
    </ScrollView>
  );
}

function PortraitSegments({ sf, onPickAvatar, sending, onAdjust }: { sf: Storefront; onPickAvatar?: (() => void) | undefined; sending?: boolean | undefined; onAdjust?: (() => void) | undefined }) {
  const [mode, setMode] = useState<'monogram' | 'photo'>(sf.avatar.mode);
  const th = THEMES[sf.theme];
  const initial = sf.name.replace(/^Chez\s+/i, '').charAt(0).toUpperCase();
  return (
    <View>
      <View style={S.segTrack}>
        {(['monogram', 'photo'] as const).map((m) => (
          <Pressable key={m} style={[S.segBtn, mode === m && S.segBtnActive]} onPress={() => setMode(m)} accessibilityRole="button" accessibilityState={{ selected: mode === m }}>
            <Text style={[S.segText, mode === m && S.segTextActive]}>{t(m === 'monogram' ? 'k.portrait.monogramme' : 'k.portrait.photo')}</Text>
          </Pressable>
        ))}
      </View>
      {mode === 'monogram' ? (
        <View style={S.portraitRow}>
          <View style={[S.portraitDisc, { backgroundColor: th.accent }]}>
            <Text style={[S.portraitDiscText, { color: th.on }]}>{initial}</Text>
          </View>
          <Text style={S.portraitNote}>{t('k.portrait.note_monogramme')}</Text>
        </View>
      ) : (
        <View style={S.portraitRow}>
          {/* MEDIA-2 — THIS SLOT WAS A DEAD VIEW. The service could already store an
              avatar; the app had no caller, so she tapped a camera icon and nothing
              happened. It is a Pressable now, and it shows the portrait she chose.
              Without the seam it stays visibly inert rather than pretending. */}
          <Pressable
            style={({ pressed }) => [S.portraitSlotDashed, pressed && onPickAvatar !== undefined && S.pressed]}
            onPress={sending === true ? undefined : onPickAvatar}
            accessibilityRole="button"
            accessibilityState={{ busy: sending === true }}
            accessibilityLabel={t('k.portrait.photo')}
          >
            {sending === true ? (
              <Text style={S.coverCapsState}>{t('k.cover.envoi')}</Text>
            ) : sf.avatar.url ? (
              <Image source={{ uri: sf.avatar.url }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            ) : (
              <IconCamera size={20} color={sharedColour.disabledCtaFg} />
            )}
          </Pressable>
          <Text style={S.portraitNote}>{t('k.portrait.note_photo')}</Text>
        </View>
      )}
      {/* REDESIGN-R4 R28 — the portrait's two acts, as the cover's. The square
          above stays a way in too; the named button is the one she reads. */}
      {mode === 'photo' && (onPickAvatar !== undefined || (sf.avatar.url !== undefined && onAdjust !== undefined)) ? (
        <View style={S.kActions}>
          {onPickAvatar !== undefined && (
            <GhostButton label={t('k.photos.choisir')} accessibilityLabel={t('k.photos.choisir_portrait')} onPress={onPickAvatar} disabled={sending === true} />
          )}
          {/* ENTETES-C — her portrait's framing, shown only when a real photo
              exists to frame. */}
          {sf.avatar.url !== undefined && onAdjust !== undefined && (
            <GhostButton label={t('k.cadrage.ajuster')} accessibilityLabel={t('k.cadrage.ajuster_portrait')} onPress={onAdjust} />
          )}
        </View>
      ) : null}
    </View>
  );
}

/**
 * REDESIGN-R4 R31 — « Choisir une apparence ». Her header designs first, then
 * her colours, each named as her shop holds it. The two are separate choices
 * and neither ever changes the other: a header card opens its preview (R33),
 * where only « Appliquer ce modèle » writes the header; her colours change
 * only from their own sheet (R34).
 */
function K4({ sf, onBack, onPickEntete, enteteEnCours, liveSlug, onCadrerApres, pasCharge, paletteEnAttente, enteteEnAttente, refusCouleurs, onAppliquerCouleurs, onFermerCouleurs }: { sf: Storefront; onBack: () => void; onPickEntete: (k: HeaderStyleKey) => void; enteteEnCours?: HeaderStyleKey | undefined; liveSlug?: string | undefined; onCadrerApres?: (() => void) | undefined; pasCharge: boolean; paletteEnAttente: boolean; enteteEnAttente: boolean; refusCouleurs: string | null; onAppliquerCouleurs: (k: VitrineThemeKey) => Promise<boolean>; onFermerCouleurs: () => void }) {
  /**
   * APERÇU AVANT D'APPLIQUER (founder flow, 2026-08-03): a tap no longer
   * changes her shop — it opens the sheet showing that header on her REAL page.
   * « Appliquer » in the sheet is what writes it, and sliding the sheet down
   * leaves everything as it was.
   *
   * WHY THIS IS THE SAFER SHAPE, not just the prettier one: the old grid saved
   * on every tap, so browsing forty-three styles meant forty-three writes to
   * her live shop, each one visible to any client who happened to be looking.
   */
  const [apercu, setApercu] = useState<HeaderStyleKey | null>(null);
  // R34 — her colours' sheet. The same law as the header: looking is not
  // applying, so the palettes moved off this page into a sheet that saves once.
  const [couleurs, setCouleurs] = useState(false);
  // ENTETES-B — the canon headers as cards: name + a one-line whisper of
  // character. ENTETES-APERÇU (founder order 2026-08-03) added the SILHOUETTE
  // above the name, so the shape each style gives her cover is visible before
  // the tap — the comment that used to stand here said there were no preview
  // thumbnails, and that is no longer true.
  const currentEntete = headerStyleOf(sf);
  const enCours = enteteEnCours;
  // A RETIRED key stays hers (its stored key is never rewritten) but has no
  // card and no catalog name: her buyer page draws the default header for it,
  // so the default is the name she reads.
  const nomModele = t(`k.entete.nom_${(PICKABLE_HEADER_STYLES as readonly string[]).includes(currentEntete) ? currentEntete : 'classique'}`);
  // The previews wear HER chosen colours, so the header cards answer « what
  // will my shop look like » in her own palette.
  const thCourant = THEMES[sf.theme];
  const fermerCouleurs = (): void => {
    setCouleurs(false);
    onFermerCouleurs();
  };
  return (
    <ScrollView style={S.screen} contentContainerStyle={S.scrollPad}>
      <KHeader title={t('k.apparence.titre')} onBack={onBack} />
      {/* Her shop exists but its settings have not arrived: what this screen
          names is not hers yet, and it says so. */}
      {pasCharge ? (
        <View style={S.noteSable}>
          <Text style={S.noteSableText}>{t('k.enreg.pas_charge')}</Text>
        </View>
      ) : null}
      {/* R31/R32 — the header designs first: every pickable one, in the
          registry's order (no groups: the registry has none). */}
      <Text style={S.caps}>{t('k.apparence.modeles_caps')}</Text>
      {/* Before her settings arrive, this screen holds the app's defaults, not
          hers: it names nothing as hers and applies nothing (a change here
          would only be drawn on the phone, then undone by the first read). */}
      {!pasCharge ? <Text style={S.apparenceActuel}>{tf('k.apparence.modele_actuel', { nom: nomModele })}</Text> : null}
      {!pasCharge && enteteEnAttente ? (
        <View style={S.rowEtat}>
          <StatusChip tone="warn" label={t('k.rangee.attente')} />
        </View>
      ) : null}
      <Text style={S.subTitle}>{t('k.apparence.modeles_aide')}</Text>
      <View style={S.themeGrid}>
        {PICKABLE_HEADER_STYLES.map((key) => {
          const selected = !pasCharge && currentEntete === key;
          // One header save at a time: the cards rest while one is out.
          const inerte = pasCharge || enCours !== undefined;
          return (
            <Pressable key={key} style={[S.themeCard, selected ? S.themeCardSelected : S.themeCardRest]} onPress={() => setApercu(key)} disabled={inerte} accessibilityRole="button" accessibilityHint={t('k.apparence.essayer')} accessibilityState={{ selected, disabled: inerte }}>
              <EnteteApercu spec={frameSpecFor(key, 'cover')} deep={thCourant.deep} soft={thCourant.soft} accent={thCourant.accent} />
              <View style={S.themeNameRow}>
                <Text style={S.themeName}>{t(`k.entete.nom_${key}`)}</Text>
                {key === 'classique' && (
                  <View style={S.defautPill}><Text style={S.defautPillText}>{t('k.theme.defaut')}</Text></View>
                )}
              </View>
              <Text style={S.enteteSub}>{t(`k.entete.sub_${key}`)}</Text>
              {/* PERSONNALISER-HONESTY-1 — the check mark means STORED, never
                  « tapped ». `selected` reads the adopted storefront, so it
                  appears when the service has accepted and the read-back has
                  landed; while the save is in flight the card says so, and a
                  refusal simply never becomes a check (law 7: queued is
                  pending, never done). */}
              {enCours === key ? (
                <Text style={S.enteteEnCours}>{t('k.entete.en_cours')}</Text>
              ) : selected && enteteEnAttente ? (
                // A header kept on the phone for the network waits: never a check.
                <View style={S.couleurEtat}>
                  <StatusChip tone="warn" label={t('k.rangee.attente')} />
                </View>
              ) : selected ? (
                <View style={S.themeCheck}>
                  <IconCheckK size={14} color={shopColour.onPrimary} />
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      {/* R31/R34 — then her colours, named, and the one way to change them.
          The swatches are the palette's own bytes, never the app's. */}
      <Text style={[S.caps, S.capsGap]}>{t('k.apparence.couleurs_caps')}</Text>
      <Card>
        {!pasCharge ? (
          <View style={S.couleursResume}>
            <View style={S.couleursPastilles}>
              <View style={[S.swatch, { backgroundColor: thCourant.accent }]} />
              <View style={[S.swatch, { backgroundColor: thCourant.deep }]} />
              <View style={[S.swatch, { backgroundColor: thCourant.soft }]} />
            </View>
            <View style={S.rowBody}>
              <Text style={S.rowTitle}>{tf('k.apparence.couleurs_actuelles', { nom: thCourant.name })}</Text>
              {/* A palette kept on the phone for the network is waiting, never applied. */}
              {paletteEnAttente ? (
                <View style={S.rowEtat}>
                  <StatusChip tone="warn" label={t('k.rangee.attente')} />
                </View>
              ) : null}
            </View>
          </View>
        ) : null}
        <SecondaryButton label={t('k.apparence.changer_couleurs')} onPress={() => setCouleurs(true)} disabled={pasCharge || enCours !== undefined} />
      </Card>
      <View style={S.noteCard}><Text style={S.noteCardText}>{t('k.apparence.note')}</Text></View>
      <EnteteApercuSheet
        visible={apercu !== null}
        styleKey={apercu}
        label={apercu === null ? '' : t(`k.entete.nom_${apercu}`)}
        liveSlug={liveSlug}
        themeTones={{ deep: thCourant.deep, soft: thCourant.soft, accent: thCourant.accent }}
        onApply={(k) => {
          setApercu(null);
          onPickEntete(k);
          // CADRER TOUT DE SUITE (founder 2026-08-04: « when a reseller decides
          // to appliquer a theme and tap on it I want the next slide to be to
          // adjust the photo on the frame at the same time instead going back
          // to another screen couverture & portrait to do that »).
          //
          // HE IS DESCRIBING ONE DECISION, NOT TWO. Every header frames the
          // cover differently — Royale's medallion and Héritage's strip keep
          // completely different parts of the same photograph — so the moment a
          // style is applied is exactly the moment the framing is wrong and she
          // knows it. Sending her to another screen to fix what this screen just
          // broke is the app making its own structure her problem.
          //
          // ONLY WHEN THERE IS SOMETHING TO FRAME: the caller passes this
          // undefined unless a LIVE cover exists, so applying a style on a shop
          // with no photograph does what it always did and opens nothing.
          onCadrerApres?.();
        }}
        onClose={() => setApercu(null)}
      />
      <FeuilleCouleurs
        ouverte={couleurs}
        actuelle={sf.theme}
        enAttente={paletteEnAttente}
        refus={refusCouleurs}
        onAppliquer={async (k) => {
          if (await onAppliquerCouleurs(k)) setCouleurs(false);
        }}
        onAnnuler={fermerCouleurs}
      />
    </ScrollView>
  );
}

/**
 * REDESIGN-R4 R34 — « Les couleurs de ma boutique ». The eight palettes in
 * their own colours (THEMES-8: every preset has a card), the one on her shop
 * said « Actuelle » in words. A tap only CHOOSES — nothing leaves the phone;
 * « Appliquer cette palette » sends ONE save and the palette is said applied
 * only on the service's yes. « Annuler » and the phone's Back save nothing. A
 * refusal is said here (this sheet covers the App's toast), her choice kept.
 */
function FeuilleCouleurs({ ouverte, actuelle, enAttente, refus, onAppliquer, onAnnuler }: { ouverte: boolean; actuelle: VitrineThemeKey; enAttente: boolean; refus: string | null; onAppliquer: (k: VitrineThemeKey) => Promise<void>; onAnnuler: () => void }) {
  const [envoi, setEnvoi] = useState(false);
  const monte = useRef(true);
  useEffect(() => () => { monte.current = false; }, []);
  const appliquer = (k: VitrineThemeKey): void => {
    setEnvoi(true);
    void onAppliquer(k).finally(() => {
      if (monte.current) setEnvoi(false);
    });
  };
  return (
    // Back does nothing while the save is out (the amount sheet's rule): its
    // answer comes to this sheet.
    <Modal visible={ouverte} transparent={false} animationType="slide" onRequestClose={envoi ? () => undefined : onAnnuler}>
      {/* The body mounts per opening, so her choice always starts on the
          colours her shop has. */}
      {ouverte ? <CorpsCouleurs actuelle={actuelle} enAttente={enAttente} refus={refus} envoi={envoi} onAppliquer={appliquer} onAnnuler={onAnnuler} /> : null}
    </Modal>
  );
}

function CorpsCouleurs({ actuelle, enAttente, refus, envoi, onAppliquer, onAnnuler }: { actuelle: VitrineThemeKey; enAttente: boolean; refus: string | null; envoi: boolean; onAppliquer: (k: VitrineThemeKey) => void; onAnnuler: () => void }) {
  const [choix, setChoix] = useState<VitrineThemeKey>(actuelle);
  return (
    <SafeAreaView style={S.couleursPage}>
      <ScrollView contentContainerStyle={S.couleursCorps}>
        <Text style={S.vSheetTitle}>{t('k.couleurs.titre')}</Text>
        <Text style={S.subTitle}>{t('k.couleurs.aide')}</Text>
        <View style={S.themeGrid}>
          {(Object.keys(THEMES) as VitrineThemeKey[]).map((key) => {
            const th = THEMES[key];
            const choisie = choix === key;
            return (
              <Pressable key={key} style={[S.themeCard, choisie ? S.themeCardSelected : S.themeCardRest]} onPress={() => setChoix(key)} disabled={envoi} accessibilityRole="button" accessibilityState={{ selected: choisie, disabled: envoi }}>
                <WovenBand accent={th.accent} gold={GOLD_BUYER} height={10} />
                <View style={S.themeSwatches}>
                  <View style={[S.swatch, { backgroundColor: th.accent }]} />
                  <View style={[S.swatch, { backgroundColor: th.deep }]} />
                  <View style={[S.swatch, { backgroundColor: th.soft }]} />
                </View>
                <View style={S.themeNameRow}>
                  <Text style={S.themeName}>{th.name}</Text>
                  {key === 'laterite' && (
                    <View style={S.defautPill}><Text style={S.defautPillText}>{t('k.theme.defaut')}</Text></View>
                  )}
                </View>
                {/* Which one is on her shop, and which one she chose, in words —
                    never by a border colour alone. */}
                {key === actuelle || choisie ? (
                  <View style={S.couleurEtat}>
                    {/* A palette kept on the phone is not on her shop yet: it waits. */}
                    {key === actuelle ? (enAttente ? <StatusChip tone="warn" label={t('k.rangee.attente')} /> : <StatusChip tone="ok" label={t('k.couleurs.actuelle')} />) : null}
                    {choisie && key !== actuelle ? <StatusChip tone="ink" label={t('k.couleurs.choisie')} /> : null}
                  </View>
                ) : null}
                {choisie && (
                  <View style={S.themeCheck}>
                    <IconCheckK size={14} color={shopColour.onPrimary} />
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
        {choix !== actuelle ? <Text style={S.apparenceActuel}>{tf('k.couleurs.choix', { nom: THEMES[choix].name })}</Text> : null}
        {refus !== null ? (
          <View style={S.noteWarn}>
            <Text style={S.noteWarnText}>{refus}</Text>
          </View>
        ) : null}
        <View style={S.kActions}>
          <PrimaryButton
            label={envoi ? t('k.publier.envoi') : t('k.couleurs.appliquer')}
            disabled={choix === actuelle || envoi}
            onPress={() => onAppliquer(choix)}
          />
          {/* « Annuler » leaves without sending: her shop keeps its colours. */}
          {!envoi ? <GhostButton label={t('k.annuler')} onPress={onAnnuler} /> : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/* ------------------------------------------------------------- K5 / K5b -- */

/** VIGNETTE — 44 px of art, the SMALLEST product render in the app, and the one
 *  that repeats most: every row asks for the small copy, never the full photo. */
function ArtProduit({ p }: { p: KCatalogItem }) {
  return p.assetRefs[0] !== undefined ? (
    <Image source={{ uri: vignette(p.assetRefs[0]) }} style={S.orderArt as unknown as ImageStyle} resizeMode="cover" />
  ) : (
    <View style={S.orderArt} />
  );
}

/** B2 (verifier): a blank card is not a state. Two honest causes, told apart by
 *  what the SERVICE says she has: no articles yet vs a catalog that could not
 *  load while her shop has articles. */
function AucunProduit({ sf }: { sf: Storefront }) {
  return (
    <View style={S.dashedCard}>
      <Text style={S.dashedTitle}>{t(sf.curatedItems.length === 0 ? 'k.une.zero_titre' : 'k.une.charge_titre')}</Text>
      <Text style={S.dashedBody}>{t(sf.curatedItems.length === 0 ? 'k.une.zero_corps' : 'k.une.charge_corps')}</Text>
    </View>
  );
}

/**
 * REDESIGN-R4 R35 — « Vos produits à la une ». She chooses up to two on the
 * phone (the same rule the old tap-to-save applied: two at most, never a new
 * sold-out pick, the refusal said right under the list), sees her selection,
 * and it leaves ONCE with « Enregistrer la sélection ». « Retour » (the header)
 * leaves without saving. Her products are her real listings, never samples.
 */
function K5({ sf, produits, choix, refus, onBack, onChoisir, onSave, onOrganiser }: { sf: Storefront; produits: readonly KCatalogItem[]; choix: readonly string[]; refus: string | null; onBack: () => void; onChoisir: (pid: string, inStock: boolean) => string | null; onSave: (choix: readonly string[]) => Promise<void>; onOrganiser: () => void }) {
  const [envoi, setEnvoi] = useState(false);
  const monte = useRef(true);
  useEffect(() => () => { monte.current = false; }, []);
  // The rule's own sentence when a pick is refused; it leaves on her next pick.
  const [avis, setAvis] = useState<string | null>(null);
  const inchange = JSON.stringify(choix) === JSON.stringify(sf.featuredItems);
  const choisis = choix.map((pid) => produits.find((p) => p.pid === pid)).filter((p): p is KCatalogItem => p !== undefined);
  return (
    <ScrollView style={S.screen} contentContainerStyle={S.scrollPad}>
      <KHeader title={t('k.une.title')} onBack={envoi ? () => undefined : onBack} />
      <Text style={S.subTitle}>{t('k.une.sous_titre')}</Text>
      <Text style={S.caps}>{t('k.selection.caps')}</Text>
      <Card>
        <Text style={S.rowSub}>{tf('k.selection.compte', { n: String(choix.length), cap: String(FEATURED_CAP) })}</Text>
        {choix.length === 0 ? <Text style={S.rowTitle}>{t('k.selection.vide')}</Text> : choisis.map((p) => <Text key={p.pid} style={S.rowTitle} numberOfLines={1}>{p.name}</Text>)}
      </Card>
      <Text style={S.caps}>{t('k.selection.produits_caps')}</Text>
      {produits.length === 0 ? (
        <AucunProduit sf={sf} />
      ) : (
        <>
          <Text style={S.subTitle}>{t('k.selection.aide')}</Text>
          <View style={S.rowsCard}>
            {produits.map((p, i) => {
              const choisi = choix.includes(p.pid);
              return (
                <Pressable
                  key={p.pid}
                  style={({ pressed }) => [S.orderRow, i > 0 && S.rowDivider, choisi && S.orderRowChoisi, !p.inStock && S.orderRowEpuise, pressed && S.pressed]}
                  onPress={() => setAvis(onChoisir(p.pid, p.inStock))}
                  accessibilityRole="button"
                  accessibilityState={{ selected: choisi }}
                >
                  <ArtProduit p={p} />
                  <View style={S.rowBody}>
                    <Text style={S.orderName} numberOfLines={1}>{p.name}</Text>
                    {choisi || !p.inStock ? (
                      <View style={S.rowEtat}>
                        {/* A chosen product that sold out says both: her clientes do not see it à la une while it is out (review MINOR). */}
                        {choisi ? <StatusChip tone="ok" label={t('k.une.pilule')} /> : null}
                        {!p.inStock ? <StatusChip tone="muted" label={t('vitrine.etat_epuise')} /> : null}
                      </View>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </>
      )}
      {avis !== null ? (
        <View style={S.noteWarn}>
          <Text style={S.noteWarnText}>{avis}</Text>
        </View>
      ) : null}
      {refus !== null ? (
        <View style={S.noteWarn}>
          <Text style={S.noteWarnText}>{refus}</Text>
        </View>
      ) : null}
      <View style={S.kActions}>
        <PrimaryButton
          label={envoi ? t('k.publier.envoi') : t('k.selection.enregistrer')}
          disabled={inchange || envoi}
          onPress={() => {
            setEnvoi(true);
            void onSave(choix).finally(() => {
              if (monte.current) setEnvoi(false);
            });
          }}
        />
      </View>
      <Text style={S.caps}>{t('k.selection.ordre_caps')}</Text>
      <Text style={S.subTitle}>{t('k.selection.ordre_aide')}</Text>
      <GhostButton label={t('k.ordre.title')} onPress={onOrganiser} disabled={envoi} />
    </ScrollView>
  );
}

/**
 * REDESIGN-R4 R36 — « Organiser mes produits ». « Monter » / « Descendre »
 * move a product on the phone (no drag); « Enregistrer l’ordre » sends the
 * WHOLE order once — a permutation of her own products, nothing added or
 * dropped. « Annuler » and the header leave without saving. An order never
 * waits on the phone for the network (App's save), so a send without network
 * is said as not saved, with the rule in plain words.
 */
/** The same products, whatever their order. */
const memesProduits = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');

function K5b({ sf, produits, refus, onBack, onSave }: { sf: Storefront; produits: readonly KCatalogItem[]; refus: string | null; onBack: () => void; onSave: (ordre: readonly string[]) => Promise<void> }) {
  const [envoi, setEnvoi] = useState(false);
  const monte = useRef(true);
  useEffect(() => () => { monte.current = false; }, []);
  const [ordre, setOrdre] = useState<readonly string[]>(sf.curatedItems);
  const parPid = new Map(produits.map((p) => [p.pid, p]));
  const lignes = ordre.map((pid) => parPid.get(pid)).filter((p): p is KCatalogItem => p !== undefined);
  const inchange = JSON.stringify(ordre) === JSON.stringify(sf.curatedItems);
  // Her shop re-read while she orders (a kept add landing) changes WHICH
  // products she has; the service takes a permutation of exactly those, so
  // her order starts again from the shop as it now is (review MINOR).
  useEffect(() => {
    setOrdre((o) => (memesProduits(o, sf.curatedItems) ? o : sf.curatedItems));
  }, [sf.curatedItems]);
  // A move swaps with the nearest product she can SEE in that direction; one
  // the catalog cannot show keeps its place (review MINOR).
  const deplacer = (pid: string, dir: -1 | 1): void =>
    setOrdre((o) => moveItem({ ...sf, curatedItems: [...o] }, pid, dir, (x) => parPid.has(x)).curatedItems);
  return (
    <ScrollView style={S.screen} contentContainerStyle={S.scrollPad}>
      <KHeader title={t('k.ordre.title')} onBack={envoi ? () => undefined : onBack} />
      <Text style={S.subTitle}>{t('k.ordre.sous_titre')}</Text>
      {lignes.length === 0 ? (
        <AucunProduit sf={sf} />
      ) : (
        <View style={S.rowsCard}>
          {lignes.map((p, i) => (
            <View key={p.pid} style={[S.ordreCarte, i > 0 && S.rowDivider]}>
              <View style={[S.ordreLigne, !p.inStock && S.orderRowEpuise]}>
                <ArtProduit p={p} />
                <View style={S.rowBody}>
                  <Text style={S.orderName} numberOfLines={1}>{p.name}</Text>
                  {sf.featuredItems.includes(p.pid) || !p.inStock ? (
                    <View style={S.rowEtat}>
                      {sf.featuredItems.includes(p.pid) ? <StatusChip tone="ok" label={t('k.une.pilule')} /> : null}
                      {!p.inStock ? <StatusChip tone="muted" label={t('vitrine.etat_epuise')} /> : null}
                    </View>
                  ) : null}
                </View>
              </View>
              <View style={S.ordreBoutons}>
                <View style={S.ordreBoutonCase}>
                  <GhostButton label={t('k.une.monter')} onPress={() => deplacer(p.pid, -1)} disabled={i === 0} />
                </View>
                <View style={S.ordreBoutonCase}>
                  <GhostButton label={t('k.une.descendre')} onPress={() => deplacer(p.pid, 1)} disabled={i === lignes.length - 1} />
                </View>
              </View>
            </View>
          ))}
        </View>
      )}
      <View style={S.noteSable}><Text style={S.noteSableText}>{t('k.une.note_epuise')}</Text></View>
      {refus !== null ? (
        <View style={S.noteWarn}>
          <Text style={S.noteWarnText}>{refus}</Text>
          {refus === t('k.enreg.echec') ? <Text style={S.noteWarnText}>{t('k.ordre.hors_ligne')}</Text> : null}
        </View>
      ) : null}
      <View style={S.kActions}>
        <PrimaryButton
          label={envoi ? t('k.publier.envoi') : t('k.ordre.enregistrer')}
          disabled={inchange || envoi}
          onPress={() => {
            setEnvoi(true);
            void onSave(ordre).finally(() => {
              if (monte.current) setEnvoi(false);
            });
          }}
        />
        {!envoi ? <GhostButton label={t('k.annuler')} onPress={onBack} /> : null}
      </View>
    </ScrollView>
  );
}
