// NEGATIVE FIXTURE (the plant): the same key name, but SHOWN — held as a
// label and rendered. The key-name exemption covers a comparison only; T4
// must still see this.
import { t } from '../i18n';
const LIBELLE = 'Escape';
export const rendu = (): string => `<button data-action="galerie-fermer">${LIBELLE}</button><span>${t('cl.galerie.fermer')}</span>`;
