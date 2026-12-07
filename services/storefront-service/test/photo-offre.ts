import { createHash } from 'node:crypto';
import { ProductAssetsSchema, type ProductAssets } from '@platform/contracts';

/**
 * ═══ PHOTO-OFFRE — the photos a seeded Boutik+ offer carries ═══
 *
 * A Boutik+ product with no photo is not on sale: its supply read refuses it.
 * A crossing that seeds a real Boutik+ offer therefore seeds it the way the
 * supplier's app publishes one — the photo set in the exact shape that app
 * assembles (boutik-plus apps/supplier-app/src/supply/assets.ts):
 *   · the master stays on the phone, `private/device/<its sha256>`, never sent;
 *   · hero square, hero vertical and proof are refs of the shape the media
 *     service mints, `media/<uuid v4>`, so none can carry the supplier's id;
 *   · `hashes` holds the master's sha256 alone, as that app writes it;
 *   · `processingVersion` is that app's own stamp.
 * The values come from the seed's name, so a run is the same run every time.
 * The canon schema reads the set before it leaves here: a seed that is not a
 * well-formed photo set stops at this line, not in a Boutik+ refusal later.
 */
const hex = (texte: string): string => createHash('sha256').update(texte).digest('hex');

function uuidV4(h: string): string {
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${'89ab'[parseInt(h[16]!, 16) & 3]}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function rendu(graine: string, role: string): { ref: string; sha256: string; mimeType: string } {
  return { ref: `media/${uuidV4(hex(`${graine}:${role}:ref`))}`, sha256: hex(`${graine}:${role}:octets`), mimeType: 'image/jpeg' };
}

export function photoOffre(graine: string): ProductAssets {
  const masterSha = hex(`${graine}:master:octets`);
  return ProductAssetsSchema.parse({
    masterRef: { ref: `private/device/${masterSha}`, sha256: masterSha, mimeType: 'image/jpeg' },
    heroSquare: rendu(graine, 'heroSquare'),
    heroVertical: rendu(graine, 'heroVertical'),
    proof: rendu(graine, 'proof'),
    detail: [],
    hashes: [masterSha],
    processingVersion: 'premium-frame.v1',
  });
}
