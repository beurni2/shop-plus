/**
 * REDESIGN-R4 phase 5b (R59, R60, R61) — her outbox page and the two
 * questions asked before something of hers is let go.
 *
 * R59 « État de synchronisation »: what waits on this phone under her
 * account, in the pack's order (adds, removals, her shop's changes, then what
 * could not leave), each with what is true of it now. « Vérifier les envois »
 * runs the same pass the timer runs: every send the wire carries is
 * idempotent and the shop is read back after, so asking again can never make
 * a thing happen twice. What the service refused is never sent again; she
 * reads why and takes it off the list.
 *
 * R60 « Abandonner cet envoi ? » names the send and says it will not leave.
 * A send that already arrived (her phone could not note it) is said as done:
 * dropping it only takes it off the list. While a pass is sending, the
 * question cannot be answered: an abandon then could cancel a send that is
 * already on its way.
 *
 * R61 « Me déconnecter ? » says her session closes on this phone and, when
 * sends wait, that they stay kept for her here and leave when she signs back
 * in here (the file keeps each entry under its account).
 *
 * Both questions open full screen like the app's other sheets: the palette
 * has no veil colour of its own.
 */
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
// R4 sizes — this full-screen sheet keeps clear of the phone's bars: React
// Native's own SafeAreaView pads iOS only, and Android draws edge to edge.
import { SafeAreaView } from 'react-native-safe-area-context';
import { type as t2, radius } from '@platform/ui-tokens';
import { spacing, touch } from '@platform/ui-tokens/legacy';
import { sharedColour, shopColour } from './couleurs';
import { DISPLAY_FAMILY, TEXT_FAMILY, TEXT_FAMILY_BOLD } from './faso-fonts';
import { Card, GhostButton, Overline, PrimaryButton, SecondaryButton, Skeleton } from './kit';
import { t, tf } from '../i18n';
import { actionEnvoi, type EnvoisR4 } from '../offline/envois-r4';
import type { QueueEntry } from '../offline/queue';

const rmax = (v: number | { readonly min: number; readonly max: number }): number =>
  typeof v === 'number' ? v : v.max;
const w = (n: number): '400' | '700' | '800' => String(n) as '400' | '700' | '800';

/** The send in her words: « Ajout de Bazin riche », or her shop's changes. */
export function texteAction(entry: QueueEntry, nomDe: (pid: string) => string): string {
  const a = actionEnvoi(entry, nomDe);
  return a.nom === '' ? t(a.key) : tf(a.key, { nom: a.nom });
}

function LigneAttente({
  entry,
  nomDe,
  dejaParti,
  rejeu,
  onAbandonner,
}: {
  readonly entry: QueueEntry;
  readonly nomDe: (pid: string) => string;
  readonly dejaParti: boolean;
  readonly rejeu: boolean;
  readonly onAbandonner: (pid: string) => void;
}) {
  const action = texteAction(entry, nomDe);
  return (
    <View style={S.ligne}>
      <View style={S.ligneTexte}>
        <Text style={S.action}>{action}</Text>
        <Text style={S.etat}>{t(dejaParti ? 'envois.etat_deja_parti' : entry.attempts > 0 ? 'envois.etat_service' : 'envois.etat_attente')}</Text>
      </View>
      <GhostButton
        label={t('envois.abandonner')}
        onPress={() => onAbandonner(entry.pid)}
        disabled={rejeu}
        accessibilityLabel={tf('envois.abandonner_a11y', { action })}
      />
    </View>
  );
}

export function EcranEnvois({
  envois,
  ouverte,
  perdue,
  rejeu,
  dejaParti,
  nomDe,
  raisonKey,
  resultatKey,
  onVerifier,
  onAbandonner,
  onRetirer,
}: {
  readonly envois: EnvoisR4;
  /** The file has been read from the phone. */
  readonly ouverte: boolean;
  /** Her list could not be read back at open. */
  readonly perdue: boolean;
  /** A pass is sending now. */
  readonly rejeu: boolean;
  readonly dejaParti: (pid: string) => boolean;
  readonly nomDe: (pid: string) => string;
  /** The sentence a refusal earns: the same one the banner and her tap use. */
  readonly raisonKey: (entry: QueueEntry) => string;
  /** What her last « Vérifier les envois » came to, when no toast says it. */
  readonly resultatKey: string | null;
  readonly onVerifier: () => void;
  readonly onAbandonner: (pid: string) => void;
  readonly onRetirer: (pid: string) => void;
}) {
  const vide = envois.nAttente === 0 && envois.echecs.length === 0;
  const section = (titreKey: string, entries: readonly QueueEntry[]) =>
    entries.length === 0 ? null : (
      <View style={S.section}>
        <Overline>{t(titreKey)}</Overline>
        {entries.map((e) => (
          <LigneAttente key={e.pid} entry={e} nomDe={nomDe} dejaParti={dejaParti(e.pid)} rejeu={rejeu} onAbandonner={onAbandonner} />
        ))}
      </View>
    );
  return (
    <ScrollView style={S.page} contentContainerStyle={S.corps} showsVerticalScrollIndicator={false}>
      {envois.nAttente > 0 && (
        <View style={S.note}>
          <Text style={S.noteTexte}>{t('envois.note')}</Text>
        </View>
      )}
      {perdue && (
        <Card style={S.carte}>
          <Text style={S.texte}>{t('attente.liste_perdue')}</Text>
        </Card>
      )}
      {!ouverte && !perdue && (
        <Card style={S.carte}>
          <Skeleton style={S.squelette} />
          <Skeleton style={S.squelette} />
        </Card>
      )}
      {ouverte && (
        <Card style={S.carte}>
          <Text style={S.carteTitre}>{t('envois.carte_titre')}</Text>
          {vide && <Text style={S.texte}>{t('envois.vide')}</Text>}
          {section('envois.section_ajouts', envois.ajouts)}
          {section('envois.section_retraits', envois.retraits)}
          {section('envois.section_boutique', envois.boutique === null ? [] : [envois.boutique])}
          {envois.echecs.length > 0 && (
            <View style={S.section}>
              <Overline>{t('envois.section_echecs')}</Overline>
              {envois.echecs.map((e) => (
                <View key={e.pid} style={S.echec}>
                  <Text style={S.action}>{texteAction(e, nomDe)}</Text>
                  <Text style={S.texte}>{t(raisonKey(e))}</Text>
                  <GhostButton
                    label={t('attente.retirer_liste')}
                    onPress={() => onRetirer(e.pid)}
                    accessibilityLabel={tf('envois.retirer_a11y', { action: texteAction(e, nomDe) })}
                  />
                </View>
              ))}
            </View>
          )}
        </Card>
      )}
      {resultatKey !== null && <Text style={S.resultat}>{t(resultatKey)}</Text>}
      {ouverte && envois.nAttente > 0 && (
        <PrimaryButton label={rejeu ? t('attente.envoi_en_cours') : t('envois.verifier')} onPress={onVerifier} disabled={rejeu} />
      )}
    </ScrollView>
  );
}

export function ConfirmAbandon({
  action,
  dejaParti,
  rejeu,
  onConfirmer,
  onGarder,
}: {
  /** null = closed: presence drives visibility (the sheets' idiom). */
  readonly action: string | null;
  readonly dejaParti: boolean;
  readonly rejeu: boolean;
  readonly onConfirmer: () => void;
  readonly onGarder: () => void;
}) {
  return (
    <Modal visible={action !== null} transparent={false} animationType="slide" onRequestClose={onGarder}>
      <SafeAreaView style={S.voile}>
        <Card style={S.dialogue}>
          <Text style={S.titre}>{t('envois.abandon_titre')}</Text>
          {action !== null ? <Text style={S.action}>{action}</Text> : null}
          <Text style={S.texte}>{t(dejaParti ? 'envois.abandon_deja_parti' : 'envois.abandon_texte')}</Text>
          {rejeu ? <Text style={S.texte}>{t('envois.abandon_pendant_envoi')}</Text> : null}
          <View style={S.actions}>
            <PrimaryButton label={t('envois.abandon_confirmer')} onPress={onConfirmer} disabled={rejeu} />
            <GhostButton label={t('envois.abandon_garder')} onPress={onGarder} />
          </View>
        </Card>
      </SafeAreaView>
    </Modal>
  );
}

export function ConfirmDeconnexion({
  ouverte,
  nAttente,
  onConfirmer,
  onRester,
}: {
  readonly ouverte: boolean;
  /** Her sends still waiting on this phone. */
  readonly nAttente: number;
  readonly onConfirmer: () => void;
  readonly onRester: () => void;
}) {
  return (
    <Modal visible={ouverte} transparent={false} animationType="slide" onRequestClose={onRester}>
      <SafeAreaView style={S.voile}>
        <Card style={S.dialogue}>
          <Text style={S.titre}>{t('deconnexion.titre')}</Text>
          <Text style={S.texte}>{t('deconnexion.session')}</Text>
          {nAttente > 0 ? (
            <Text style={S.texte}>{nAttente === 1 ? t('deconnexion.attente_un') : tf('deconnexion.attente_n', { n: String(nAttente) })}</Text>
          ) : null}
          <View style={S.actions}>
            <PrimaryButton label={t('profil.deconnexion')} onPress={onConfirmer} />
            <SecondaryButton label={t('deconnexion.rester')} onPress={onRester} />
          </View>
        </Card>
      </SafeAreaView>
    </Modal>
  );
}

const S = StyleSheet.create({
  page: { flex: 1 },
  corps: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxl, gap: spacing.md },
  note: { backgroundColor: sharedColour.warnBg, borderRadius: rmax(radius.buttonSecondary), paddingVertical: spacing.md, paddingHorizontal: spacing.md },
  noteTexte: { color: sharedColour.warnFg, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size) },
  carte: { gap: spacing.sm },
  carteTitre: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.row.size), fontWeight: w(t2.scale.row.wght) },
  section: { gap: spacing.xs, paddingTop: spacing.sm },
  ligne: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: touch.minTargetPx,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: sharedColour.hairline,
    paddingVertical: spacing.xs,
  },
  ligneTexte: { flex: 1, gap: spacing.xs },
  echec: { gap: spacing.xs, paddingVertical: spacing.xs },
  action: { color: sharedColour.ink, fontFamily: TEXT_FAMILY_BOLD, fontSize: rmax(t2.scale.body.size), fontWeight: w(t2.scale.row.wght) },
  etat: { color: shopColour.deep, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  texte: { color: sharedColour.body, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  resultat: { color: sharedColour.warnFg, fontFamily: TEXT_FAMILY, fontSize: rmax(t2.scale.body.size) },
  squelette: { height: touch.minTargetPx, borderRadius: rmax(radius.buttonSecondary) },
  voile: { flex: 1, justifyContent: 'flex-end', backgroundColor: sharedColour.paper, padding: spacing.lg },
  dialogue: { gap: spacing.sm },
  titre: { color: sharedColour.ink, fontFamily: DISPLAY_FAMILY, fontSize: rmax(t2.scale.view.size), fontWeight: w(t2.scale.view.wght) },
  actions: { gap: spacing.xs, paddingTop: spacing.sm },
});
