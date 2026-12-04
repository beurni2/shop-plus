# Rolling back Shop+

This page says how to put a live part of Shop+ back to how it was before a release, in plain words. Read it before you need it.

**The one rule first.** A rollback puts back the *code*, and with it the service's *keys* as they were in that version. It never puts back *data*: orders, custody records, accounts and photos stay as they are now. If a release wrote bad data, a rollback does not undo it.

---

## 1. A live service (Cloudflare Worker): `storefront-service`

Cloudflare keeps the last 100 versions of each service. Rolling back points the service at one of them again. Nothing is rebuilt and nothing is uploaded.

### The easy road: the « rollback » workflow

1. On GitHub, open **Actions → rollback → Run workflow**, on the branch **main**.
2. Pick the **service**. Leave **rollback** unticked the first time: the run only lists the newest versions (date and version id) and reads what runs live now. Nothing changes.
3. Run it again with **rollback** ticked:
   - leave **version** empty to go back to the version before the current one, or
   - paste a version id from the list to go back to that one.
4. You approve the run (it waits for you, like every release). It then reads the service's health page for one minute and prints the live release before and after, with the time it took.

### The other road: the Cloudflare dashboard

Cloudflare dashboard → **Workers & Pages** → the service → **Deployments** → **Version history** → on the older version, **Deploy**. Then open the service's `/health` page and check the `release` it names.

### The keys go back too

Each version of a service carries its own keys (its secrets). Going back to an older version puts back the key values that version had. If a key was changed since, Cloudflare first asks to confirm; the workflow cannot answer, so the answer is « yes » and the rollback goes ahead with the older keys. The dashboard asks you the same question.

So after a rollback, read the run's yellow warnings: each one names a key that went back (the name only, never the value) and says how to write today's value again:

- `SERA_INTAKE_SECRET`, `SHOP_ARM_SECRET`: run **storefront-deploy** on `main` (it writes both on every run).
- `PAYMENT_WEBHOOK_SECRET`: run **payment-webhook-secret** on `main`.
- `STOREFRONT_WRITE_SECRET` (the retired key, if it comes back): run **storefront-deploy** on `main`, which deletes it again.
- `RESTAURATION_CLE` (the key of a rewind run, if a version that held it comes back): remove it from the Cloudflare dashboard → **Workers & Pages** → `storefront-service` → **Settings** → **Variables and Secrets**. No workflow puts it back or removes it for you.

Every rollback run, a list-only run included, ends by reading the key names of the versions that are live. While `RESTAURATION_CLE` is on one of them, the run turns red with « Rewind key still on this service ». It never removes the key itself, because a rewind run may be going on: check that none is, then remove it from the dashboard (RESTAURATION.md, « If the key stayed »).

Until that is done, whatever relies on that key (another service, the console, a phone) can be refused.

### When Cloudflare refuses

Cloudflare will not roll back across a change to the service's stored objects (a Durable Object class added, renamed or deleted, or a migration), or to a version whose links to other parts (bindings) were since removed. Then there is no way back, only forward: undo the change on `main` (a revert, reviewed like any change), let the checks go green, and release again.

### Afterwards

The daily **live-watch** goes red while a service runs an older version than `main`. That is correct: it means a release is owed. It turns green again once the fix is released from `main`.

## 2. The buyer site (Cloudflare Pages)

Cloudflare dashboard → **Workers & Pages** → the Pages project `shop-plus` → **Deployments** → on an earlier production deployment, **⋯ → Rollback to this deployment**. It is live again within a minute at https://shop-plus.pages.dev. Nothing is rebuilt.

The old buyer-site address on GitHub Pages only forwards to the new one. If the forwarding page itself is wrong, run the « pwa-preview » workflow again from main; it republishes both.

## 3. The reseller app (Expo « preview » channel)

Phones fetch the newest update published on the channel. To put an earlier one back: expo.dev → the project → **Updates** → branch **preview** → the earlier update → **Republish**. From a terminal the same is `eas update:republish --group <update group id>`. Phones take it the next time the app opens. An update that changed the app's native part cannot be republished over a newer native build.

---

*Why this page exists:* a release now goes out only from a commit whose checks passed, and only after the founder approves it. This page is the other half: how to go back when a release that passed still turns out wrong.
