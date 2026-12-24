# COMPAT — a shop written by an OLD build must read under the NEW one

Born from the 2026-08-13 incident. The live storefront lost its en-têtes,
cover and articles after a deploy batch; the suspected mechanism — a canon
repin tightening a schema the service parses stored shops with — was
FALSIFIED with exactly this protocol, which exonerated the code and pointed
at the real cause (a Pages publish cancelled mid-flight).

The protocol simulates what production actually experiences on every deploy:
durable storage written by YESTERDAY'S worker, read by TODAY'S.

    # 1. at the OLD commit (what production currently runs). A commit older than
    #    2026-12-24 holds scripts that write nothing (see below): copy this
    #    commit's scripts/compat over them first.
    pnpm install && pnpm exec turbo run build --filter='{./services/storefront-service}...'
    (cd services/storefront-service && pnpm bundle:worker && pnpm bundle:worker:listing && pnpm bundle:worker:combined)
    node scripts/compat/seed-old.mjs /tmp/compat-persist

    # 2. at the NEW commit (what you are about to deploy):
    pnpm install && rebuild as above
    node scripts/compat/read-new.mjs /tmp/compat-persist

`read-new.mjs` must show the SAME headerStyle, cover, curatedItems and a
successful publish. Run it before any deploy that moves the canon pin
(`pnpm-workspace.yaml` overrides — the real pin) or touches
`services/storefront-service/src|worker`.

Not in CI on purpose: it needs two builds of two different commits, which CI
cannot express cheaply. It is a pre-deploy gate for the operator — and the
operator is the CTO agent, which is bound to run it by the JOURNAL's
2026-08-13 incident entry.

A step that is refused ends the run with an error, on both sides and for the
final price request too. Until 2026-12-24 the scripts gave her shop and her
listing invented ids; the service accepts only her own numbers, so every write
was refused and the run still ended on « DONE ».
`services/storefront-service/test/compat-protocole.test.ts` now runs both
scripts on the current build at every check, so they cannot fall behind it again.

## ACCES-ARME-2 (2026-09-05) — the protocol rides a SESSION, not a key

The shared write key is retired on the Worker: a storefront write is a seated
reseller's session or 401. `seed-old.mjs` therefore seats one on the real doors
(signup → the founder mints on key C → admission), writes the shop AS HER, and
saves her seat in `<persist>/seance.json` beside the durable storage; the account
book lives in that same storage, so `read-new.mjs` loads the seat and acts as her
on the NEW build. Without that file there is no shop to read, and it says so.
