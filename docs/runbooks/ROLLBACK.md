# Rolling back Shop+

This page says how to put a live part of Shop+ back to how it was before a release, in plain words. Read it before you need it.

**The one rule first.** A rollback puts back the *code*, and with it the service's *keys* as they were in that version. It never puts back *data*: orders, custody records, accounts and photos stay as they are now. If a release wrote bad data, a rollback does not undo it.

---

## 1. A live service (Cloudflare Worker): `storefront-service`

Cloudflare keeps older versions of each service. Rolling back points the service at one of them again. Nothing is rebuilt and nothing is uploaded. A release is one code upload plus the key changes that follow it; the rollback always goes to the **last** version of a release, so its keys come back as that release left them.

### The floor: how far back is safe

Each service has a **floor**: the oldest release that reads everything the service may have stored without misreading it. It is written in `docs/runbooks/rollback-floors.json`, and the rollback checks it before anything changes.

- **`storefront-service`: storefront-deploy 149** (commit `2a73b1a`). From batch 23, Boutik+ closes the older road for voice notes. Storefront-deploy 149 is the first release that sends them by the private road, so below it a voice note sent with an order would not be kept (the order itself still goes through).

The rollback goes **never below the floor**. The floor only goes up, and **only the founder raises it**: raising it means editing that file, which he approves like any change.

**What pauses at the floor.** Going back to storefront-deploy 149 never breaks what is stored (if it did, the floor would be wrong). Some newer work simply waits until the service moves forward again:

- After each release, the service walks its orders once to set the date each buyer's address is erased; an older release does not walk again. The walk remembers only the commit its release was built from. So the orders the older release handled get their date only from a release built from a newer commit of `main`: running storefront-deploy again on the same commit does not walk again.
- The founder's « Signaler » on his console goes back to its older rules: it no longer waits for the rider to record that the buyer refused, it no longer counts one package as one refusal, and a refusal cannot be taken back (the console's rows no longer say which orders it may be done for).
- A refusal the founder took back: if « Signaler » is pressed again on that same order, an older release answers with the refusal as it first stood. It records nothing new, and what the buyer may do stays as the take-back left it.
- A buyer's number written another way (with or without the 0, or with 226 in front) is found only as it was typed: her refusals and her account kept under another way of writing it are not seen. An account she opens while the older release runs, typing her number another way, stays a second account once the service moves forward: nothing joins the two.
- A parcel lost on the road: Shop+ does not tell Boutik+ yet. A note already waiting is kept, and goes out once the service moves forward again, the next time that order is worked on. A parcel lost while the older release runs gets no note.
- **The stop button for new orders does not hold.** An older release does not read it: new orders start again as soon as that release is live, even while the button says stopped, and the console cannot reach the button. What it said is kept, and counts again once the service moves forward. The command-line stop (`CHECKOUT_KILL`) is no way around it: a rollback puts back the older version's keys. If new orders must stay stopped, do not roll back: fix forward.
- A seller who forgot her password: an older release has no way back in for her, and her app says it cannot reach the service. A code the founder already gave her is kept, and works once the service moves forward if its 24 hours are not over. If she changes her password herself while the older release runs, that code is not ended with it, as it would be on this release: it still works, once, until its 24 hours are over.
- A gift list closed while one of its gifts is still on its way: its voice recording is erased later, once no order holds it, by the list's own alarm (DONNEES-ACHETEUSE.md, section 2). An older release has no way to run that alarm: when it comes due, nothing is erased, and nothing sets it again once the service moves forward. A list closed while the older release runs asks nothing of media: its recording stays there, and nothing asks for it once the service moves forward. The same goes for the recording a friend makes for her own directions on a list without an address: if her order is made, or her details are erased, while the older release runs, it is taken for the list's and stays.
- A gift a friend paid for after the buyer had taken that wish off her list: if the payment is refunded while the older release runs, the wish stays on her list as one of her own, as it did before batch 24.
- Reseller accounts nobody admitted (from batch 25). This release stores five new things in the reseller accounts book. An older release leaves all five as they are, and uses none of them:
  - the date each account still waiting for its code is erased (`effaceApres`, on her account). An older release keeps it when it changes her account, but erases nobody;
  - the list of those dates in time order (the `attente:` keys). Nothing reads it while the older release runs;
  - the count of sign-ups each day (the `inscriptions:` keys). The hundred-a-day limit does not hold while the older release runs. Its sign-ups are not counted, so on the day the service moves forward a few more than a hundred can get in;
  - where the book stopped giving a date to accounts from before batch 25 (the `attente-curseur` key);
  - the book's alarm, which erases on the day. An older release has no way to run it: when it comes due, nothing is erased.
  Once the service moves forward, the next sign-up or code sets the alarm again, and accounts whose date passed meanwhile are erased then, fifty at a time. An account that signed up while the older release ran gets its date later, thirty days from the day the book reaches it.
  **A code given while the older release runs keeps the old erase date.** The older release does not write down when it gave a code (her account keeps her sign-up time, never a code's time), so this release cannot tell. Once the service moves forward, that account can be erased on its first date: thirty days after her sign-up or her code before, even though she was just given a code. To keep her, give her a new code once the service has moved forward. Her date then moves to thirty days from that day, and the new code replaces the one she has. If her first date has already passed, give her that code first: any other sign-up or code, or the alarm, would erase her before it.

### The easy road: the « rollback » workflow

1. On GitHub, open **Actions → rollback → Run workflow**, on the branch **main**.
2. Pick the **service**. Leave **rollback** unticked the first time: the run lists the releases Cloudflare still holds (name, the version to use, date), marks the one **live now** and those **below the floor**, and reads what runs live now. It also checks that the key finds its one Cloudflare account, and says « account found: yes » (or why not, without ever printing the account). Nothing changes. Do this once after each release: it proves the key works before a real rollback needs it.
3. Run it again with **rollback** ticked and **version** set to the version of the release you want, copied from the list. An empty version is refused.
4. Before anything changes, the run checks that version: a release of `main`, at or above the floor, not the release already live, and the last version of its release. If not, it says why in plain words and changes nothing.
5. You approve the run (it waits for you, like every release). It switches the service to that version, then reads the service's health page for one minute and prints the live release before and after.

The rollback reaches only the newest ten versions Cloudflare lists; an older one is refused. That is about the last three releases.

One run per service at a time. A waiting run replaced by a newer one shows « cancelled »: start it again. The rollback, every release, the data rewind and the key change of the same service wait in one queue, so none of them changes the service while another one does.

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

Cloudflare dashboard → **Workers & Pages** → the Pages project `shop-plus` → **Deployments** → on an earlier production deployment, **⋯ → Rollback to this deployment**. It is live again within a minute at https://shop-plus.pages.dev. Nothing is rebuilt. The site's one function (a shop's name and photo under a link shared in a chat) is part of the deployment: it goes back with the pages. The deployments of the branch `controle` are the rehearsal copies each publish checks first, never the site: do not roll back to one.

The old buyer-site address on GitHub Pages only forwards to the new one. If the forwarding page itself is wrong, run the « pwa-preview » workflow again from main; it republishes both.

## 3. The reseller app (Expo « preview » channel)

Phones fetch the newest update published on the channel. To put an earlier one back: expo.dev → the project → **Updates** → branch **preview** → the earlier update → **Republish**. From a terminal the same is `eas update:republish --group <update group id>`. Phones take it the next time the app opens. An update that changed the app's native part cannot be republished over a newer native build.

---

*Why this page exists:* a release now goes out only from a commit whose checks passed, and only after the founder approves it. This page is the other half: how to go back when a release that passed still turns out wrong.
