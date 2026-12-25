/**
 * QUARTIER-SEUL-1 — THE CITY A SHOP'S AREA IS IN.
 *
 * Canon keeps the area a free text (`StorefrontSchema.zone`: « still no zone
 * enum (founder decision) »), and the delivery price and the buyer's page both
 * read the city after its last comma. But the field she fills is called
 * « QUARTIER »: « Dassasgo » is a complete answer, and alone it read as a town
 * nobody delivers to, so no buyer could order from her shop.
 *
 * So an area that names no city is in Ouagadougou, the one city deliveries
 * exist in and the one whose quartiers the buyer's page offers. What she wrote
 * is never changed on her record: the shop a buyer is shown and the price of
 * her delivery both read it through this rule, and nothing else moves.
 *
 * NEVER WIDER THAN THAT. Another town, named anywhere in what she wrote, or
 * any place she puts after a comma, stays what she wrote: no price there, and
 * her form says so. Writing « Ouagadougou » at the end always opens it, with
 * or without a comma: that is what her form asks her to do.
 *
 * It lives beside the shop's name rules for the same reason they are here: the
 * service and the reseller app read ONE rule. It imports nothing, and its
 * regexes use no `u` flag (the phone engine).
 */
const CITY = 'Ouagadougou';

/**
 * The capitals of the country's other provinces (47 since July 2025), its big
 * market town Pouytenga, and the big cities next door. They open nothing: they
 * only keep a shop that names its town from being shown and priced as if it
 * were here. Each is ONE word, without accent or capital: « Fada N’Gourma » is
 * known by « fada », « Bobo-Dioulasso » by either half.
 */
const OTHER_TOWNS: ReadonlySet<string> = new Set([
  'arbinda', 'banfora', 'batie', 'bobo', 'bobodioulasso', 'bogande', 'boromo', 'boulsa', 'bousse', 'dano',
  'dedougou', 'diapaga', 'diebougou', 'dioulasso', 'djibo', 'dori', 'fada', 'fadangourma', 'gaoua', 'gayeri',
  'gorom', 'gourcy', 'hounde', 'kantchari', 'kaya', 'kombissiri', 'kongoussi', 'koudougou', 'koupela', 'leo',
  'manga', 'nouna', 'orodara', 'ouahigouya', 'ouargaye', 'pama', 'po', 'pouytenga', 'reo', 'sapouy',
  'sebba', 'sindou', 'solenzo', 'tenkodogo', 'titao', 'toma', 'tougan', 'yako', 'ziniare', 'zorgho',
  'abidjan', 'accra', 'bamako', 'bouake', 'cotonou', 'kumasi', 'lome', 'niamey', 'sikasso', 'yamoussoukro',
]);

/** Its words, without accents or capitals. */
const words = (s: string): string[] => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w !== '');
const letters = (s: string): string => words(s).join('');

/** « Route de Kaya » is a road of this city; « Marché de Kaya » is in Kaya. */
const namesAnotherTown = (zone: string): boolean =>
  words(zone).some((w, i, all) => OTHER_TOWNS.has(w) && !(all[i - 1] === 'de' && all[i - 2] === 'route'));

/** « Dassasgo Ouagadougou », « Dassasgo - Ouaga »: the area, then the city with no comma between them. */
const CITY_WITHOUT_COMMA = /^(.*[^\s(/.;:•–—-])[\s(/.;:•–—-]+ouaga(?:dougou)?[^a-z0-9]*$/i;

/** Where the city starts: after the last « , » or « · », or 0 for an area in one piece. */
const cityStart = (zone: string): number => Math.max(zone.lastIndexOf(','), zone.lastIndexOf('·')) + 1;
const endsInTheCity = (zone: string): boolean => letters(zone.slice(cityStart(zone))) === letters(CITY);

/** Her area as a buyer reads it: with its city. The same text back when it already ends with one. */
export function zoneWithCity(zone: string): string {
  if (zone.trim() === '') return zone; // no area at all is not an area without a city
  const start = cityStart(zone);
  const last = zone.slice(start);
  if (last.trim().toLowerCase() === CITY.toLowerCase()) return zone;
  const place = letters(last);
  if (start === 0 && (place === 'ouaga' || place === letters(CITY))) return CITY;
  // « Dassasgo, » and « Dassasgo, Ouagadougou, Burkina Faso »: what stands last names no town.
  if (start > 0 && (last.trim() === '' || /^(?:burkina(?:faso)?|bf)$/.test(place))) {
    const read = zoneWithCity(zone.slice(0, start - 1).trimEnd());
    return endsInTheCity(read) ? read : zone;
  }
  // « Dassasgo, Ouaga », and the name her field cut short: « Zone industrielle
  // de Kossodo, Ouagadougou » is one letter longer than the field takes.
  if (start > 0 && place !== '' && letters(CITY).startsWith(place)) return `${zone.slice(0, start)} ${CITY}`;
  // « Dassasgo à Ouaga » loses its « à ». « Université de Ouagadougou » and
  // « Tout Ouaga » are names in one piece, not an area then a city.
  const area = CITY_WITHOUT_COMMA.exec(zone)?.[1]?.replace(/\s+(?:[àÀ]|a|dans)$/, '');
  if (area !== undefined && !/(?:^|\s)(?:de|et|tout)$/i.test(area)) return `${area}, ${CITY}`;
  // « Patte d’Oie, Ouaga 2000 »: that one is a quartier of the city.
  if (start > 0) return place.startsWith('ouaga') ? `${zone}, ${CITY}` : zone;
  return namesAnotherTown(zone) ? zone : `${zone}, ${CITY}`;
}

/** Her area names a place without deliveries: no buyer can order from her shop. */
export function zoneWithoutDelivery(zone: string): boolean {
  return !endsInTheCity(zoneWithCity(zone));
}
