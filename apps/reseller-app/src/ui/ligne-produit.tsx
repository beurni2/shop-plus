/**
 * REDESIGN-R4 phase 3 (R22) — one of HER products as a row on Ma Vitrine:
 * the photograph, the name, her gain, and what is true of it today. The whole
 * row opens the product (R23); nothing on it acts by itself.
 *
 * Her gain is the figure on the row (his card « Keep her gain first »): the
 * same net the product page leads with, and only one this phone can vouch for
 * (a price the service signed, or the amount of an add still on her phone).
 * A product she cannot sell today shows no gain at all, because no sale can
 * start from it (R25).
 *
 * Two chips, two facts (R22): what the supply says of the product, and, when
 * there is one, what still waits on her phone for it. Neither hides the other.
 *
 * The filter row above the list (Tous · Disponibles · Indisponibles · En
 * attente) is here too: four permanent labels, each with its count, one
 * selected. A filter only narrows what she sees; it never hides a product the
 * shop holds, and « Tous » is always one tap away.
 */
import { memo } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { type as t2, radius } from '@platform/ui-tokens';
import { spacing, touch, interaction, dimension } from '@platform/ui-tokens/legacy';
import { sharedColour, shopColour } from './couleurs';
import { DISPLAY_FAMILY, TEXT_FAMILY, TEXT_FAMILY_BOLD } from './faso-fonts';
import { StatusChip, type ChipTone } from './kit';
import { IconChevron } from './icons';
import { t, tf } from '../i18n';
import { formatFcfa } from '../earnings';
import { vignette } from '../vitrine/vignette';
import { estIndisponible, FILTRES_VITRINE, type AttenteProduit, type Dispo, type FiltreVitrine } from '../vitrine/etat-produit';

const rmax = (v: number | { readonly min: number; readonly max: number }): number =>
  typeof v === 'number' ? v : v.max;
const w = (n: number): '400' | '700' | '800' => String(n) as '400' | '700' | '800';

/** The chip each supply fact wears, in her words. */
export const CHIP_DISPO: Record<Dispo, { readonly tone: ChipTone; readonly cle: string }> = {
  disponible: { tone: 'ok', cle: 'vitrine.etat_disponible' },
  epuise: { tone: 'bad', cle: 'vitrine.etat_epuise' },
  retire: { tone: 'bad', cle: 'vitrine.etat_retire' },
  inconnu: { tone: 'muted', cle: 'vitrine.etat_inconnu' },
};

const FILTRE_CLE: Record<FiltreVitrine, string> = {
  tous: 'vitrine.filtre_tous',
  disponibles: 'vitrine.filtre_disponibles',
  indisponibles: 'vitrine.filtre_indisponibles',
  attente: 'vitrine.filtre_attente',
};

export const LigneProduit = memo(function LigneProduit({
  pid,
  nom,
  photo,
  net,
  dispo,
  attente,
  onOuvrir,
}: {
  readonly pid: string;
  readonly nom: string;
  readonly photo: string | undefined;
  /** Her net on this product, or null when it is not known (no figure is invented). */
  readonly net: number | null;
  /** Two plain props, not one object, so an unchanged row is not drawn again. */
  readonly dispo: Dispo;
  readonly attente: AttenteProduit;
  readonly onOuvrir: (pid: string) => void;
}) {
  const chip = CHIP_DISPO[dispo];
  const montrerGain = net !== null && !estIndisponible(dispo);
  return (
    <Pressable
      style={({ pressed }) => [S.ligne, pressed && S.presse]}
      onPress={() => onOuvrir(pid)}
      accessibilityRole="button"
      accessibilityLabel={tf('vitrine.ouvrir_produit', { nom })}
    >
      {photo !== undefined ? (
        <Image source={{ uri: vignette(photo) }} style={S.photo} resizeMode="cover" />
      ) : (
        <View style={[S.photo, S.sansPhoto]}>
          <Text style={S.initiale}>{nom.slice(0, 1)}</Text>
        </View>
      )}
      <View style={S.texte}>
        <Text style={S.nom} numberOfLines={2}>{nom}</Text>
        {montrerGain ? (
          <Text style={S.gain}>{tf('vitrine.ligne_gain', { amount: formatFcfa(net) })}</Text>
        ) : null}
        <View style={S.chip}>
          <StatusChip tone={chip.tone} label={t(chip.cle)} />
          {attente !== null ? (
            <StatusChip tone="warn" label={t(attente === 'ajout' ? 'attente.chip_ajout' : 'attente.chip_retrait')} />
          ) : null}
        </View>
      </View>
      <IconChevron size={dimension.iconSizePx.badge} color={sharedColour.sub} />
    </Pressable>
  );
});

export function FiltresVitrine({
  actif,
  comptes,
  onChoisir,
}: {
  readonly actif: FiltreVitrine;
  readonly comptes: Readonly<Record<FiltreVitrine, number>>;
  readonly onChoisir: (f: FiltreVitrine) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={S.filtres} contentContainerStyle={S.filtresRangee}>
      {FILTRES_VITRINE.map((f) => {
        const on = f === actif;
        const libelle = tf('vitrine.filtre_compte', { label: t(FILTRE_CLE[f]), n: String(comptes[f]) });
        return (
          <Pressable
            key={f}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={libelle}
            onPress={() => onChoisir(f)}
            style={[S.filtre, on && S.filtreOn]}
          >
            <Text style={[S.filtreTexte, on && S.filtreTexteOn]}>{libelle}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** 64 px: the pack's row photograph, built from the touch target. */
const PHOTO = touch.minTargetPx + spacing.lg;

const S = StyleSheet.create({
  ligne: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: touch.minTargetPx,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: rmax(radius.buttonSecondary),
    backgroundColor: sharedColour.card,
    borderWidth: interaction.hairline.thin,
    borderColor: sharedColour.hairline,
    marginBottom: spacing.xs,
  },
  presse: { opacity: interaction.pressedOpacity, transform: [{ scale: interaction.pressScale }] },
  photo: { width: PHOTO, height: PHOTO, borderRadius: rmax(radius.buttonSecondary), backgroundColor: shopColour.soft },
  sansPhoto: { alignItems: 'center', justifyContent: 'center' },
  initiale: { color: shopColour.deep, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.view.size), fontWeight: w(t2.scale.view.wght) },
  texte: { flex: 1, gap: spacing.xs },
  nom: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  gain: { color: shopColour.deep, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght), fontVariant: ['tabular-nums'] },
  chip: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  filtres: { marginBottom: spacing.sm, flexGrow: 0 },
  filtresRangee: { gap: spacing.xs, paddingRight: spacing.lg, alignItems: 'center' },
  filtre: {
    minHeight: touch.minTargetPx,
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: interaction.hairline.strong,
    borderColor: shopColour.soft,
    backgroundColor: sharedColour.card,
    paddingHorizontal: spacing.md,
  },
  filtreOn: { backgroundColor: shopColour.soft, borderColor: shopColour.primary },
  filtreTexte: { color: sharedColour.sub, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.pill.size), fontWeight: w(t2.scale.pill.wght) },
  filtreTexteOn: { color: shopColour.deep },
});
