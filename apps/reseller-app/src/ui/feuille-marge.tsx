import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  findNodeHandle,
  type ScrollViewInstance,
  type TextInputInstance,
} from 'react-native';
// R4 sizes — this full-screen sheet keeps clear of the phone's bars: React
// Native's own SafeAreaView pads iOS only, and Android draws edge to edge.
import { SafeAreaView } from 'react-native-safe-area-context';
import { type as t2, radius } from '@platform/ui-tokens';
import { spacing, touch, interaction } from '@platform/ui-tokens/legacy';
import { sharedColour, shopColour } from './couleurs';
import { DISPLAY_FAMILY, TEXT_FAMILY, TEXT_FAMILY_BOLD } from './faso-fonts';
import { Card, GhostButton, PrimaryButton } from './kit';
import { t, tf } from '../i18n';
import { formatFcfa } from '../earnings';
import { marginBreakdown, snapMarkup } from '../vitrine/margin';

/**
 * REDESIGN-R4 R16 — the pack's « Votre marge » sheet, said « Ce que vous
 * ajoutez » on screen (founder 2026-08-15: « Vous ajoutez », never « marge »,
 * where she reads it): the amount she adds, typed, then applied.
 *
 * The figure she types is the whole control (MARGE-EXACTE, founder 2026-08-15:
 * typable, never rounded). Nothing reaches the product page until she presses
 * « Appliquer ce montant »; « Annuler » and the phone's Back leave the amount
 * as it was. An empty field is zero, never a lapse (MARGE-EFFACÉE).
 *
 * The preview is the shared money helper on the figure she typed — her gain
 * first (her card « Keep her gain first »), then the base and the cliente
 * price. Above the limit the preview steps aside for the plain reason and the
 * button sleeps: a price she cannot apply is never shown as if she could.
 * What she applies still goes through the shared clamp, so no second copy of
 * the bound lives here.
 *
 * THE KEYPAD (CLAVIER-MARGE, founder 2026-08-15: « the keypad is hiding the
 * section »). The sheet is its own window, so it yields to the keypad itself,
 * the app's way: Android by this view's height, iOS by the scroll's insets.
 * The buttons sit at the END of the scroll, never in a bar the keypad covers,
 * and taps go through while the keypad is up. On focus the field asks its
 * scroll to lift it with room below for her gain — the figure she types for.
 */

/** Room below the field when it is lifted: the limit line and the preview's first row, her gain. */
const SOUS_LE_CHAMP = 120;

const rmax = (v: number | { readonly min: number; readonly max: number }): number =>
  typeof v === 'number' ? v : v.max;
const w = (n: number): '400' | '700' | '800' => String(n) as '400' | '700' | '800';

export interface MargeOuverte {
  readonly nom: string;
  readonly base: number;
  readonly commission: number;
  /** The marge the product page shows now — the field opens on it. */
  readonly marge: number;
}

export function FeuilleMarge({
  ouverte,
  onAppliquer,
  onAnnuler,
  envoi = false,
  erreur = null,
}: {
  /** null = closed: presence drives visibility (the gallery's idiom). */
  ouverte: MargeOuverte | null;
  onAppliquer: (marge: number) => void;
  onAnnuler: () => void;
  /** REDESIGN-R4 phase 3 — on her own product the new amount is SIGNED by the
   *  service: the sheet stays open, its button asleep, until it answers, and a
   *  refusal is said here with what she typed still in the field. */
  envoi?: boolean;
  erreur?: string | null;
}): React.ReactElement {
  return (
    <Modal visible={ouverte !== null} transparent={false} animationType="slide" onRequestClose={envoi ? () => undefined : onAnnuler}>
      {/* The body mounts per opening, so the field always starts on the
          page's marge — never on what she typed and cancelled last time. */}
      {ouverte !== null ? <Corps ouverte={ouverte} onAppliquer={onAppliquer} onAnnuler={onAnnuler} envoi={envoi} erreur={erreur} /> : null}
    </Modal>
  );
}

function Corps({
  ouverte,
  onAppliquer,
  onAnnuler,
  envoi,
  erreur,
}: {
  ouverte: MargeOuverte;
  onAppliquer: (marge: number) => void;
  onAnnuler: () => void;
  envoi: boolean;
  erreur: string | null;
}) {
  const [texte, setTexte] = useState(String(ouverte.marge));
  const scroll = useRef<ScrollViewInstance>(null);
  const champ = useRef<TextInputInstance>(null);
  const chiffres = texte.replace(/[^0-9]/g, '');
  const saisie = chiffres === '' ? 0 : Number.parseInt(chiffres, 10);
  const vue = marginBreakdown(ouverte.base, ouverte.commission, saisie);
  const trop = saisie > vue.cap;
  return (
    <SafeAreaView style={S.page}>
    <KeyboardAvoidingView style={S.page} behavior={Platform.OS === 'ios' ? undefined : 'height'}>
      <ScrollView
        ref={scroll}
        contentContainerStyle={S.corps}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        <Text style={S.kicker} numberOfLines={2}>{ouverte.nom}</Text>
        <Text style={S.titre}>{t('marge.titre')}</Text>
        <View style={S.encart}>
          <Text style={S.encartTexte}>{t('marge.commission_incluse')}</Text>
        </View>
        <Text style={S.libelle}>{t('marge.champ')}</Text>
        <TextInput
          ref={champ}
          style={[S.champ, trop && S.champTrop]}
          value={texte}
          onChangeText={setTexte}
          onFocus={() => {
            const handle = findNodeHandle(champ.current) ?? null;
            if (handle !== null) scroll.current?.scrollResponderScrollNativeHandleToKeyboard?.(handle, SOUS_LE_CHAMP, true);
          }}
          keyboardType="number-pad"
          accessibilityLabel={t('marge.champ')}
        />
        <Text style={S.aide}>{tf('fiche.plafond', { amount: formatFcfa(vue.cap) })}</Text>
        {trop ? (
          <Text style={S.erreur}>{t('marge.trop')}</Text>
        ) : (
          <Card style={S.apercu}>
            <Text style={S.apercuTitre}>{t('marge.apercu')}</Text>
            <View style={S.ligne}>
              <Text style={S.ligneLibelle}>{t('opportunity.net_label')}</Text>
              <Text style={S.ligneGain}>{formatFcfa(vue.net)}</Text>
            </View>
            <View style={S.ligne}>
              <Text style={S.ligneLibelle}>{t('fiche.prix_base')}</Text>
              <Text style={S.ligneMontant}>{formatFcfa(ouverte.base)}</Text>
            </View>
            <View style={S.ligne}>
              <Text style={S.ligneLibelle}>{t('fiche.prix_cliente_hl')}</Text>
              <Text style={S.ligneMontant}>{formatFcfa(vue.client)}</Text>
            </View>
          </Card>
        )}
        {erreur !== null ? <Text style={S.erreur}>{erreur}</Text> : null}
        <View style={S.actions}>
          <PrimaryButton
            label={envoi ? t('k.publier.envoi') : t('marge.appliquer')}
            disabled={trop || envoi}
            onPress={() => onAppliquer(snapMarkup(saisie, vue.cap, 1))}
          />
          {!envoi ? <GhostButton label={t('marge.annuler')} onPress={onAnnuler} /> : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const S = StyleSheet.create({
  page: { flex: 1, backgroundColor: sharedColour.paper },
  corps: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.xl, gap: spacing.sm },
  kicker: { color: sharedColour.sub, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.pill.size), fontWeight: w(t2.scale.pill.wght) },
  titre: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: t2.scale.cardMoney.size, fontWeight: w(t2.scale.screen.wght) },
  encart: { backgroundColor: sharedColour.warnBg, borderRadius: rmax(radius.buttonSecondary), padding: spacing.md, marginVertical: spacing.sm },
  encartTexte: { color: sharedColour.warnFg, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  libelle: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  champ: {
    minHeight: touch.minTargetPx,
    borderWidth: interaction.hairline.medium,
    borderColor: sharedColour.hairlineInput,
    borderRadius: rmax(radius.buttonSecondary),
    paddingHorizontal: spacing.md,
    color: sharedColour.ink,
    fontFamily: TEXT_FAMILY_BOLD,
    fontSize: t2.scale.row.size,
    backgroundColor: sharedColour.card,
  },
  champTrop: { borderColor: sharedColour.dangerBorder },
  aide: { color: sharedColour.sub, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  erreur: { color: sharedColour.dangerFg, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  apercu: { gap: spacing.sm, marginTop: spacing.md },
  apercuTitre: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.view.size), fontWeight: w(t2.scale.view.wght) },
  ligne: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: touch.minTargetPx },
  ligneLibelle: { flex: 1, color: sharedColour.body, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  ligneMontant: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght), fontVariant: ['tabular-nums'] },
  ligneGain: { color: shopColour.deep, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.row.size), fontWeight: w(t2.scale.row.wght), fontVariant: ['tabular-nums'] },
  actions: { paddingTop: spacing.lg, gap: spacing.xs },
});
