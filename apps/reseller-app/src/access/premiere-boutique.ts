/**
 * REDESIGN-R4 phase 1 (R07 « Votre première boutique ») — the first-shop
 * checklist, as DATA.
 *
 * The list never decides anything and gates nothing: it reads what the app
 * already knows from the service (her account, her shop, the products in it)
 * and one fact only this phone can hold — that she OPENED the share sheet.
 * Opening it is an intent, never proof a buyer received a message, so that
 * step says « Partage lancé », not « Confirmé ».
 *
 * A read that has not answered is « À vérifier », never « À faire »: an
 * unknown is not an unfinished step.
 *
 * THE RECORD IS PER ACCOUNT AND STARTS AT HER ADMISSION ON THIS PHONE. An
 * account admitted before this screen existed, or on another phone, has no
 * record: the list never opens by itself for it and the home never offers
 * « Reprendre ». Since REDESIGN-R4 phase 2 her first-day home (R08) opens the
 * list for any account through « Préparer ma boutique »; with no record, the
 * one step only this phone can know (sharing) reads « À vérifier ».
 */

/** What this phone remembers, beside the compte file. Never a credential. */
export interface DepartBoutique {
  readonly accountId: string;
  /** She opened the share sheet for her shop or a product, from this phone. */
  readonly partage: boolean;
  /** She chose « Masquer » on the home card: the list is not offered again. */
  readonly masque: boolean;
}

export interface DepartStore {
  read(): Promise<DepartBoutique | null>;
  write(d: DepartBoutique): Promise<void>;
}

/** Pure serialization over any text file, like `compteStoreSur`. An
 *  unreadable file is « no record »: the list is simply not offered. */
export function departStoreSur(texte: {
  read(): Promise<string | null>;
  write(v: string): Promise<void>;
}): DepartStore {
  return {
    async read(): Promise<DepartBoutique | null> {
      const raw = await texte.read().catch(() => null);
      if (raw === null) return null;
      try {
        const p = JSON.parse(raw) as Record<string, unknown>;
        if (typeof p['accountId'] !== 'string' || p['accountId'] === '') return null;
        return { accountId: p['accountId'], partage: p['partage'] === true, masque: p['masque'] === true };
      } catch {
        return null;
      }
    },
    async write(d: DepartBoutique): Promise<void> {
      await texte.write(JSON.stringify(d)).catch(() => undefined);
    },
  };
}

export type EtatEtape = 'confirme' | 'a_faire' | 'a_verifier' | 'lance';
export type CleEtape = 'compte' | 'acces' | 'perso' | 'produit' | 'partage';

export interface Etape {
  readonly cle: CleEtape;
  readonly etat: EtatEtape;
}

/**
 * The five steps, in the pack's order. `boutique`: `undefined` = her shop has
 * not been read yet, `null` = read, none exists, else the products she holds.
 */
export function etapesBoutique(f: {
  readonly admise: boolean;
  readonly boutique: { readonly produits: number } | null | undefined;
  /** `undefined`: no record of hers on this phone, so whether she shared
   *  is unknown (« À vérifier », never « À faire »). */
  readonly partage: boolean | undefined;
}): readonly Etape[] {
  const perso: EtatEtape = f.boutique === undefined ? 'a_verifier' : f.boutique === null ? 'a_faire' : 'confirme';
  const produit: EtatEtape =
    f.boutique === undefined ? 'a_verifier' : f.boutique !== null && f.boutique.produits > 0 ? 'confirme' : 'a_faire';
  return [
    { cle: 'compte', etat: 'confirme' },
    { cle: 'acces', etat: f.admise ? 'confirme' : 'a_verifier' },
    { cle: 'perso', etat: perso },
    { cle: 'produit', etat: produit },
    { cle: 'partage', etat: f.partage === undefined ? 'a_verifier' : f.partage ? 'lance' : 'a_faire' },
  ];
}

/** The steps that count as done on the home card's « n étapes sur 5 ». */
export function etapesFaites(etapes: readonly Etape[]): number {
  return etapes.filter((e) => e.etat === 'confirme' || e.etat === 'lance').length;
}

/** The ONE primary action: the first of her three shop steps not yet done,
 *  or `null` when all three are. An unknown step is offered too — opening
 *  it is how she finds out. */
export function prochaineEtape(etapes: readonly Etape[]): 'perso' | 'produit' | 'partage' | null {
  for (const e of etapes) {
    if ((e.cle === 'perso' || e.cle === 'produit' || e.cle === 'partage') && e.etat !== 'confirme' && e.etat !== 'lance') {
      return e.cle;
    }
  }
  return null;
}
