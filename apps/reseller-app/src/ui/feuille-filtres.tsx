import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
// R4 sizes — this full-screen sheet keeps clear of the phone's bars: React
// Native's own SafeAreaView pads iOS only, and Android draws edge to edge.
import { SafeAreaView } from 'react-native-safe-area-context';
import { type as t2, radius } from '@platform/ui-tokens';
import { spacing, touch, interaction } from '@platform/ui-tokens/legacy';
import { sharedColour, shopColour } from './couleurs';
import { DISPLAY_FAMILY, TEXT_FAMILY_BOLD } from './faso-fonts';
import { GhostButton, Overline, PrimaryButton, SecondaryButton } from './kit';
import { t } from '../i18n';
import { FILTRES_AUCUNS, type FiltresOpp } from '../vitrine/recherche';

/**
 * REDESIGN-R4 R12 — « Filtrer les produits ».
 *
 * Her choices live in this sheet until she presses « Appliquer les filtres »;
 * « Annuler » and the phone's Back leave the list exactly as it was, scroll
 * included (the list behind never unmounts). « Réinitialiser » clears the
 * choices here and still waits for « Appliquer ». Every choice says its own
 * selected state to a screen reader. Plain yes/no on facts the products carry:
 * nothing is ranked (Law 5).
 */

const rmax = (v: number | { readonly min: number; readonly max: number }): number =>
  typeof v === 'number' ? v : v.max;
const w = (n: number): '400' | '700' | '800' => String(n) as '400' | '700' | '800';

export interface FiltresOuverts {
  /** The rayon chip on now (`null` = « Tous ») — the same state as the chips row. */
  readonly rayon: string | null;
  readonly filtres: FiltresOpp;
}

export function FeuilleFiltres({
  ouverte,
  rayons,
  libelle,
  onAppliquer,
  onAnnuler,
}: {
  ouverte: FiltresOuverts | null;
  /** The rayons the chips row offers, in its order. */
  rayons: readonly string[];
  libelle: (rayon: string) => string;
  onAppliquer: (choix: FiltresOuverts) => void;
  onAnnuler: () => void;
}): React.ReactElement {
  return (
    <Modal visible={ouverte !== null} transparent={false} animationType="slide" onRequestClose={onAnnuler}>
      {ouverte !== null ? (
        <Corps ouverte={ouverte} rayons={rayons} libelle={libelle} onAppliquer={onAppliquer} onAnnuler={onAnnuler} />
      ) : null}
    </Modal>
  );
}

function Choix({ label, actif, role, onPress }: { label: string; actif: boolean; role: 'button' | 'checkbox'; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={role === 'checkbox' ? { checked: actif } : { selected: actif }}
      onPress={onPress}
      style={({ pressed }) => [S.choix, actif && S.choixOn, pressed && S.pressed]}
    >
      <Text style={[S.choixTexte, actif && S.choixTexteOn]}>{label}</Text>
    </Pressable>
  );
}

function Corps({
  ouverte,
  rayons,
  libelle,
  onAppliquer,
  onAnnuler,
}: {
  ouverte: FiltresOuverts;
  rayons: readonly string[];
  libelle: (rayon: string) => string;
  onAppliquer: (choix: FiltresOuverts) => void;
  onAnnuler: () => void;
}) {
  const [rayon, setRayon] = useState<string | null>(ouverte.rayon);
  const [filtres, setFiltres] = useState<FiltresOpp>(ouverte.filtres);
  return (
    <SafeAreaView style={S.page}>
      <ScrollView contentContainerStyle={S.corps} showsVerticalScrollIndicator={false}>
        <Text style={S.titre}>{t('filtres.titre')}</Text>
        {rayons.length > 0 && (
          <View style={S.section}>
            <Overline>{t('filtres.rayons')}</Overline>
            <View style={S.rangee}>
              <Choix role="button" label={t('opportunites.filtre_tout')} actif={rayon === null} onPress={() => setRayon(null)} />
              {rayons.map((r) => (
                <Choix key={r} role="button" label={libelle(r)} actif={rayon === r} onPress={() => setRayon(r)} />
              ))}
            </View>
          </View>
        )}
        <View style={S.section}>
          <Overline>{t('filtres.dispo')}</Overline>
          <View style={S.rangee}>
            <Choix
              role="checkbox"
              label={t('filtres.dispo_choix')}
              actif={filtres.dispo}
              onPress={() => setFiltres((f) => ({ ...f, dispo: !f.dispo }))}
            />
          </View>
        </View>
        <View style={S.section}>
          <Overline>{t('filtres.deja')}</Overline>
          <View style={S.rangee}>
            <Choix
              role="checkbox"
              label={t('filtres.deja_choix')}
              actif={filtres.sansDeja}
              onPress={() => setFiltres((f) => ({ ...f, sansDeja: !f.sansDeja }))}
            />
          </View>
        </View>
      </ScrollView>
      <View style={S.actions}>
        <PrimaryButton label={t('filtres.appliquer')} onPress={() => onAppliquer({ rayon, filtres })} />
        <SecondaryButton
          label={t('filtres.reinitialiser')}
          onPress={() => {
            setRayon(null);
            setFiltres(FILTRES_AUCUNS);
          }}
        />
        <GhostButton label={t('marge.annuler')} onPress={onAnnuler} />
      </View>
    </SafeAreaView>
  );
}

const S = StyleSheet.create({
  page: { flex: 1, backgroundColor: sharedColour.paper },
  corps: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.lg, gap: spacing.lg },
  titre: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: t2.scale.cardMoney.size, fontWeight: w(t2.scale.screen.wght) },
  section: { gap: spacing.sm },
  rangee: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  choix: {
    minHeight: touch.minTargetPx,
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: interaction.hairline.strong,
    borderColor: shopColour.soft,
    backgroundColor: sharedColour.card,
    paddingHorizontal: spacing.md,
  },
  choixOn: { backgroundColor: shopColour.soft, borderColor: shopColour.primary },
  choixTexte: { color: sharedColour.sub, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.pill.size), fontWeight: w(t2.scale.pill.wght) },
  choixTexteOn: { color: shopColour.deep },
  pressed: { opacity: interaction.pressedOpacity },
  actions: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, paddingTop: spacing.sm, gap: spacing.xs },
});
