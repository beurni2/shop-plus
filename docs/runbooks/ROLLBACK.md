# Rolling back Shop+

This page says how to put a live part of Shop+ back to how it was before a release, in plain words. Read it before you need it.

**The one rule first.** A rollback puts back the *code*, and with it the service's *keys* as they were in that version. It never puts back *data*: orders, custody records, accounts and photos stay as they are now. If a release wrote bad data, a rollback does not undo it.

---

## 1. A live service (Cloudflare Worker): `storefront-service`

Cloudflare keeps older versions of each service. Rolling back points the service at one of them again. Nothing is rebuilt and nothing is uploaded. A release is one code upload plus the key changes that follow it; the rollback always goes to the **last** version of a release, so its keys come back as that release left them.

### The floor: how far back is safe

Each service has a **floor**: the oldest release that reads everything the service may have stored without misreading it. It is written in `docs/runbooks/rollback-floors.json`, and the rollback checks it before anything changes.

- **`storefront-service`: storefront-deploy 147** (commit `85ce216`). From this release the buyer's own phone number is fixed when she pays. Below it, a money rule would be judged on a number she can still change, and moving forward again could not undo that decision.

The rollback goes **never below the floor**. The floor only goes up, and **only the founder raises it**: raising it means editing that file, which he approves like any change.

**What pauses at the floor.** Going back to storefront-deploy 147 never breaks what is stored (if it did, the floor would be wrong). Some newer work simply waits until the service moves forward again:

- What storefront-deploy 148 added: for example, a gift held for a payment that came after its attempt ended is not offered again yet.
- A payment the provider accepted but never confirmed does not end by itself after the usual wait: the order stays « waiting for payment » and her items stay held.
- A basket payment the provider accepted, that a newer release then ended at the usual wait, can be read by 147 as a payment still open. Its address erase then waits until the service moves forward again. This is a pause, not a misreading.
- A basket paid at the door that the provider never answered is not asked again after the usual wait: her « Payer » keeps waiting for the provider.
- A door payment cut off while the provider was being asked is not watched, so it does not come up on « À vérifier » by itself.
- A phone number a buyer typed at the door for an order that was never created is not erased on its own clock. Once the service moves forward, such a number gets its erase date the next time a door payment is tried on that same price; a number never tried again keeps no erase date of its own.
- When a refusal at the door is recorded, its answer goes back to its older form.
- A voice note sent again on a payment retry is stored again, and the first recording is left without its erase date.
- Voice notes: storefront-deploy 147 and 148 send them by the older road, which needs the key `MEDIA_WRITE_KEY`. Keep that key on `storefront-service` until a later release closes that road; without it, a note sent after a rollback is not kept (the order still goes through).
- After each release, the service walks its orders once to set the date each buyer's address is erased; an older release does not walk again. The walk remembers only the commit its release was built from. So the orders the older release handled get their date only from a release built from a newer commit of `main`: running storefront-deploy again on the same commit does not walk again.
- The founder's « Signaler » on his console goes back to its older rules: it no longer waits for the rider to record that the buyer refused, it no longer counts one package as one refusal, and a refusal cannot be taken back (the console's rows no longer say which orders it may be done for).
- A refusal the founder took back: if « Signaler » is pressed again on that same order, an older release answers with the refusal as it first stood. It records nothing new, and what the buyer may do stays as the take-back left it.
- A buyer's number written another way (with or without the 0, or with 226 in front) is found only as it was typed: her refusals and her account kept under another way of writing it are not seen.
- A parcel lost on the road: Shop+ does not tell Boutik+ yet. A note already waiting is kept, and goes out once the service moves forward again, the next time that order is worked on. A parcel lost while the older release runs gets no note.

### The easy road: the « rollback » workflow

1. On GitHub, open **Actions → rollback → Run workflow**, on the branch **main**.
2. Pick the **service**. Leave **rollback** unticked the first time: the run lists the releases Cloudflare still holds (name, the version to use, date), marks the one **live now** and those **below the floor**, and reads what runs live now. It also checks that the key finds its one Cloudflare account, and says « account found: yes » (or why not, without ever printing the account). Nothing changes. Do this once after each release: it proves the key works before a real rollback needs it.
3. Run it again with **rollback** ticked and **version** set to the version of the release you want, copied from the list. An empty version is refused.
4. Before anything changes, the run checks that version: a release of `main`, at or above the floor, not the release already live, and the last version of its release. If not, it says why in plain words and changes nothing.
5. You approve the run (it waits for you, like every release). It switches the service to that version, then reads the service's health page for one minute and prints the live release before and after.

The rollback reaches only the newest ten versions Cloudflare lists; an older one is refused. That is about the last three releases.

### The keys go back too

Each version of a service carries its own keys (its secrets). Going back to an older version puts back the key values that version had. When a key was changed since, Cloudflare refuses the switch first.

- **`keys_go_back` unticked** (the default): nothing is changed. The run says: the keys changed since that version; going back would put back the keys that version had.
- **`keys_go_back` ticked**: the switch goes ahead and the keys go back to what that version had. Tick it only if you accept that.

After such a switch, read the run's yellow warnings. Each names a key (the name only, never the value):

- A key the older version holds: it now holds the value it had then. Today's value comes back **only by moving forward**: run **storefront-deploy** on `main`. If storefront-deploy writes that key (`SERA_INTAKE_SECRET`, `SHOP_ARM_SECRET`), that is all. If it does not, put the key again the way it was first set, only after that release. **Never put a key on the rolled-back code.**
- A key the older version does not have: it comes back only when the service moves forward.
- `RESTAURATION_CLE` (the key of a rewind run): never put it back. Remove it from the Cloudflare dashboard → **Workers & Pages** → `storefront-service` → **Settings** → **Variables and Secrets**. No workflow puts it back or removes it for you.

Every rollback run, a list-only run included, ends by reading the key names of the versions that are live. While `RESTAURATION_CLE` is on one of them, the run turns red with « Rewind key still on this service ». It never removes the key itself, because a rewind run may be going on: check that none is, then remove it from the dashboard (RESTAURATION.md, « If the key stayed »).

### The other road: the Cloudflare dashboard

Cloudflare dashboard → **Workers & Pages** → the service → **Deployments** → **Version history** → on the older version, **Deploy**. Then open the service's `/health` page and check the `release` it names. The dashboard does **not** check the floor: use it only when the workflow cannot run, and only for a release at or above the floor named here.

### When Cloudflare refuses

Cloudflare will not switch across a change to the service's stored objects (a Durable Object class added, renamed or deleted, or a migration), or to a version whose links to other parts (bindings) were since removed. Then there is no way back, only forward: undo the change on `main` (a revert, reviewed like any change), let the checks go green, and release again.

### Changes to what the service stores: the reader first

From now on, a change to what the service stores ships in **two releases, the reader first**: first a release that can read the new form (and still writes the old one), then the release that writes it. That way the release before is always able to read everything, and a rollback to it misreads nothing. Example: a new field in the stored price is refused whole by a release one step older, so every order priced since would refuse its payment confirmation and its delivery. A test stops the build when the stored price changes, pointing here.

### Afterwards

The daily **live-watch** goes red while a service runs an older version than `main`. That is correct: it means a release is owed. It turns green again once the fix is released from `main`.

## 2. The buyer site (Cloudflare Pages)

Cloudflare dashboard → **Workers & Pages** → the Pages project `shop-plus` → **Deployments** → on an earlier production deployment, **⋯ → Rollback to this deployment**. It is live again within a minute at https://shop-plus.pages.dev. Nothing is rebuilt.

The old buyer-site address on GitHub Pages only forwards to the new one. If the forwarding page itself is wrong, run the « pwa-preview » workflow again from main; it republishes both.

## 3. The reseller app (Expo « preview » channel)

Phones fetch the newest update published on the channel. To put an earlier one back: expo.dev → the project → **Updates** → branch **preview** → the earlier update → **Republish**. From a terminal the same is `eas update:republish --group <update group id>`. Phones take it the next time the app opens. An update that changed the app's native part cannot be republished over a newer native build.

---

*Why this page exists:* a release now goes out only from a commit whose checks passed, and only after the founder approves it. This page is the other half: how to go back when a release that passed still turns out wrong.
