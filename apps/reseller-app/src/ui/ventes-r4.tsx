/**
 * REDESIGN-R4 phase 5a (R49, R53) — the pieces her sales and gains screens
 * share: the « Mes ventes / Mes gains » switch, the filter row, and one sale
 * as a row.
 *
 * The switch is two permanent labels, one selected; it changes which of the
 * two views she reads, never what either one says. The row puts her gain
 * first (his card « Keep her gain first »), then the product, the day, and
 * what is true of the sale today. A sale that carries no gain says so in
 * words: no figure stands in for « none ».
 */
import { memo } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { type as t2, radius } from '@platform/ui-tokens';
import { spacing, touch, interaction, dimension } from '@platform/ui-tokens/legacy';
import { sharedColour, shopColour } from './couleurs';
import { DISPLAY_FAMILY, TEXT_FAMILY, TEXT_FAMILY_BOLD } from './faso-fonts';
import { StatusChip } from './kit';
import { IconChevron } from './icons';
import { t, tf } from '../i18n';
import { formatFcfa } from '../earnings';
import { vignette } from '../vitrine/vignette';
import { FILTRES_VENTES, type FiltreVentes, type VenteR4 } from '../sales/ventes-r4';

const rmax = (v: number | { readonly min: number; readonly max: number }): number =>
  typeof v === 'number' ? v : v.max;
const w = (n: number): '400' | '700' | '800' => String(n) as '400' | '700' | '800';

export type VueVentes = 'ventes' | 'gains';

export function SwitchVentesGains({ vue, onChoisir }: { readonly vue: VueVentes; readonly onChoisir: (v: VueVentes) => void }) {
  return (
    <View style={S.switch}>
      {(['ventes', 'gains'] as const).map((v) => {
        const on = v === vue;
        return (
          <Pressable
            key={v}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => { if (!on) onChoisir(v); }}
            style={[S.switchCase, on && S.switchCaseOn]}
          >
            <Text style={[S.switchTexte, on && S.switchTexteOn]}>{t(v === 'ventes' ? 'ventes.titre' : 'gains.title')}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * VENTES-RELUES-1 — when these sales were read, and her own way to read them
 * again. The home's words (R10): a refresh that did not answer keeps what she
 * sees and says so, with the time of it. The line keeps its place while a read
 * is on its way, so no row moves under her finger.
 */
export function LectureVentes({
  lu,
  etat,
  onActualiser,
}: {
  readonly lu: { readonly heure: string; readonly jour: string | null };
  readonly etat: 'repos' | 'en_cours' | 'echec';
  readonly onActualiser: () => void;
}) {
  const quand = (cle: 'accueil.lu_a' | 'accueil.manque_texte', cleLe: 'accueil.lu_le' | 'accueil.manque_texte_le'): string =>
    lu.jour === null ? tf(cle, { heure: lu.heure }) : tf(cleLe, { jour: lu.jour, heure: lu.heure });
  return (
    <View>
      {etat === 'echec' ? (
        <View style={S.lectureNote}>
          <Text style={S.lectureNoteTitre}>{t('accueil.manque_titre')}</Text>
          <Text style={S.lectureTexte}>{quand('accueil.manque_texte', 'accueil.manque_texte_le')}</Text>
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: etat === 'en_cours', busy: etat === 'en_cours' }}
        disabled={etat === 'en_cours'}
        onPress={onActualiser}
        style={({ pressed }) => [S.lecture, pressed && S.presse]}
      >
        {etat === 'echec' ? null : <Text style={S.lectureTexte}>{quand('accueil.lu_a', 'accueil.lu_le')}</Text>}
        <Text style={S.lectureAction}>{t(etat === 'en_cours' ? 'accueil.actualisation' : 'ventes.actualiser')}</Text>
      </Pressable>
    </View>
  );
}

const FILTRE_CLE: Record<FiltreVentes, string> = {
  toutes: 'ventes.filtre_toutes',
  en_cours: 'ventes.filtre_en_cours',
  livrees: 'ventes.filtre_livrees',
  incidents: 'ventes.filtre_incidents',
};

/** Counts only when the read is whole (`comptes` null otherwise): a count from a partial read is about sales nobody read. */
export function FiltresVentes({
  actif,
  comptes,
  onChoisir,
}: {
  readonly actif: FiltreVentes;
  readonly comptes: Readonly<Record<FiltreVentes, number>> | null;
  readonly onChoisir: (f: FiltreVentes) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={S.filtres} contentContainerStyle={S.filtresRangee}>
      {FILTRES_VENTES.map((f) => {
        const on = f === actif;
        const libelle = comptes === null ? t(FILTRE_CLE[f]) : tf('vitrine.filtre_compte', { label: t(FILTRE_CLE[f]), n: String(comptes[f]) });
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

export const LigneVente = memo(function LigneVente({
  vente,
  nom,
  photo,
  jour,
  onOuvrir,
}: {
  readonly vente: VenteR4;
  /** The product's name when her app knows it, else null (a generic word, never a guess). */
  readonly nom: string | null;
  readonly photo: string | undefined;
  readonly jour: string;
  readonly onOuvrir: (orderId: string) => void;
}) {
  const titre = nom ?? t('ventes.produit_inconnu');
  const gain =
    vente.netFcfa !== null
      ? tf('ventes.net_ligne', { amount: formatFcfa(vente.netFcfa) })
      : t(vente.incident === 'retenue' ? 'ventes.ligne_retenue' : 'ventes.ligne_sans_gain');
  return (
    <Pressable
      style={({ pressed }) => [S.ligne, pressed && S.presse]}
      onPress={() => onOuvrir(vente.orderId)}
      accessibilityRole="button"
      // Her gain first for a screen reader too (his card « Keep her gain first »), then what the row says.
      accessibilityLabel={tf('ventes.ouvrir_vente', { nom: titre, gain, etat: t(vente.etatKey) })}
    >
      {photo !== undefined ? (
        <Image source={{ uri: vignette(photo) }} style={S.photo} resizeMode="cover" />
      ) : (
        <View style={[S.photo, S.sansPhoto]}>
          <Text style={S.initiale}>{titre.slice(0, 1)}</Text>
        </View>
      )}
      <View style={S.texte}>
        <Text style={vente.netFcfa !== null ? S.gain : S.sansGain}>{gain}</Text>
        <Text style={S.nom} numberOfLines={2}>{titre}</Text>
        <Text style={S.jour}>{tf('ventes.ligne_date', { jour })}</Text>
        <View style={S.chip}>
          <StatusChip tone={vente.ton} label={t(vente.etatKey)} />
        </View>
      </View>
      <IconChevron size={dimension.iconSizePx.badge} color={sharedColour.sub} />
    </Pressable>
  );
});

/** 64 px: the pack's row photograph, built from the touch target (as on her products). */
const PHOTO = touch.minTargetPx + spacing.lg;

const S = StyleSheet.create({
  switch: {
    flexDirection: 'row',
    borderRadius: rmax(radius.buttonSecondary),
    borderWidth: interaction.hairline.thin,
    borderColor: sharedColour.hairline,
    backgroundColor: sharedColour.card,
    padding: spacing.xs,
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  switchCase: {
    flex: 1,
    minHeight: touch.minTargetPx,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: rmax(radius.buttonSecondary),
    paddingHorizontal: spacing.sm,
  },
  switchCaseOn: { backgroundColor: shopColour.soft },
  switchTexte: { color: sharedColour.sub, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  switchTexteOn: { color: shopColour.deep },
  lecture: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: spacing.sm, minHeight: touch.minTargetPx },
  lectureTexte: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: t2.scale.pill.size },
  lectureAction: { color: shopColour.primary, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  lectureNote: { backgroundColor: shopColour.soft, borderRadius: rmax(radius.buttonSecondary), padding: spacing.md },
  lectureNoteTitre: { color: shopColour.deep, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size) },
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
  gain: { color: shopColour.deep, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght), fontVariant: ['tabular-nums'] },
  sansGain: { color: sharedColour.sub, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  nom: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  jour: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.pill.size) },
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
