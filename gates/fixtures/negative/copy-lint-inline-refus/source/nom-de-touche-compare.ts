// MUST PASS: the DOM's own key names, where the code COMPARES a key against
// them, are not copy (the gallery's Échap and Entrée). Nothing here is shown.
import { t } from '../i18n';
export const surTouche = (ev: KeyboardEvent): string | null =>
  ev.key === 'Escape' ? t('cl.galerie.fermer') : ev.key === 'Enter' ? t('cl.c1.voir_photos') : null;
