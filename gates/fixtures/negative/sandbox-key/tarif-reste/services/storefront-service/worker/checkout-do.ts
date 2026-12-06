import { quoteDeliveryFee } from '../src/delivery-source.js';

export function deliveryFee(zoneFrom: string, zoneTo: string): number | undefined {
  const quote = quoteDeliveryFee(zoneFrom, zoneTo);
  return quote.serviceable ? quote.fee : undefined;
}
