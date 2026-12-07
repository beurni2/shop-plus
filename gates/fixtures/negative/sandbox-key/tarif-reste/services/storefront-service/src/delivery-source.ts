// After the switch, everything of the sandbox tool is gone except its delivery
// price table: the Worker still writes the delivery price itself.
export interface DeliveryFeeQuote {
  readonly zoneFrom: string;
  readonly zoneTo: string;
  readonly fee: number;
  readonly serviceable: boolean;
  readonly version: string;
}

const TARIFF = [{ zoneFrom: 'Ouagadougou', zoneTo: 'Ouagadougou', fee: 1_000 }];

export function quoteDeliveryFee(zoneFrom: string, zoneTo: string): DeliveryFeeQuote {
  const row = TARIFF.find((r) => r.zoneFrom === zoneFrom && r.zoneTo === zoneTo);
  return { zoneFrom, zoneTo, fee: row === undefined ? 0 : row.fee, serviceable: row !== undefined, version: 'tarif-v1' };
}
