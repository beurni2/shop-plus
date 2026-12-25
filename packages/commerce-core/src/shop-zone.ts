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
 * NEVER WIDER THAN THAT. A place she names herself after a comma, another
 * regional capital written alone, or Bobo-Dioulasso anywhere, stays what she
 * wrote: no price there, and her form says so.
 *
 * It lives beside the shop's name rules for the same reason they are here: the
 * service and the reseller app read ONE rule. It imports nothing, and its
 * regexes use no `u` flag (the phone engine).
 */
const CITY = 'Ouagadougou';

/**
 * The other regional capitals (Burkina Faso, 17 regions since July 2025) and
 * the two everyday short names. They open nothing: they only keep a shop that
 * wrote its town alone from being shown and priced as if it were here. Inside
 * a longer text they say nothing (« Route de Kaya » is a road of this city),
 * but the second city's own name does, wherever it stands.
 */
const OTHER_TOWNS: ReadonlySet<string> = new Set([
  'banfora', 'bobo', 'bogande', 'dedougou', 'diapaga', 'djibo', 'dori', 'fada', 'fadangourma',
  'gaoua', 'kaya', 'koudougou', 'manga', 'ouahigouya', 'tenkodogo', 'tougan', 'ziniare',
]);
const namesAnotherTown = (place: string): boolean => OTHER_TOWNS.has(place) || place.includes('dioulasso');

/** « Dassasgo Ouagadougou », « Dassasgo - Ouaga »: the area, then the city with no comma between them. */
const CITY_WITHOUT_COMMA = /^(.*[^\s(/–—-])[\s(/–—-]+ouaga(?:dougou)?[^a-z0-9]*$/i;

/** Letters and digits alone, no accent, no capital: « Fada N’Gourma » is `fadangourma`. */
const letters = (s: string): string => s.normalize('NFD').replace(/[^a-z0-9]/gi, '').toLowerCase();

/** Where the city starts: after the last « , » or « · », or 0 for an area in one piece. */
const cityStart = (zone: string): number => Math.max(zone.lastIndexOf(','), zone.lastIndexOf('·')) + 1;

/** Her area as a buyer reads it: with its city. The same text back when it already ends with one. */
export function zoneWithCity(zone: string): string {
  if (zone.trim() === '') return zone; // no area at all is not an area without a city
  const start = cityStart(zone);
  const last = zone.slice(start);
  if (last.trim().toLowerCase() === CITY.toLowerCase()) return zone;
  const place = letters(last);
  if (start > 0) {
    // « Dassasgo, »: a comma with nothing after it names nothing.
    if (last.trim() === '') return zoneWithCity(zone.slice(0, start - 1).trimEnd());
    // « Dassasgo, Ouaga », and the name her field cut short: « Zone industrielle
    // de Kossodo, Ouagadougou » is one letter longer than the field takes.
    if (place !== '' && letters(CITY).startsWith(place)) return `${zone.slice(0, start)} ${CITY}`;
    // « Patte d’Oie, Ouaga 2000 »: that one is a quartier of the city.
    return place.startsWith('ouaga') ? `${zone}, ${CITY}` : zone;
  }
  if (place === 'ouaga' || place === letters(CITY)) return CITY;
  // « Université de Ouagadougou » is a quartier's own name, not an area then a city.
  const area = CITY_WITHOUT_COMMA.exec(zone)?.[1];
  if (area !== undefined && !/(?:^|\s)de$/i.test(area)) return `${area}, ${CITY}`;
  return namesAnotherTown(place) ? zone : `${zone}, ${CITY}`;
}

/** Her area names a place without deliveries: no buyer can order from her shop. */
export function zoneWithoutDelivery(zone: string): boolean {
  const read = zoneWithCity(zone);
  return letters(read.slice(cityStart(read))) !== letters(CITY);
}
