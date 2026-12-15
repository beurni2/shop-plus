#!/usr/bin/env bash
# WO-SP0.1 CI gates, run end-to-end with evidence. Every gate has a negative
# fixture and this script SHOWS each one failing once per run — if a negative
# fixture stops failing (exit != 1 exactly), the run itself fails. Output is
# captured under EVIDENCE_DIR when set.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EVIDENCE_DIR="${EVIDENCE_DIR:-}"
FAILED=0

log() { printf '\n=== %s ===\n' "$1"; }
capture() {
  # capture <name> <expected: pass|fail> <command...>
  # expected=fail requires exit code EXACTLY 1: a crashed or misinvoked gate
  # (exit 2+) must never pass for a working negative fixture.
  local name="$1" expected="$2"; shift 2
  local out rc
  out="$("$@" 2>&1)"; rc=$?
  if [ -n "$EVIDENCE_DIR" ]; then
    mkdir -p "$EVIDENCE_DIR"
    printf '$ %s\n%s\n(exit code: %d)\n' "$*" "$out" "$rc" > "$EVIDENCE_DIR/$name.txt"
  fi
  printf '%s\n(exit code: %d)\n' "$out" "$rc"
  if [ "$expected" = pass ] && [ $rc -ne 0 ]; then echo "GATE FAILED (expected pass): $name"; FAILED=1; fi
  if [ "$expected" = fail ] && [ $rc -ne 1 ]; then echo "GATE FAILED (expected the negative fixture to fail with exit 1, got $rc): $name"; FAILED=1; fi
  # An explicit NUMBER pins a specific non-zero code — used for the exit-2
  # "gate could not run" contract (empty scan, unclassified directory), which is
  # a different outcome from "gate ran and found a violation" and must not be
  # provable by the same expectation (AUDIT-B+1 F2).
  case "$expected" in
    ''|*[!0-9]*) ;;
    *) if [ $rc -ne "$expected" ]; then echo "GATE FAILED (expected exit $expected, got $rc): $name"; FAILED=1; fi ;;
  esac
}

cd "$ROOT"

# Preinstalled-browser fallback for the Playwright harness (this sandbox
# ships chromium at /opt/pw-browsers; GitHub CI installs its own instead).
if [ -z "${PW_EXECUTABLE:-}" ] && [ -e /opt/pw-browsers/chromium ] && [ -z "${CI:-}" ]; then
  export PW_EXECUTABLE=/opt/pw-browsers/chromium
fi

log "typecheck (all workspace packages, incl. both app shells)"
capture typecheck pass pnpm typecheck

log "tests (money gate, net-first surface, attribution fails-closed, no-supplier-contact projection, correlation hello-world, flags, health, catalogs)"
capture tests pass pnpm test

# REPONSES-ENREGISTREES-1 (Boutik+ AUDIT-B+2 F-82) — Boutik+'s screen walks may
# copy only the answers @platform/recorded-answers records for this Worker; the
# real-service suites prove each recorded answer is one it really gives.
log "gate: recorded answers — every form Boutik+'s walks may copy is one this Shop+ Worker gives"
RELEVE_REPONSES="$(mktemp)"
capture reponses-enregistrees pass node scripts/certifier-reponses.mjs --garder "$RELEVE_REPONSES"
log "gate: recorded answers — NEGATIVE FIXTURE (a refusal rung Shop+ never names and an empty ladder record, must fail)"
capture reponses-enregistrees-negative fail node scripts/certifier-reponses.mjs --releve "$RELEVE_REPONSES" --portes gates/fixtures/negative/reponses.forme-jamais-donnee.json

log "consumption baseline — pinned computeWaterfall reproduces the §5.4 worked baseline"
capture baseline-check pass node scripts/baseline-check.mjs

log "gate: money-reconciliation — §5.4 baseline fixture quote (must pass)"
capture money-reconciliation-positive pass node scripts/gates/money-reconciliation.mjs gates/fixtures/quote.baseline.json

log "gate: money-reconciliation — NEGATIVE FIXTURE (independent-multiplication sellerNet, must fail)"
capture money-reconciliation-negative fail node scripts/gates/money-reconciliation.mjs gates/fixtures/negative/quote.independent-multiplication.json

log "gate: money-reconciliation — Option-B quote from the pinned waterfall (§5.5 split, must pass)"
capture money-reconciliation-option-b-positive pass node scripts/gates/money-reconciliation.mjs gates/fixtures/quote.option-b.json

log "gate: money-reconciliation — NEGATIVE FIXTURE (Option-B split shift: reconciles to the pinned checker but paid != D, must fail)"
capture money-reconciliation-option-b-negative fail node scripts/gates/money-reconciliation.mjs gates/fixtures/negative/quote.option-b.split-shift.json

log "gate: money-reconciliation — NEGATIVE FIXTURE (paymentMode omitted: the split check may not be skipped, must fail)"
capture money-reconciliation-missing-mode-negative fail node scripts/gates/money-reconciliation.mjs gates/fixtures/negative/quote.missing-mode.json

log "gate: money-reconciliation — NEGATIVE FIXTURE (PORTES-FRANCAISES-1 F-33: a coherent lie — the three sums reconcile, the nets and the gross are not the law's, must fail)"
capture money-reconciliation-coherent-lie-negative fail node scripts/gates/money-reconciliation.mjs gates/fixtures/negative/quote.coherent-lie.json

log "gate: net-first-display — real opportunity-card surface (must pass)"
capture net-first-display-positive pass node scripts/gates/net-first-display.mjs gates/fixtures/surfaces/opportunity-card.json

log "gate: net-first-display — the REAL ventes row surface (pinned to feed-screen.ts by test; must pass)"
capture net-first-display-ventes-row pass node scripts/gates/net-first-display.mjs gates/fixtures/surfaces/ventes-row.json

log "gate: net-first-display — the REAL R49 sales row (pinned to ventes-r4.ts by test; must pass)"
capture net-first-display-ventes-r4-row pass node scripts/gates/net-first-display.mjs gates/fixtures/surfaces/ventes-r4-row.json

log "gate: net-first-display — SP6.1 gains ladder (pinned to gains-model.ts by unit test; must pass)"
capture net-first-display-gains pass node scripts/gates/net-first-display.mjs gates/fixtures/surfaces/gains-echelle.json

log "gate: net-first-display — NEGATIVE FIXTURE (gross-first earnings surface, must fail)"
capture net-first-display-negative fail node scripts/gates/net-first-display.mjs gates/fixtures/negative/surfaces/gross-first-card.json

log "E1 happy path — full spine run through the SERVICE path, chain + reconciliation (must pass)"
capture e1-happy-path pass node scripts/e1-happy-path.mjs

log "gate: no-confirmed-order-without-funded-legs — happy journey (must pass)"
capture funded-legs-positive pass node scripts/gates/no-confirmed-order-without-funded-legs.mjs gates/fixtures/order-journey.happy.json

log "gate: no-confirmed-order-without-funded-legs — NEGATIVE FIXTURE (confirmed order, short+refunded leg, must fail)"
capture funded-legs-negative fail node scripts/gates/no-confirmed-order-without-funded-legs.mjs gates/fixtures/negative/order-journey.confirmed-unfunded.json

log "gate: no-confirmed-order-without-funded-legs — Option-B journey confirms on its D-funded leg (per mode, must pass)"
capture funded-legs-option-b-positive pass node scripts/gates/no-confirmed-order-without-funded-legs.mjs gates/fixtures/order-journey.option-b.happy.json

log "gate: no-confirmed-order-without-funded-legs — NEGATIVE FIXTURE (full-prepay funding LIE on a PAY_AT_DOOR order, must fail)"
capture funded-legs-option-b-negative fail node scripts/gates/no-confirmed-order-without-funded-legs.mjs gates/fixtures/negative/order-journey.option-b.prepay-lie.json

log "gate: no-confirmed-order-without-funded-legs — NEGATIVE FIXTURE (coherent lie: split-shifted PAY_AT_DOOR quote + matching oversized leg, must fail)"
capture funded-legs-split-lie-negative fail node scripts/gates/no-confirmed-order-without-funded-legs.mjs gates/fixtures/negative/order-journey.option-b.split-lie.json

# SP3.3a — THE SAME LAW, ON THE NEW PATH. The driver runs the REAL order core,
# the real provider seam and the real vault spine (both modes) and asserts that a
# confirm with no funded leg is REFUSED; it then proves the two committed
# journeys below ARE this run's own output, so the gate beneath can never read a
# fixture that has drifted from the code it claims to describe.
log "gate: SP3.3a order path — the LIVE new payment path, both modes, unfunded confirm refused (must pass)"
capture sp33a-order-path pass node scripts/sp33a-order-path.mjs

log "gate: no-confirmed-order-without-funded-legs — the SP3.3a order path's OWN journey (Option B, must pass)"
capture funded-legs-sp33a-live pass node scripts/gates/no-confirmed-order-without-funded-legs.mjs gates/fixtures/order-journey.sp33a-live.json

log "gate: no-confirmed-order-without-funded-legs — NEGATIVE FIXTURE (the SP3.3a path's own confirmed order with a leg one franc short, must fail)"
capture funded-legs-sp33a-negative fail node scripts/gates/no-confirmed-order-without-funded-legs.mjs gates/fixtures/negative/order-journey.sp33a-short-leg.json

log "gate: settlement-copies-never-recomputes — happy journey + ledger source scan (must pass)"
capture settlement-copies-positive pass node scripts/gates/settlement-copies-never-recomputes.mjs gates/fixtures/order-journey.happy.json

log "gate: settlement-copies-never-recomputes — NEGATIVE FIXTURE (recomputed-with-different-rounding amounts, must fail)"
capture settlement-copies-negative fail node scripts/gates/settlement-copies-never-recomputes.mjs gates/fixtures/negative/settlement.recomputed.json

# DECOUVERTE-RETIREE-1 (founder, 2026-09-17; SP-I05 amended): there is NO
# cross-reseller discovery. The former discovery-returns-stores gate judged the
# SHAPE of a directory response; with no directory there is nothing to shape.
# This gate scans the product for a directory or a search across stores — the
# identifiers such a surface needs — and a negative fixture proves it fires.
log "gate: no-cross-reseller-discovery — repo source (must pass)"
capture no-cross-reseller-discovery-positive pass node scripts/gates/no-cross-reseller-discovery.mjs

log "gate: no-cross-reseller-discovery — NEGATIVE FIXTURE (a store directory with a search across resellers, must fail)"
capture no-cross-reseller-discovery-negative fail node scripts/gates/no-cross-reseller-discovery.mjs gates/fixtures/negative/no-cross-reseller-discovery/annuaire-boutiques.ts

# LIGNES-VRAIES-1 — these two lines check the attribution LIBRARY's signed-token
# scheme over a fixture (the gate re-computes the HMAC itself). The buyer service
# verifies no signed token today, so nothing the Worker does can turn them red:
# letting a body field choose the reseller left them green (measured). Who an
# order pays is proven on the REAL Worker by the ATTRIBUTION-REGLE line below.
log "gate: attribution library (not deployed) — this gate's own copy of its signed-token scheme, over a fixture: a valid token verifies (must pass)"
capture attribution-tamper-positive pass node scripts/gates/attribution-tamper.mjs gates/fixtures/attribution/valid-token.json

log "gate: attribution library (not deployed) — this gate's own copy of its signed-token scheme, over a fixture: a tampered token is rejected (must fail)"
capture attribution-tamper-negative fail node scripts/gates/attribution-tamper.mjs gates/fixtures/negative/attribution/tampered-token.json

log "gate: no-supplier-contact — real customer-surface projection (must pass)"
capture no-supplier-contact-positive pass node scripts/gates/no-supplier-contact.mjs gates/fixtures/customer-surfaces/product-view.json

log "gate: no-supplier-contact — S5 vitrine surface (WO-7.1, pinned to the view model; must pass)"
capture no-supplier-contact-vitrine pass node scripts/gates/no-supplier-contact.mjs gates/fixtures/customer-surfaces/vitrine-view.json

log "gate: no-supplier-contact — S5 share card surface (PARTAGER-PRO, pinned to the rendered Partager card in rendu-partager; must pass)"
capture no-supplier-contact-share-card pass node scripts/gates/no-supplier-contact.mjs gates/fixtures/customer-surfaces/share-card.json

log "gate: no-supplier-contact — VITRINE redesign profile surface (HANDOFF §3.1, pinned to the storefront port; must pass)"
capture no-supplier-contact-vitrine-profil pass node scripts/gates/no-supplier-contact.mjs gates/fixtures/customer-surfaces/vitrine-profil.json

log "gate: no-supplier-contact — LISTE-ENVIES public liste projection (pinned to the GET /listes shape the e2e asserts; must pass)"
capture no-supplier-contact-liste pass node scripts/gates/no-supplier-contact.mjs gates/fixtures/customer-surfaces/liste-view.json

log "gate: no-supplier-contact — SW-2 LIVE supply path (customer surface derived from a supply projection through the consumer; must pass)"
capture no-supplier-contact-supply-live pass node scripts/gates/no-supplier-contact.mjs gates/fixtures/supply/live-customer-surface.json

log "gate: no-supplier-contact — NEGATIVE FIXTURE (supplier identity/contact/commission leak, must fail)"
capture no-supplier-contact-negative fail node scripts/gates/no-supplier-contact.mjs gates/fixtures/negative/customer-surfaces/leaking-product-view.json

log "gate: no-supplier-contact — NEGATIVE FIXTURE (PORTES-FRANCAISES-1 F-11: the same leak under FRENCH keys — fournisseur, telFournisseur, whatsapp, adresseEntrepôt, prixBase, marge, sellerPhone — must fail)"
capture no-supplier-contact-french-negative fail node scripts/gates/no-supplier-contact.mjs gates/fixtures/negative/customer-surfaces/leaking-french-keys.json

log "gate: no-supplier-contact — NEGATIVE FIXTURE (PORTES-FRANCAISES-1 F-11: clean keys, a phone number typed into the description VALUE; an ISO timestamp beside it must not be what trips it — must fail)"
capture no-supplier-contact-phone-value-negative fail node scripts/gates/no-supplier-contact.mjs gates/fixtures/negative/customer-surfaces/leaking-phone-in-text.json

log "gate: no-expo-token-leak — repo source + workflows + lockfile (must pass)"
capture no-expo-token-leak-positive pass node scripts/gates/no-expo-token-leak.mjs

log "gate: no-expo-token-leak — NEGATIVE FIXTURE (committed token literal, must fail)"
capture no-expo-token-leak-negative fail node scripts/gates/no-expo-token-leak.mjs gates/fixtures/negative/no-expo-token-leak

log "gate: no-expo-token-leak — NEGATIVE FIXTURE (audit E3: generic secret literal, no EXPO_TOKEN, must fail)"
capture no-expo-token-leak-secret-negative fail node scripts/gates/no-expo-token-leak.mjs gates/fixtures/negative/no-expo-token-leak/generic-secret.env

log "gate: no-expo-token-leak — NEGATIVE FIXTURE (a key's next value written down, must fail)"
capture no-expo-token-leak-next-negative fail node scripts/gates/no-expo-token-leak.mjs gates/fixtures/negative/no-expo-token-leak/next-key.env

log "gate: no-expo-token-leak — NEGATIVE FIXTURE (a rewind key written down, must fail)"
capture no-expo-token-leak-rewind-key-negative fail node scripts/gates/no-expo-token-leak.mjs gates/fixtures/negative/no-expo-token-leak/rewind-key.env

log "gate: single-level — repo source (must pass)"
capture single-level-positive pass node scripts/gates/single-level.mjs

log "gate: single-level — NEGATIVE FIXTURE (downline/recruit, must fail)"
capture single-level-negative fail node scripts/gates/single-level.mjs gates/fixtures/negative/single-level

# AUDIT-B+1 F2: the gate learned French, and the FIRST risk of teaching a gate
# French is that it starts failing an approved capability. Single-level
# parrainage is shipped and founder-designed; this asserts the gate still lets
# it through. A pattern that makes this fixture fail is a WRONG pattern.
log "gate: single-level — POSITIVE FIXTURE (single-level parrainage is legal, must pass)"
capture single-level-legal-parrainage pass node scripts/gates/single-level.mjs gates/fixtures/single-level-legal

# ── THE RETIRED NAMES (Ten Laws #10) ────────────────────────────────────────
# The same gate file, byte for byte, in every repository: the first step pins
# this copy to that file's sha256. The log lines here never spell the names:
# this script is one of the files the gate reads.
log "gate: retired-names — this copy is the shared file, byte for byte (sha256 pinned, must pass)"
RETIRED_NAMES_SHA256=c9c69f7a12d5596e56372dda80a2916f88da612b509a765192b2561cda74e97f
capture retired-names-sha256 pass bash -c 'printf "%s  scripts/gates/retired-names.mjs\n" "$1" | sha256sum -c -' _ "$RETIRED_NAMES_SHA256"

log "gate: retired-names — every tracked file, the left-out paths printed (must pass)"
capture retired-names-positive pass node scripts/gates/retired-names.mjs

log "gate: retired-names — NEGATIVE FIXTURE (the retired names as words, a catalog line, identifiers, must fail)"
capture retired-names-negative fail node scripts/gates/retired-names.mjs gates/fixtures/negative/retired-names

# Each file alone. The escaped spaces, the escape before the first word, an
# escaped line break between the words (\n, and \r\n), the HTML entity, the
# lowercase form, and a label or a template wrapped over two lines each have a
# file of their own, so each one is refused on its own merits.
for fx in retired-words.ts catalog.retired-line.json catalog.escaped-spaces.json catalog.escaped-lead.json catalog.escaped-linebreak.json catalog.escaped-crlf.json retired-markup.html retired-lowercase.ts retired-identifier.ts retired-wrapped-label.tsx retired-template.ts catalog.escaped-tab.json catalog.escaped-unicode-linebreak.json retired-concat.ts retired-jsx-space.tsx retired-tag.html retired-entity-decimal.html retired-entity-hex.html; do
  log "gate: retired-names — NEGATIVE FIXTURE ALONE ($fx, must fail)"
  capture "retired-names-negative-$fx" fail node scripts/gates/retired-names.mjs "gates/fixtures/negative/retired-names/$fx"
done

log "gate: retired-names — POSITIVE FIXTURE (ordinary French, the canon name with a possessive, must pass)"
capture retired-names-legal pass node scripts/gates/retired-names.mjs gates/fixtures/retired-names-legal

# The no-argument run reads every tracked file except the left-out paths, and
# no fixture run reads that list. This builds a throwaway git repository with
# the gate and one clean tracked file, plants the retired name in ONE tracked
# file at a time, and requires a refusal outside the list and a pass inside
# it, so both edges of the list are pinned.
SCOPE_TMP="$(mktemp -d)"
cleanup_scope() { rm -rf "$SCOPE_TMP"; }
trap cleanup_scope EXIT
SCOPE_LINE="$(printf 'Ouvrir Mo%s Shop' n)"
probe_scope() {
  # probe_scope <pass|fail> <the one tracked path that carries the name>
  local expected="$1" rel="$2" repo="$SCOPE_TMP/repo"
  rm -rf "$repo"; mkdir -p "$repo/scripts/gates" "$repo/$(dirname "$rel")"
  cp scripts/gates/retired-names.mjs "$repo/scripts/gates/retired-names.mjs"
  printf 'clean\n' > "$repo/clean.txt"
  printf '%s\n' "$SCOPE_LINE" > "$repo/$rel"
  git -C "$repo" init -q && git -C "$repo" add -A
  log "gate: retired-names — the name planted in $rel only, in a throwaway repository (must $expected)"
  capture "retired-names-scope-$(printf '%s' "$rel" | tr '/.' '__')" "$expected" bash -c 'cd "$1" && node scripts/gates/retired-names.mjs' _ "$repo"
}
for rel in apps/x.ts services/x.ts packages/x.ts scripts/x.sh README.md docs/runbooks/x.md; do probe_scope fail "$rel"; done
for rel in design-reference/x.jsx docs/Sera-Build-Spec.md; do probe_scope pass "$rel"; done
cleanup_scope
trap - EXIT

# AUDIT-B+1 F2 (verifier MAJOR 1) — EVERY PATTERN INDIVIDUALLY LOAD-BEARING.
# The fixtures fail on the SET of patterns. Measured: deleting the `solde…`
# pattern — the exact identifier this whole slice exists for — left every
# fixture red anyway, because siblings still fired. CI would not have noticed
# the law being un-enforced. This gate fails if ANY pattern stops being
# exercised by a fixture line.
log "gate: fr-pattern-coverage — every banned pattern is exercised by a fixture (must pass)"
capture fr-pattern-coverage pass node scripts/gates/fr-pattern-coverage.mjs

# Law 4 in Shop+ / Séra (founder ruling 2026-08-06). Both specs carry « zero
# seller deposit » as a CI-enforced cross-cutting invariant, and neither repo had
# any gate for it — a verifier planted sellerDeposit/cautionVendeurFcfa and NO
# gate changed verdict. These are NOT copies of the boutik-plus files: run those
# here and they fail on 87 lines of correct shipped code (requiredDeposit is the
# canonical BUYER pay-at-door field; « Au dépôt » is a warehouse; « rien n'a été
# débité » is buyer reassurance). Bound to the earner instead.
log "gate: no-seller-deposit — repo source (must pass)"
capture no-seller-deposit-positive pass node scripts/gates/no-seller-deposit.mjs

log "gate: no-seller-deposit — NEGATIVE FIXTURE (deposit demanded of an earner, must fail)"
capture no-seller-deposit-negative fail node scripts/gates/no-seller-deposit.mjs gates/fixtures/negative/no-seller-deposit

log "gate: no-seller-deposit — FRENCH FIXTURE ALONE (must fail)"
capture no-seller-deposit-negative-fr fail node scripts/gates/no-seller-deposit.mjs gates/fixtures/negative/no-seller-deposit/caution-vendeur.fr.ts

log "gate: no-seller-debit — repo source (must pass)"
capture no-seller-debit-positive pass node scripts/gates/no-seller-debit.mjs

log "gate: no-seller-debit — NEGATIVE FIXTURE (money taken back from an earner, must fail)"
capture no-seller-debit-negative fail node scripts/gates/no-seller-debit.mjs gates/fixtures/negative/no-seller-debit

log "gate: no-seller-debit — FRENCH FIXTURE ALONE (must fail)"
capture no-seller-debit-negative-fr fail node scripts/gates/no-seller-debit.mjs gates/fixtures/negative/no-seller-debit/retenue-vendeur.fr.ts

# The coverage gate had NO negative demonstration — the board proved it could
# pass, never that it could fail, which is how a hole in IT would ship. This
# corrupts the roster in a temp copy and requires a refusal.
log "gate: fr-pattern-coverage — NEGATIVE (a gutted roster must be refused)"
ROSTER_BAK="$(mktemp)"
cp gates/pattern-roster.json "$ROSTER_BAK"
restore_roster() { cp "$ROSTER_BAK" gates/pattern-roster.json; rm -f "$ROSTER_BAK"; }
trap restore_roster EXIT
node -e 'const f="gates/pattern-roster.json";const fs=require("fs");const r=JSON.parse(fs.readFileSync(f,"utf8"));const k=Object.keys(r)[0];r[k][0].regex="/zzgutted/";fs.writeFileSync(f,JSON.stringify(r,null,2));'
capture fr-pattern-coverage-negative fail node scripts/gates/fr-pattern-coverage.mjs
restore_roster
trap - EXIT

# AUDIT-B+1 F2 — THE FRENCH FIXTURES, SCANNED ONE FILE AT A TIME.
# Scanning the whole negative DIRECTORY cannot prove the French half works: the
# English fixture beside it fails too, so the directory stays red even if every
# French pattern is deleted. Measured — that mutation passed the directory scan.
# Each French fixture is therefore scanned ALONE, and its prose is written in
# French precisely so no English pattern can be what makes it fail.
log "gate: no-wallet-no-funds — FRENCH FIXTURE ALONE (soldeVendeur/crediter, must fail)"
capture no-wallet-no-funds-negative-fr fail node scripts/gates/no-wallet-no-funds.mjs gates/fixtures/negative/no-wallet-no-funds/solde-vendeur.fr.ts

log "gate: single-level — FRENCH FIXTURE ALONE (second level in French, must fail)"
capture single-level-negative-fr fail node scripts/gates/single-level.mjs gates/fixtures/negative/single-level/reseau-multi-niveau.fr.ts

log "gate: no-wallet-no-funds — repo source (must pass)"
capture no-wallet-no-funds-positive pass node scripts/gates/no-wallet-no-funds.mjs

log "gate: no-wallet-no-funds — NEGATIVE FIXTURE (wallet/balance module, must fail)"
capture no-wallet-no-funds-negative fail node scripts/gates/no-wallet-no-funds.mjs gates/fixtures/negative/no-wallet-no-funds

log "gate: no-wallet-no-funds — an earner's balance named with its currency, ALONE (must fail)"
capture no-wallet-no-funds-negative-balance-with-unit fail node scripts/gates/no-wallet-no-funds.mjs gates/fixtures/negative/no-wallet-no-funds/earner-balance-with-unit.ts

log "gate: no-wallet-no-funds — an earner's balance as a whole word, or with « In » before its unit, ALONE (must fail)"
capture no-wallet-no-funds-negative-earner-balance-forms fail node scripts/gates/no-wallet-no-funds.mjs gates/fixtures/negative/no-wallet-no-funds/earner-balance-forms.ts

# AUDIT-B+1 F2 / M-GATE-03 — THE SCAN-COVERAGE PROOF.
# Every law gate scans an ALLOWLIST of roots, so a top-level directory nobody
# added was scanned by nothing and reported by nothing. This plants a directory
# with a live violation in it and requires exit 2 ("gate could not run") — not
# exit 0. Without this, the coverage fix would be a claim, not a fact.
log "gate: scan coverage — an UNCLASSIFIED top-level directory must break the build (exit 2)"
UNCLASSIFIED_DIR="$ROOT/zz-unclassified-coverage-probe"
cleanup_probe() { rm -rf "$UNCLASSIFIED_DIR"; }
trap cleanup_probe EXIT
rm -rf "$UNCLASSIFIED_DIR"; mkdir -p "$UNCLASSIFIED_DIR"
printf 'export const soldeVendeur = 0;\n' > "$UNCLASSIFIED_DIR/probe.ts"
capture scan-coverage-unclassified-dir 2 node scripts/gates/no-wallet-no-funds.mjs
cleanup_probe
trap - EXIT

log "gate: no-ml-libs — repo deps + imports (must pass)"
capture no-ml-libs-positive pass node scripts/gates/no-ml-libs.mjs

log "gate: no-ml-libs — NEGATIVE FIXTURE (tensorflow dep + onnx import, must fail)"
capture no-ml-libs-negative fail node scripts/gates/no-ml-libs.mjs gates/fixtures/negative/no-ml-libs

# A run over the whole product reads the ROOT manifest too, and no fixture run
# does. This builds a throwaway layout with stub product roots and a root
# manifest carrying one banned dev dependency, and requires a refusal.
log "gate: no-ML — a banned dependency in the ROOT manifest only (must fail)"
NOML_TMP="$(mktemp -d)"
cleanup_noml() { rm -rf "$NOML_TMP"; }
trap cleanup_noml EXIT
for dir in apps services packages; do
  mkdir -p "$NOML_TMP/$dir"
  printf 'export const stub = 0;\n' > "$NOML_TMP/$dir/stub.ts"
done
printf '{\n  "name": "root-manifest-probe",\n  "private": true,\n  "devDependencies": { "@tensorflow/tfjs": "4.22.0" }\n}\n' > "$NOML_TMP/package.json"
capture no-ml-libs-negative-root-manifest fail bash -c 'cd "$1" && node "$2/scripts/gates/no-ml-libs.mjs"' _ "$NOML_TMP" "$ROOT"
cleanup_noml
trap - EXIT

log "gate: no-drop-code-exposure — services + reseller app + packages (must pass)"
capture no-drop-code-exposure-positive pass node scripts/gates/no-drop-code-exposure.mjs

log "gate: no-drop-code-exposure — NEGATIVE FIXTURE (buyerDropCode on a reseller surface, must fail)"
capture no-drop-code-exposure-negative fail node scripts/gates/no-drop-code-exposure.mjs gates/fixtures/negative/drop-code/reseller-sale-view.ts

log "gate: no-drop-code-exposure — NEGATIVE FIXTURE (PORTES-FRANCAISES-1 F-11: codeDeRemise + buyerHandoffPin on a reseller surface, no English spelling present, must fail)"
capture no-drop-code-exposure-french-negative fail node scripts/gates/no-drop-code-exposure.mjs gates/fixtures/negative/drop-code/reseller-vente-view.ts

log "gate: no-emoji-in-chrome — app surfaces carry only canon SVG glyphs, never emoji (Grand Teint §8, must pass)"
capture no-emoji-in-chrome-positive pass node scripts/gates/no-emoji-in-chrome.mjs
log "gate: no-emoji-in-chrome — NEGATIVE FIXTURE (emoji tab bar, must fail)"
capture no-emoji-in-chrome-negative fail node scripts/gates/no-emoji-in-chrome.mjs gates/fixtures/negative/no-emoji-in-chrome

log "gate: lockfile-url-form — committed pnpm-lock.yaml pins deps by portable https-form URL (cold-install law, must pass)"
capture lockfile-url-form-positive pass node scripts/gates/lockfile-url-form.mjs
log "gate: lockfile-url-form — NEGATIVE FIXTURE (SSH-form git@ URL, must fail)"
capture lockfile-url-form-negative fail node scripts/gates/lockfile-url-form.mjs gates/fixtures/negative/lockfile-url-form/lock.ssh.yaml
log "gate: lockfile-url-form — NEGATIVE FIXTURE (CHAINE-DEPLOI-1 F-38: git+ssh:// and ssh://git@github.com/ scheme forms, must fail)"
capture lockfile-url-form-ssh-scheme-negative fail node scripts/gates/lockfile-url-form.mjs gates/fixtures/negative/lockfile-url-form/lock.ssh-scheme.yaml

# CHAINE-DEPLOI-1 (AUDIT-SHOP-2 F-35) — the dependency half of E0's « dependency
# + secret scanning in CI ». The positive asks the registry about the REAL
# workspace (a red here means a bump is owed, or a build-tooling ruling); the
# negatives are saved reports: a high advisory on a runtime path, and a file
# that is not a report at all — which must be « could not run » (exit 2), never
# a pass on silence.
log "gate: dependency-audit — pnpm audit --prod, high/critical outside the build-tooling allow-list (must pass)"
capture dependency-audit-positive pass node scripts/gates/dependency-audit.mjs
log "gate: dependency-audit — NEGATIVE FIXTURE (a high advisory on the Worker's zod — a runtime path — beside an allow-listed Expo one, must fail)"
capture dependency-audit-negative fail node scripts/gates/dependency-audit.mjs --fixture gates/fixtures/negative/dependency-audit/audit.runtime-high.json
log "gate: dependency-audit — NOT A REPORT (no metadata/advisories: the gate could not run and must say so with exit 2, never pass)"
capture dependency-audit-not-a-report 2 node scripts/gates/dependency-audit.mjs --fixture gates/fixtures/negative/dependency-audit/not-a-report.json

log "gate: French Voice copy-lint — reseller-app catalog (must pass)"
capture copy-lint-reseller-positive pass pnpm exec copy-lint apps/reseller-app/i18n/catalog.json

log "gate: French Voice copy-lint — buyer-pwa catalog (must pass)"
capture copy-lint-pwa-positive pass pnpm exec copy-lint apps/buyer-pwa/i18n/catalog.json

log "gate: French Voice copy-lint — reseller-kit catalog (WO-7.2b composeur, must pass)"
capture copy-lint-kit-positive pass pnpm exec copy-lint apps/reseller-kit/i18n/catalog.json

# AUDIT-B+1 F12, verifier round 3 — THE GATE THAT MAKES THE PIN LIVE.
# Without a fixture whose ONLY violation is a stem F12 added, reverting the
# @platform/i18n pin to the pre-F12 package leaves this board GREEN while the
# audit's bureaucratic escape passes again — proven by execution. Enforced by
# construction, not by discipline (§4).
log "gate: French Voice copy-lint — NEGATIVE FIXTURE (administrative register, F12 — must fail)"
capture copy-lint-administrative fail pnpm exec copy-lint gates/fixtures/negative/catalog.administrative-register.json

# AUDIT-B+2 F-90 (LISTER-VRAI-1, 2026-09-30) — the banned words in every form.
# §10.5 bans « séquestre » / "escrow", but the lint matched one spelling:
# « séquestrées », « escrowed » and « conformément aux » passed. The canon list
# gained their inflections (platform-contracts cfff2c5). This fixture's ONLY
# violations are those inflections — it PASSES under every earlier i18n pin
# (measured against 199bc2a and a418ca4) — so a pin regression turns the board
# red, the way the F12 fixture above guards F12.
log "gate: French Voice copy-lint — NEGATIVE FIXTURE (banned words in every form, F-90 — must fail)"
capture copy-lint-inflections fail pnpm exec copy-lint gates/fixtures/negative/catalog.inflections.json

# ACCENTS-INVISIBLES-1 (2026-11-27) — the banned words without their accent or
# with a hidden character. The canon lint now compares both sides folded
# (accents and invisible format characters removed; platform-contracts
# 34c1569). This fixture's ONLY violations are spellings the earlier pin lets
# through (measured against cfff2c5: 0 violations) — so a pin regression turns
# the board red, the way the F-90 fixture above guards F-90.
log "gate: French Voice copy-lint — NEGATIVE FIXTURE (no accent, hidden characters — must fail)"
capture copy-lint-accents fail pnpm exec copy-lint gates/fixtures/negative/catalog.accents.json

log "gate: French Voice copy-lint — NEGATIVE FIXTURE (veuillez/séquestre + marketing-in-money + Mooré-in-instruction, must fail)"
capture copy-lint-negative fail pnpm exec copy-lint gates/fixtures/negative/catalog.negative.json

# CATALOGUE-CLIENTE-1 (AUDIT-SHOP-2 F-59 « M ») — the gate no longer reads
# source literals: the ten inline tables and every text node, attribute and
# bare label of the buyer module moved into apps/buyer-pwa/i18n/catalog.json
# under `cl.`, where copy-lint-pwa-positive lints them with their budgets (the
# thing the source extractor could never do for the strings outside its
# tables). What this gate keeps, each proven by ONE negative below: the
# STRUCTURAL FLOOR on the catalog (a deleted sentence, a class re-tagged to
# slip a budget, a placeholder nothing fills, a register swapped, a deleted
# door-checklist line), the TRIPWIRES on the source (an accent, an ASCII text
# node, a spoken attribute, a bare phrase left inline — one per detector,
# each planted where the others are blind), the KEYS (a call naming a key the
# catalog lacks) and the RAW SCAN (a banned word every tripwire is blind to by
# design, and one outside src/). Catalog negatives are PATCHES applied over
# the real catalog, so they cannot rot; source negatives are the clean base
# plus one plant, with the base captured as the positive control.
log "gate: French Voice — the buyer module's copy is in the catalog, tagged and called, and nothing French is left inline (CATALOGUE-CLIENTE-1, must pass)"
capture copy-lint-inline-refus-positive pass node scripts/gates/copy-lint-inline-refus.mjs

log "gate: French Voice — the CLEAN source base every source negative derives from (must pass)"
capture copy-lint-inline-refus-clean-base pass node scripts/gates/copy-lint-inline-refus.mjs --source gates/fixtures/negative/copy-lint-inline-refus/source/base-propre.ts

log "gate: French Voice — NEGATIVE (a §6.1 sentence DELETED from the catalog: the floor must bite, must fail)"
capture copy-lint-inline-refus-negative-cle-manquante fail node scripts/gates/copy-lint-inline-refus.mjs --catalog-patch gates/fixtures/negative/copy-lint-inline-refus/catalogue/manque-corps-a.json

log "gate: French Voice — NEGATIVE (the §6.1 replay re-tagged label to slip the checkout budget, must fail)"
capture copy-lint-inline-refus-negative-classe fail node scripts/gates/copy-lint-inline-refus.mjs --catalog-patch gates/fixtures/negative/copy-lint-inline-refus/catalogue/redite-en-label.json

log "gate: French Voice — NEGATIVE (a {X} planted into option B's body, which fills only {D}, must fail)"
capture copy-lint-inline-refus-negative-jeton fail node scripts/gates/copy-lint-inline-refus.mjs --catalog-patch gates/fixtures/negative/copy-lint-inline-refus/catalogue/corps-b-jeton-x.json

log "gate: French Voice — NEGATIVE (the gift message's SELLING register swapped to money, must fail)"
capture copy-lint-inline-refus-negative-registre fail node scripts/gates/copy-lint-inline-refus.mjs --catalog-patch gates/fixtures/negative/copy-lint-inline-refus/catalogue/merci-en-money.json

log "gate: French Voice — NEGATIVE (a §6.2 door-checklist line DELETED, must fail)"
capture copy-lint-inline-refus-negative-ligne-de-porte fail node scripts/gates/copy-lint-inline-refus.mjs --catalog-patch gates/fixtures/negative/copy-lint-inline-refus/catalogue/ligne-de-porte-supprimee.json

log "gate: French Voice — NEGATIVE (T1: an accented label typed back inline, must fail)"
capture copy-lint-inline-refus-negative-accent fail node scripts/gates/copy-lint-inline-refus.mjs --source gates/fixtures/negative/copy-lint-inline-refus/source/accent-inline.ts

log "gate: French Voice — NEGATIVE (T2: an ASCII-only sentence as an HTML text node, must fail)"
capture copy-lint-inline-refus-negative-noeud-texte fail node scripts/gates/copy-lint-inline-refus.mjs --source gates/fixtures/negative/copy-lint-inline-refus/source/noeud-texte.ts

log "gate: French Voice — NEGATIVE (T2 on a BARE literal: the module's dominant HTML style, an ASCII text node, must fail)"
capture copy-lint-inline-refus-negative-noeud-texte-nu fail node scripts/gates/copy-lint-inline-refus.mjs --source gates/fixtures/negative/copy-lint-inline-refus/source/noeud-texte-nu.ts

log "gate: French Voice — NEGATIVE (T4: a bare phrase with a digit and an ASCII apostrophe, must fail)"
capture copy-lint-inline-refus-negative-phrase-chiffres fail node scripts/gates/copy-lint-inline-refus.mjs --source gates/fixtures/negative/copy-lint-inline-refus/source/phrase-chiffres.ts

log "gate: French Voice — a call inside a COMMENT is not a call: the commented key below does not exist and must not be counted (must pass)"
capture copy-lint-inline-refus-cle-commentee pass node scripts/gates/copy-lint-inline-refus.mjs --source gates/fixtures/negative/copy-lint-inline-refus/source/cle-commentee.ts

log "gate: French Voice — NEGATIVE (T3: an ASCII-only placeholder a screen reader speaks, must fail)"
capture copy-lint-inline-refus-negative-attribut fail node scripts/gates/copy-lint-inline-refus.mjs --source gates/fixtures/negative/copy-lint-inline-refus/source/attribut.ts

log "gate: French Voice — NEGATIVE (T4: a bare ASCII phrase in a const, rendered through an expression, must fail)"
capture copy-lint-inline-refus-negative-litteral-nu fail node scripts/gates/copy-lint-inline-refus.mjs --source gates/fixtures/negative/copy-lint-inline-refus/source/litteral-nu.ts

log "gate: French Voice — the DOM's key names where the code COMPARES a key (gallery Échap / Entrée) are not copy (must pass)"
capture copy-lint-inline-refus-nom-de-touche-compare pass node scripts/gates/copy-lint-inline-refus.mjs --source gates/fixtures/negative/copy-lint-inline-refus/source/nom-de-touche-compare.ts

log "gate: French Voice — NEGATIVE (the same key name SHOWN as a label: T4 still sees it, must fail)"
capture copy-lint-inline-refus-negative-nom-de-touche-libelle fail node scripts/gates/copy-lint-inline-refus.mjs --source gates/fixtures/negative/copy-lint-inline-refus/source/nom-de-touche-libelle.ts

log "gate: French Voice — NEGATIVE (a call naming a key the catalog does not have, must fail)"
capture copy-lint-inline-refus-negative-cle-inconnue fail node scripts/gates/copy-lint-inline-refus.mjs --source gates/fixtures/negative/copy-lint-inline-refus/source/cle-inconnue.ts

log "gate: French Voice — NEGATIVE (a banned-register word where every tripwire is blind: only the raw scan sees it, must fail)"
capture copy-lint-inline-refus-negative-scan-veuillez fail node scripts/gates/copy-lint-inline-refus.mjs --source gates/fixtures/negative/copy-lint-inline-refus/source/scan-veuillez.ts

# The scan walks every text file a buyer receives — index.html, public/, i18n/,
# css — not src/**/*.ts alone: the forbidden word planted in an entry HTML must
# fail through the widened scan while the real module lints green.
log "gate: French Voice — NEGATIVE (§6.1's forbidden word in index.html, outside src/, must fail)"
capture copy-lint-inline-refus-negative-scan-outside-src fail node scripts/gates/copy-lint-inline-refus.mjs --scan-root gates/fixtures/negative/copy-lint-inline-refus/scan-outside-src

# The default scan reads every app's product files (skips named, each with its
# reason), read here from a stand-in repository root.
log "gate: French Voice — NEGATIVE (a forbidden word in a RESELLER app screen line: the default scan reads every app, must fail)"
capture copy-lint-inline-refus-negative-revendeuse fail node scripts/gates/copy-lint-inline-refus.mjs --repo-root gates/fixtures/negative/copy-lint-inline-refus/racine-mot-revendeuse

log "gate: French Voice — the forbidden words only inside tests and end-to-end specs, which plant them on purpose (must pass)"
capture copy-lint-inline-refus-mots-en-test pass node scripts/gates/copy-lint-inline-refus.mjs --repo-root gates/fixtures/negative/copy-lint-inline-refus/racine-mot-en-test

log "gate: French Voice — a root where every file is in a skipped path: the scan read nothing (must exit 2)"
capture copy-lint-inline-refus-rien-lu 2 node scripts/gates/copy-lint-inline-refus.mjs --repo-root gates/fixtures/negative/copy-lint-inline-refus/racine-rien-lu

log "gate: E2 failure path — the real service path end-to-end (must pass)"
capture e2-failure-path pass node scripts/e2-failure-path.mjs

# RESERVATION-REGLE-1 (AUDIT-SHOP-2 F-08) — the fixture replay this line used
# to run (`reservation-release-on-failure.mjs` over a JSON snapshot) proved a
# pure function, never the Worker: in the deployed service the release, the
# alert, the stuck-saga watch and the DLQ had no call site. The rule is now
# proven where it runs — the REAL combined Worker on miniflare, the ledger
# asked after every act. `pnpm test` above already runs this file; naming it
# here keeps the E2 rule a line on the board, not a test lost in a count.
log "gate: RESERVATION-REGLE-1 — release on payment failure, the reconciliation net, the stuck-saga watch and the DLQ, on the REAL Worker (must pass)"
capture reservation-regle-seam pass pnpm --filter @shop-plus/storefront-service --fail-if-no-match exec vitest run test/reservation-regle.e2e.test.ts
# RESERVATION-REGLE-2 — the net's LIVE arm behind CheckoutDO's certified release
# fault, the supplier-notification watch (E2 « paid-order-no-supplier-decision »,
# F-96) and the dead-letter acknowledgement, on the same real Worker.
log "gate: RESERVATION-REGLE-2 — the net on the live hold, the supplier-notification watch and the DLQ acknowledgement, on the REAL Worker (must pass)"
capture reservation-regle-2-seam pass pnpm --filter @shop-plus/storefront-service --fail-if-no-match exec vitest run test/reservation-regle-2.e2e.test.ts

# LIGNES-VRAIES-1 — these two lines replay a timeline through the attribution
# LIBRARY's in-memory lock book, which is not deployed; it shares only its
# decision rule (`decideLock`) with the deployed lock. Mutating the DEPLOYED
# lock object so a second claim overwrites the lock left both lines at their
# passing exits (0 and 1) while the real Worker's lock moved to the other
# seller (measured) — so the rule is proven by the ATTRIBUTION-REGLE line below.
log "gate: attribution library (not deployed) — its in-memory lock book: a second token is refused, the lock never moves (must pass)"
capture attribution-lock-positive pass node scripts/gates/attribution-lock-first-wins.mjs gates/fixtures/attribution-first-lock.json

log "gate: attribution library (not deployed) — its in-memory lock book: a fixture claiming the lock moved is contradicted (must fail)"
capture attribution-lock-negative fail node scripts/gates/attribution-lock-first-wins.mjs gates/fixtures/negative/attribution-re-lock.json

# LIGNES-VRAIES-1 — who an order pays is proven where it is decided: the REAL
# combined Worker on miniflare, the books asked after every act (the lock, the
# quote's own payee, the order's answer, each seller's sales book). The payee is
# the shop's owner; a seller named in any field a buyer sends is refused or
# never read; an unknown, closed, paused or tampered reference attributes nobody
# and never the platform; a later claim never moves the lock; the grouped
# payment locks each order from its own quote. Signed product links, a typed
# code and last-touch arrival are not live and not claimed (JOURNAL 2026-08-21).
# `pnpm test` above already runs this file; naming it keeps the rule on the board.
log "gate: ATTRIBUTION-REGLE — who an order pays, on the REAL Worker: the shop's owner, never a field the buyer sends, never the platform, locked once (must pass)"
capture attribution-regle-seam pass pnpm --filter @shop-plus/storefront-service --fail-if-no-match exec vitest run test/attribution-regle.e2e.test.ts

log "gate: problem-path-never-releases — real source scan (must pass)"
capture problem-path-positive pass node scripts/gates/problem-path-never-releases.mjs

log "gate: problem-path-never-releases — NEGATIVE (planted money machinery, must fail)"
capture problem-path-negative fail node scripts/gates/problem-path-never-releases.mjs gates/fixtures/negative/problem-path-releases

log "gate: E2 door path — Option-B through the real service path end-to-end (must pass)"
capture e2-door-path pass node scripts/e2-door-path.mjs

log "gate: door-signal-requires-provider — real provider confirmation reaches the signal (must pass)"
capture door-signal-positive pass node scripts/gates/door-signal-requires-provider.mjs gates/fixtures/door-signal.happy.json

log "gate: door-signal-requires-provider — NEGATIVE (locally-asserted door payment claims the signal, must fail)"
capture door-signal-negative fail node scripts/gates/door-signal-requires-provider.mjs gates/fixtures/negative/door-signal.local-assert.json

# THE PINNED VERSION IS READ FROM THE RESOLVED PACKAGE, NOT TYPED. It sat here
# as a hardcoded 2.4.0 and went on passing through the whole v2.5.0 bump — for
# the worst possible reason: canon's OWN docs.manifest.json was also stale at
# 2.4.0, so two wrong numbers agreed. Fixing the manifest in canon (v2.6.0) is
# what finally made this one fail. Reading the version the workspace actually
# resolved means the gate compares the shipped pin against the shipped
# manifest, which is the comparison it was always supposed to make.
PINNED_CANON="$(node -p "require('@platform/contracts/package.json').version")"
log "canon pinned in this workspace: $PINNED_CANON"

log "gate: contracts drift-check — honest /docs copy vs pinned canon manifest (must pass)"
capture drift-check-positive pass pnpm exec drift-check docs --pinned-version "$PINNED_CANON"

log "gate: contracts drift-check — TAMPERED doc (must fail)"
DRIFT_TMP="$(mktemp -d)"
cp -r docs "$DRIFT_TMP/docs"
printf '\nrogue edit — this consumer copy drifted from canon\n' >> "$DRIFT_TMP/docs/Shop-Plus-Build-Spec.md"
capture drift-check-negative fail pnpm exec drift-check "$DRIFT_TMP/docs" --pinned-version "$PINNED_CANON"
rm -rf "$DRIFT_TMP"

log "gate: PWA payload budget — fresh build, initial payload < 320 KB compressed (PERF-BUDGETS 1.1, WO-4.4 hard gate)"
capture pwa-payload-budget pass node scripts/gates/pwa-payload-budget.mjs

log "buyer PWA — Playwright harness (shell boots on the shop-plus theme; §6.2 journey end-to-end incl. offline)"
capture playwright-e2e pass pnpm --filter @shop-plus/buyer-pwa --fail-if-no-match test:e2e

# RESELLER-SEAM-HONESTY-1 — measures the REAL exported Metro/Hermes bundle, the way
# the storefront-service e2e measures the real bundled Worker. Its negative is not a
# fixture but the DEFECT ITSELF, planted and confirmed red before this gate landed:
# restoring the demo fallback puts « demo://cover/ » back in the artifact and the gate
# exits 1. A populated fallback is dangerous because it can be PRESENT, not selected.
log "gate: no-demo-adapter-in-bundle — the fallback that cannot fail is absent from the exported bundle (must pass)"
capture no-demo-adapter-in-bundle pass node scripts/gates/no-demo-adapter-in-bundle.mjs

# RESELLER-IDENTITY-1 — a SOURCE scan, deliberately, not a second fingerprint on the
# bundle: Hermes compiles `Math.random()` into a global lookup plus a property access,
# so a planted defect leaves the artifact byte-indistinguishable from a clean one
# (measured — see the gate's header). Its negative is the original defect, planted back
# into App.tsx and confirmed red before this landed.
log "gate: mint-path-entropy — no identity/command mint draws from Math.random (must pass)"
capture mint-path-entropy pass node scripts/gates/mint-path-entropy.mjs

# ═══ RELEASES STAY SAFE — the release chain, its guard, the publish rule, the daily watch ═══
# Ported from Boutik+: actions pinned, no npx beyond the named exact one,
# permissions declared, no secret pasted into a script, every service release
# starts with its guard. Each negative fixture breaks ONE rule and is scanned
# alone, so every rule is shown failing by itself.
log "gate: deploy-chain-locked — the repo's workflows (must pass)"
capture deploy-chain-locked-positive pass node scripts/gates/deploy-chain-locked.mjs
capture rollback-decision pass node --test 'scripts/rollback/*.test.mjs'

log "gate: deploy-chain-locked — POSITIVE FIXTURE (a legal deploy workflow, must pass)"
capture deploy-chain-locked-legal pass node scripts/gates/deploy-chain-locked.mjs gates/fixtures/deploy-chain-legal.yml

for fx in gates/fixtures/negative/deploy-chain/*.yml; do
  n="$(basename "$fx" .yml)"
  log "gate: deploy-chain-locked — NEGATIVE FIXTURE ALONE ($n, must fail)"
  capture "deploy-chain-locked-negative-$n" fail node scripts/gates/deploy-chain-locked.mjs "$fx"
done

# The release rules: a service release starts with its guard and waits in
# `production`; an app publish follows a green ci on main and never cancels;
# the rollback only rolls back; the board runs daily. One legal folder, and
# one negative folder per rule, each breaking that rule alone.
log "gate: deploy-chain-locked — POSITIVE FIXTURE (a legal set of release workflows, must pass)"
capture release-chain-legal pass node scripts/gates/deploy-chain-locked.mjs gates/fixtures/release-chain-legal

for fx in gates/fixtures/negative/release-chain/*/; do
  n="$(basename "$fx")"
  log "gate: deploy-chain-locked — NEGATIVE RELEASE FIXTURE ALONE ($n, must fail)"
  capture "release-chain-negative-$n" fail node scripts/gates/deploy-chain-locked.mjs "$fx"
done

# The guard, the publish decision and the watch run only on GitHub; each proof
# drives the REAL script against a local repository and local stand-ins.
log "gate: release-guard — proof of the first step of every service release (must pass)"
capture release-guard-proof pass node scripts/gates/release-guard-proof.mjs

log "gate: publish-decision — proof of the first step of every app publish (must pass)"
capture publish-decision-proof pass node scripts/gates/publish-decision-proof.mjs

log "gate: live-watch — proof of the « live runs main » watch, three times a day (must pass)"
capture live-watch-proof pass node scripts/gates/live-watch-proof.mjs

log "gate: watch-age — proof of the « last passed » line each watch prints first (must pass)"
capture watch-age-proof pass node scripts/gates/watch-age-proof.mjs

log "gate: public logs — the sandbox confirm tool prints no order id, key or amount (must pass)"
capture sandbox-confirm-log-proof pass node scripts/gates/sandbox-confirm-log-proof.mjs

# The sandbox tool's key leaves with the sandbox: no provider but the sandbox
# may be built while the tool's key, its workflow or the 'sandbox' line
# remains. The real tree, a legal tree after the switch, a tree the gate
# cannot see into, and one negative folder per way of breaking the rule.
log "gate: sandbox-key-beside-real-provider — the real tree (must pass)"
capture sandbox-key-beside-real-provider pass node scripts/gates/sandbox-key-beside-real-provider.mjs

log "gate: sandbox-key-beside-real-provider — POSITIVE FIXTURE (after the switch, nothing of the tool left, must pass)"
capture sandbox-key-legal pass node scripts/gates/sandbox-key-beside-real-provider.mjs gates/fixtures/sandbox-key-legal

log "gate: sandbox-key-beside-real-provider — BLIND FIXTURE (no provider in sight, must exit 2)"
capture sandbox-key-blind 2 node scripts/gates/sandbox-key-beside-real-provider.mjs gates/fixtures/sandbox-key-blind

for fx in gates/fixtures/negative/sandbox-key/*/; do
  n="$(basename "$fx")"
  log "gate: sandbox-key-beside-real-provider — NEGATIVE FIXTURE ALONE ($n, must fail)"
  capture "sandbox-key-negative-$n" fail node scripts/gates/sandbox-key-beside-real-provider.mjs "$fx"
done

# LIBRARY WARNINGS (founder's card 2026-12-03, « What runs on the servers ») —
# the libraries the services and the shared packages run carry no published
# security warning. The same file as canon's. It asks the registry live, and
# fails closed when no report comes back. The reseller app's and the buyer site's build tools and the test tools are out\n# of this scope; their count is printed on every run.
LW=gates/fixtures/library-warnings
log "gate: library warnings — the services' and shared packages' libraries, asked live (must pass)"
capture library-warnings-positive pass node scripts/gates/library-warnings.mjs --scope . --scope services/ --scope packages/
log "gate: library warnings — NEGATIVE, live: a workspace holding a release with published warnings (must fail)"
capture library-warnings-negative-live fail node scripts/gates/library-warnings.mjs --dir "$LW/atelier" --scope .
log "gate: library warnings — NEGATIVE, live: only a lowest-level warning, with the machine set to ask for serious ones only (must fail)"
capture library-warnings-negative-live-low fail env npm_config_audit_level=critical node scripts/gates/library-warnings.mjs --dir "$LW/atelier-faible" --scope .
log "gate: library warnings — NEGATIVE, saved reports: a warning under a package, under the root (must fail)"
capture library-warnings-negative-package fail node scripts/gates/library-warnings.mjs --report "$LW/dans-le-perimetre.json" --scope . --scope services/ --scope packages/
capture library-warnings-negative-root fail node scripts/gates/library-warnings.mjs --report "$LW/racine.json" --scope . --scope services/ --scope packages/
log "gate: library warnings — NEGATIVE: a warning that names no path is counted, never set aside (must fail)"
capture library-warnings-negative-no-path fail node scripts/gates/library-warnings.mjs --report "$LW/sans-chemin.json" --scope . --scope services/ --scope packages/
log "gate: library warnings — NEGATIVE: no report, or an answer that is not a report, is a red, never « nothing found » (must exit 2: the check could not run)"
capture library-warnings-negative-no-report 2 node scripts/gates/library-warnings.mjs --report "$LW/pas-un-rapport.json" --scope . --scope services/ --scope packages/
capture library-warnings-negative-list-report 2 node scripts/gates/library-warnings.mjs --report "$LW/rapport-liste.json" --scope . --scope services/ --scope packages/
capture library-warnings-negative-missing-report 2 node scripts/gates/library-warnings.mjs --report "$LW/absent.json" --scope . --scope services/ --scope packages/
log "gate: library warnings — CONTROL: a warning only under an app's build tools is out of scope (must pass)"
capture library-warnings-out-of-scope pass node scripts/gates/library-warnings.mjs --report "$LW/hors-perimetre.json" --scope . --scope services/ --scope packages/


if [ $FAILED -ne 0 ]; then
  echo ""
  echo "ONE OR MORE GATES FAILED"
  exit 1
fi
echo ""
echo "ALL GATES GREEN (positives passed; every negative fixture failed as required)"
