import { StyleSheet, Text, View } from 'react-native';
import { type as t2, radius } from '@platform/ui-tokens';
import { spacing } from '@platform/ui-tokens/legacy';
import { sharedColour } from '../ui/couleurs';
import { TEXT_FAMILY, TEXT_FAMILY_BOLD } from '../ui/faso-fonts';
import { t } from '../i18n';

/**
 * REDESIGN-R4 R48 — « Partagez à votre façon ». The phone's share sheet could
 * not open (`Share.share` threw), so the page that tried says so above its
 * action and hands her the SAME link as text she can select and copy herself.
 *
 * No clipboard here, on purpose (PARTAGER-PRO: one share path, the OS sheet;
 * no clipboard dependency is installed): React Native's own `selectable` lets
 * her press and hold the link to copy it. So nothing here may claim « Lien
 * copié », and nothing anywhere says « Envoyé » — a sheet proves no delivery.
 */

const rmax = (v: number | { readonly min: number; readonly max: number }): number =>
  typeof v === 'number' ? v : v.max;

export function RepliPartage({ lien, titre }: { readonly lien: string; readonly titre?: string }): React.ReactElement {
  return (
    <View style={S.bloc}>
      <Text style={S.titre}>{titre ?? t('partager.direct_indisponible')}</Text>
      <Text style={S.lien} selectable>{lien}</Text>
      <Text style={S.aide}>{t('partager.copier_appui')}</Text>
    </View>
  );
}

const S = StyleSheet.create({
  bloc: {
    backgroundColor: sharedColour.warnBg,
    borderRadius: radius.tile,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  titre: { color: sharedColour.warnFg, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size) },
  lien: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.row.size) },
  aide: { color: sharedColour.ink, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
});
