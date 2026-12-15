/**
 * REDESIGN-R4 phase 3 (R24, R25) — two small pieces of her product page.
 *
 * R25 — a product she cannot sell today says WHY (sold out, or not offered
 * right now), shows the last gain and price it knew as figures that can change
 * (her gain first, his card « Keep her gain first »), and offers the two things
 * she can do: ask again, or take it off her shop. No new sale may start from
 * it, so the page shows no share button with it. A product the supply has not
 * answered about says that instead (still reading, or the read failed): no
 * stock claim on a guess. While her press is being answered the button says
 * so; a press the network refused says her figures are the older ones.
 *
 * R24 — « Retirer ce produit ? » names the product and what changes: it is no
 * longer offered to her clientes, and orders already placed carry on. One
 * question, asked once; « Garder le produit » leaves everything as it was.
 * While the removal is being sent, the confirm button sleeps. It opens full
 * screen like the other sheets: the palette has no veil colour of its own.
 */
import { Modal, StyleSheet, Text, View } from 'react-native';
// R4 sizes — this full-screen sheet keeps clear of the phone's bars: React
// Native's own SafeAreaView pads iOS only, and Android draws edge to edge.
import { SafeAreaView } from 'react-native-safe-area-context';
import { type as t2, radius } from '@platform/ui-tokens';
import { spacing } from '@platform/ui-tokens/legacy';
import { sharedColour } from './couleurs';
import { DISPLAY_FAMILY, TEXT_FAMILY, TEXT_FAMILY_BOLD } from './faso-fonts';
import { Card, GhostButton, PrimaryButton, SecondaryButton } from './kit';
import { t, tf } from '../i18n';
import { formatFcfa } from '../earnings';

const rmax = (v: number | { readonly min: number; readonly max: number }): number =>
  typeof v === 'number' ? v : v.max;
const w = (n: number): '400' | '700' | '800' => String(n) as '400' | '700' | '800';

const RAISON_CLE = { epuise: 'indispo.epuise', retire: 'indispo.retire', inconnu: 'indispo.inconnu', lecture: 'indispo.lecture' } as const;

export function CarteIndisponible({
  raison,
  dernierGain,
  dernierPrix,
  enLecture,
  perime,
  dansBoutique,
  onActualiser,
  onRetirer,
  retraitPossible,
}: {
  /** « inconnu »: the supply did not answer; « lecture »: it has not answered yet. */
  readonly raison: 'epuise' | 'retire' | 'inconnu' | 'lecture';
  /** Her last signed gain and the last signed price, or null (no figure is invented). */
  readonly dernierGain: number | null;
  readonly dernierPrix: number | null;
  /** Her « Actualiser » is being answered. */
  readonly enLecture: boolean;
  /** Her last « Actualiser » did not reach the supply: what shows is the older read. */
  readonly perime: boolean;
  /** It is in her shop (not an add still on her phone): orders may exist. */
  readonly dansBoutique: boolean;
  readonly onActualiser: () => void;
  readonly onRetirer: () => void;
  /** False while a removal is already on its way, or waits on the phone. */
  readonly retraitPossible: boolean;
}) {
  return (
    <Card style={S.carte}>
      <Text style={S.raison}>{t(RAISON_CLE[raison])}</Text>
      {perime ? <Text style={S.texte}>{t('mon_produit.perime')}</Text> : null}
      {dernierGain !== null ? (
        <Text style={S.texte}>{tf('indispo.dernier_gain', { amount: formatFcfa(dernierGain) })}</Text>
      ) : null}
      {dernierPrix !== null ? (
        <Text style={S.texte}>{tf('indispo.dernier_prix', { amount: formatFcfa(dernierPrix) })}</Text>
      ) : null}
      {dansBoutique ? <Text style={S.texte}>{t('vitrine.commandes_continuent')}</Text> : null}
      <View style={S.actions}>
        <PrimaryButton
          label={enLecture ? t('indispo.lecture_encours') : t('indispo.actualiser')}
          onPress={onActualiser}
          disabled={enLecture}
        />
        {retraitPossible ? <SecondaryButton label={t('vitrine.retirer')} onPress={onRetirer} /> : null}
      </View>
    </Card>
  );
}

export function ConfirmRetrait({
  nom,
  envoi,
  onConfirmer,
  onGarder,
}: {
  /** null = closed: presence drives visibility (the sheets' idiom). */
  readonly nom: string | null;
  readonly envoi: boolean;
  readonly onConfirmer: () => void;
  readonly onGarder: () => void;
}) {
  return (
    // Back does not close it while the removal is being sent (the amount
    // sheet's rule): the answer comes to the page she is on.
    <Modal visible={nom !== null} transparent={false} animationType="slide" onRequestClose={envoi ? () => undefined : onGarder}>
      <SafeAreaView style={S.voile}>
        <Card style={S.dialogue}>
          <Text style={S.titre}>{t('retrait.titre')}</Text>
          {nom !== null ? <Text style={S.nom} numberOfLines={2}>{nom}</Text> : null}
          <Text style={S.texte}>{t('retrait.plus_propose')}</Text>
          <Text style={S.texte}>{t('vitrine.commandes_continuent')}</Text>
          <View style={S.actions}>
            <PrimaryButton label={envoi ? t('vitrine.retirer_encours') : t('retrait.confirmer')} onPress={onConfirmer} disabled={envoi} />
            {!envoi ? <GhostButton label={t('retrait.garder')} onPress={onGarder} /> : null}
          </View>
        </Card>
      </SafeAreaView>
    </Modal>
  );
}

const S = StyleSheet.create({
  carte: { gap: spacing.sm, backgroundColor: sharedColour.dangerBg, borderRadius: rmax(radius.buttonSecondary) },
  raison: { color: sharedColour.dangerFg, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  texte: { color: sharedColour.body, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  actions: { gap: spacing.xs, paddingTop: spacing.sm },
  voile: { flex: 1, justifyContent: 'flex-end', backgroundColor: sharedColour.paper, padding: spacing.lg },
  dialogue: { gap: spacing.sm },
  titre: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.view.size), fontWeight: w(t2.scale.view.wght) },
  nom: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
});
