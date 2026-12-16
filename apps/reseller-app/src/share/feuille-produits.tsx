import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
// R4 sizes — this full-screen sheet keeps clear of the phone's bars: React
// Native's own SafeAreaView pads iOS only, and Android draws edge to edge.
import { SafeAreaView } from 'react-native-safe-area-context';
import { type as t2, radius } from '@platform/ui-tokens';
import { spacing, touch, interaction } from '@platform/ui-tokens/legacy';
import { sharedColour, shopColour } from '../ui/couleurs';
import { DISPLAY_FAMILY, TEXT_FAMILY, TEXT_FAMILY_BOLD } from '../ui/faso-fonts';
import { GhostButton, Overline, SecondaryButton } from '../ui/kit';
import { t, tf } from '../i18n';
import { formatFcfa } from '../earnings';
import { vignette } from '../vitrine/vignette';

/**
 * REDESIGN-R4 R44 — « Quel produit partager ? », a sheet over her shop's
 * sharing page (R43).
 *
 * It lists only what she can share today, decided by the app (App.tsx), never
 * here: a product her shop holds by the service's read, that the supply sells
 * right now, with nothing waiting on her phone for it — the same gate her
 * product's page uses before it offers « Partager ce produit ».
 *
 * A row's price is her CLIENT price, and only when the price the service
 * signed was read back and is not waiting to be read again; otherwise the row
 * names no figure. A tap keeps no choice here: it goes straight to the
 * product's own share page, which reads the signed price again before quoting.
 */

const rmax = (v: number | { readonly min: number; readonly max: number }): number =>
  typeof v === 'number' ? v : v.max;
const w = (n: number): '400' | '700' | '800' => String(n) as '400' | '700' | '800';

export interface ProduitAPartager {
  readonly pid: string;
  readonly nom: string;
  readonly photo: string | undefined;
  /** Her client price, or null when this phone cannot vouch for it. */
  readonly prix: number | null;
}

export function FeuilleProduits({
  ouverte,
  produits,
  enLecture,
  nonLus,
  onRelire,
  onChoisir,
  onAjouter,
  onRetour,
}: {
  readonly ouverte: boolean;
  readonly produits: readonly ProduitAPartager[];
  /** A read of her products' supply is on its way: « none » would be a guess. */
  readonly enLecture: boolean;
  /** Her products whose supply the last read could not tell (R4-SUITE). */
  readonly nonLus: number;
  /** Asks the supply again (her shop page's own « Réessayer »). */
  readonly onRelire: () => void;
  readonly onChoisir: (pid: string) => void;
  /** The existing road to add a product (her products to sell). */
  readonly onAjouter: () => void;
  readonly onRetour: () => void;
}): React.ReactElement {
  return (
    <Modal visible={ouverte} transparent={false} animationType="slide" onRequestClose={onRetour}>
      <SafeAreaView style={S.page}>
        <ScrollView contentContainerStyle={S.corps} showsVerticalScrollIndicator={false}>
          <Text style={S.titre}>{t('partager.choisir_titre')}</Text>
          {produits.length > 0 ? (
            <View style={S.liste}>
              <Overline>{t('partager.produits_en_ligne')}</Overline>
              {produits.map((p) => (
                <Pressable
                  key={p.pid}
                  style={({ pressed }) => [S.ligne, pressed && S.presse]}
                  onPress={() => onChoisir(p.pid)}
                  accessibilityRole="button"
                  accessibilityLabel={tf('partager.choisir_produit', { nom: p.nom })}
                >
                  {p.photo !== undefined ? (
                    <Image source={{ uri: vignette(p.photo) }} style={S.photo} resizeMode="cover" />
                  ) : (
                    <View style={[S.photo, S.sansPhoto]}>
                      <Text style={S.initiale}>{p.nom.slice(0, 1)}</Text>
                    </View>
                  )}
                  <View style={S.texte}>
                    <Text style={S.nom} numberOfLines={2}>{p.nom}</Text>
                    {p.prix !== null ? <Text style={S.prix}>{tf('share.prix', { amount: formatFcfa(p.prix) })}</Text> : null}
                  </View>
                </Pressable>
              ))}
            </View>
          ) : enLecture ? (
            <View style={S.liste}>
              <Text style={S.vide}>{t('indispo.lecture_encours')}</Text>
            </View>
          ) : nonLus > 0 ? (
            <View style={S.liste}>
              <Text style={S.vide}>{nonLus === 1 ? t('vitrine.non_lu_un') : tf('vitrine.non_lus', { n: String(nonLus) })}</Text>
              <SecondaryButton label={t('opportunites.relire')} onPress={onRelire} />
            </View>
          ) : (
            <View style={S.liste}>
              <Text style={S.vide}>{t('partager.aucun_produit')}</Text>
              <SecondaryButton label={t('vitrine.ajouter')} onPress={onAjouter} />
            </View>
          )}
        </ScrollView>
        <View style={S.actions}>
          <GhostButton label={t('nav.retour')} onPress={onRetour} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

/** 64 px: the same row photograph as her product list, built from the touch target. */
const PHOTO = touch.minTargetPx + spacing.lg;

const S = StyleSheet.create({
  page: { flex: 1, backgroundColor: sharedColour.paper },
  corps: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.lg, gap: spacing.lg },
  titre: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: t2.scale.cardMoney.size, fontWeight: w(t2.scale.screen.wght) },
  liste: { gap: spacing.sm },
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
  },
  presse: { opacity: interaction.pressedOpacity, transform: [{ scale: interaction.pressScale }] },
  photo: { width: PHOTO, height: PHOTO, borderRadius: rmax(radius.buttonSecondary), backgroundColor: shopColour.soft },
  sansPhoto: { alignItems: 'center', justifyContent: 'center' },
  initiale: { color: shopColour.deep, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.view.size), fontWeight: w(t2.scale.view.wght) },
  texte: { flex: 1, gap: spacing.xs },
  nom: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  prix: { color: shopColour.deep, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght), fontVariant: ['tabular-nums'] },
  vide: { color: sharedColour.ink, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  actions: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, paddingTop: spacing.sm, gap: spacing.xs },
});
