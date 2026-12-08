#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { looksLikeContactNumber } from '@platform/contracts';

/**
 * CI gate: no-supplier-contact (SP-I03: "Customer-facing pages MUST show the
 * reseller as the commercial relationship and MUST NOT expose supplier
 * identity/contact or commission."). Recursively scans a customer-surface
 * payload for banned key families: supplier identity/contact, commission,
 * seller economics, pickup locations.
 *
 * PORTES-FRANCAISES-1 (AUDIT-SHOP-2 F-11) — THE GATE READS FRENCH, AND READS
 * VALUES. Five English regexes over KEYS let `{fournisseur, telFournisseur,
 * whatsappFournisseur, adresseEntrepot, prixBase, marge, sellerPhone}` through
 * with « OK » (measured). This codebase names things in French, so the next
 * leak key will be French. Now every key is split into accent-folded words
 * (`telFournisseur` → « tel fournisseur », `prix_de_base` → « prix de base »)
 * and matched against BOTH spellings of every family — and every string VALUE
 * is swept for a phone-shaped value — the canon's shared number check, or a
 * run of eight digits, whichever finds it — the one high-signal content leak
 * (a number typed into a description). Only an ISO date/time SHAPE is excused from the value sweep,
 * never a key name: a leak under `updatedAt` would be a leak.
 *
 * THE ONE CONTACT THAT BELONGS ON THE PAGE (Tier 4 verifier, MAJOR): SP-I03's
 * FIRST clause makes the reseller the commercial relationship, and
 * CONTACT-WHATSAPP-1 (founder order 2026-08-23) puts HER WhatsApp on the
 * buyer surface on purpose — the real `GET /s/{slug}` read spreads
 * `{ whatsapp }` onto the StorefrontView. That exact bare key is therefore a
 * founder-ruled carve-out, printed on every run like the drop-code gate's:
 * the key alone, at any depth, with its value exempt from the phone sweep.
 * Any compound — `whatsappFournisseur`, `supplierWhatsapp`, `sellerWhatsapp`
 * — still fails through the supplier/seller families, and every other phone
 * key or phone-shaped value still fails. The checked-in positive fixtures
 * predate CONTACT-WHATSAPP-1 and carry no `whatsapp`; a faithful capture of
 * the `/s/` read is owed (journalled), and passes here by construction.
 */
const file = process.argv[2];
if (!file) {
  console.error('usage: no-supplier-contact.mjs <customer-surface.json>');
  process.exit(2);
}
let payload;
try {
  payload = JSON.parse(readFileSync(file, 'utf8'));
} catch (err) {
  console.error(`no-supplier-contact: cannot read surface ${file}: ${String(err)}`);
  process.exit(2);
}

/** `telFournisseur` → « tel fournisseur », `adresse_entrepôt` → « adresse entrepot ». */
function motsDeCle(key) {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-.\s]+/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

// Matched against the WORDS of a key (see motsDeCle), so « hotel » never
// trips « tel » and « resellerId » never trips « seller ». `(re)?seller net`
// keeps the reseller's own economics off the buyer's page, as the original
// substring match did.
const BANNED = [
  { name: 'supplier identity/contact', regex: /\b(supplier|fournisseur|grossiste)\b/ },
  { name: 'commission', regex: /\bcommission\b/ },
  { name: 'reseller margin', regex: /\b(marge|markup)\b/ },
  { name: 'seller economics', regex: /\b(re)?seller (net|base price|platform fee|gross( earnings)?|phone|tel|telephone|contact|whatsapp)\b/ },
  // `d ?` — « prix d'achat » arrives as prixDAchat, whose words are « prix dachat ».
  { name: 'base price decomposition', regex: /\bbase (price|fcfa)\b|\bprix (de |d ?)?(base|fournisseur|gros|achat)\b/ },
  { name: 'pickup location', regex: /\b(pickup|pick up|entrepot|depot|retrait|enlevement)\b/ },
  { name: 'phone / messaging contact', regex: /\b(tel|telephone|phone|whatsapp|portable)\b/ },
];
// FOUNDER-RULED CARVE-OUTS: the exact key (its words), the ruling printed on
// every hit. Nothing else is excused.
const ALLOWED = [
  {
    mots: 'whatsapp',
    ruling: "the reseller's own WhatsApp — SP-I03's first clause, CONTACT-WHATSAPP-1 (founder 2026-08-23); the `/s/{slug}` read emits this bare key on purpose",
  },
];
// A value is phone-shaped when EITHER of two checks says so, never fewer:
// the canon's shared number check (`looksLikeContactNumber`, the one Boutik+
// and the supply feed judge with: it reads a slash between the groups), or
// this gate's own run of eight or more digits, each optionally followed by a
// space, dot or dash (it reads the trunk 0 and any eight-digit run the canon's
// does not). An ISO date/time carries eight digits too and is the one shape
// excused.
const HUIT_CHIFFRES = /(?:\d[\s.\-]?){8,}/;
const telephoneDans = (texte) => looksLikeContactNumber(texte) || HUIT_CHIFFRES.test(texte);
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

const hits = [];
function walk(value, path) {
  if (Array.isArray(value)) {
    value.forEach((v, i) => walk(v, `${path}[${i}]`));
    return;
  }
  if (typeof value === 'string') {
    if (!ISO_DATE_TIME.test(value) && telephoneDans(value)) hits.push(`${path} — phone-shaped value`);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const mots = motsDeCle(k);
      const allowed = ALLOWED.find((a) => a.mots === mots);
      if (allowed !== undefined) {
        console.log(`no-supplier-contact allowed — ${path}.${k} (${allowed.ruling})`);
        // Her number is a bare string; anything STRUCTURED under the excused key
        // is still read in full — the carve-out excuses one key, never a subtree.
        if (typeof v !== 'string') walk(v, `${path}.${k}`);
        continue;
      }
      for (const { name, regex } of BANNED) {
        if (regex.test(mots)) hits.push(`${path}.${k} — ${name}`);
      }
      walk(v, `${path}.${k}`);
    }
  }
}
walk(payload, '$');
if (hits.length === 0) {
  console.log(`no-supplier-contact OK — ${file} carries no supplier identity/contact/commission (SP-I03)`);
  process.exit(0);
}
console.error(`no-supplier-contact FAILED (SP-I03) — ${hits.length} banned key(s)/value(s) on a customer surface:`);
for (const h of hits) console.error(`  - ${h}`);
process.exit(1);
