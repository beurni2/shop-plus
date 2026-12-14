/**
 * REDESIGN-R4 phase 5b (R59, R60, R61) — her outbox, as she reads it.
 *
 * Pure. The file already shows only its titulaire's entries (`tout()`), so
 * nothing here can mix two accounts: these rules only sort what she owns into
 * the pack's order (adds, removals, then what could not leave) and pick the
 * sentence a pass she asked for came to. Her shop's kept changes are a group
 * of their own: the pack does not list them, but hiding a waiting send of
 * hers would make the page lie.
 */
import { PID_BOUTIQUE, type Bilan, type QueueEntry } from './queue';

export interface EnvoisR4 {
  readonly ajouts: readonly QueueEntry[];
  readonly retraits: readonly QueueEntry[];
  /** Her shop's kept changes (one entry at most: her last word wins). */
  readonly boutique: QueueEntry | null;
  /** What the service refused: nothing sends these again. */
  readonly echecs: readonly QueueEntry[];
  /** Everything that will still leave by itself. */
  readonly nAttente: number;
}

export function envoisR4(entries: readonly QueueEntry[]): EnvoisR4 {
  const attente = entries.filter((e) => e.status === 'pending');
  const ajouts = attente.filter((e) => e.name === 'listing.publish');
  const retraits = attente.filter((e) => e.name === 'listing.remove');
  const boutique = attente.find((e) => e.name === 'storefront.identity') ?? null;
  return {
    ajouts,
    retraits,
    boutique,
    echecs: entries.filter((e) => e.status === 'failed'),
    nAttente: attente.length,
  };
}

/** The words for what one waiting send does: the act and its product, or her shop. */
export function actionEnvoi(entry: QueueEntry, nomDe: (pid: string) => string): { readonly key: string; readonly nom: string } {
  if (entry.pid === PID_BOUTIQUE || entry.name === 'storefront.identity') return { key: 'attente.boutique_nom', nom: '' };
  return { key: entry.name === 'listing.remove' ? 'envois.action_retrait' : 'envois.action_ajout', nom: nomDe(entry.pid) };
}

/** The hub row's one line: what waits, then what could not leave. */
export function resumeEnvois(e: EnvoisR4): readonly { readonly key: string; readonly n?: number }[] {
  const parts: { key: string; n?: number }[] = [];
  if (e.nAttente === 1) parts.push({ key: 'profil.envois_un' });
  else if (e.nAttente > 1) parts.push({ key: 'profil.envois_n', n: e.nAttente });
  if (e.echecs.length === 1) parts.push({ key: 'profil.envois_echec_un' });
  else if (e.echecs.length > 1) parts.push({ key: 'profil.envois_echec_n', n: e.echecs.length });
  if (parts.length === 0) parts.push({ key: 'profil.envois_rien' });
  return parts;
}

/**
 * What a pass she asked for came to, when the app's own toasts do not say it.
 * A delivered send already earns « Envoyé… » and a refused one shows up under
 * « Échecs à vérifier »; a dead session takes the session road; a landed send
 * the phone could not note has its own toast. Left: the network, the service,
 * and an answer the phone could not note that was not a landing.
 */
export function resultatVerification(b: Bilan | null): string | null {
  if (b === null) return null;
  if (b.arret === 'reseau') return 'envois.resultat_reseau';
  if (b.arret === 'service') return 'envois.resultat_service';
  if (b.arret === 'stockage' && b.nonNote !== 'delivered') return 'envois.resultat_telephone';
  return null;
}
