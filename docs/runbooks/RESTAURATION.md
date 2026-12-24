# Bringing a Shop+ book back to an earlier moment (restauration)

This page says how to put ONE of the storefront service's books back to how it was at an earlier moment, in plain words. Read it before you need it.

**The one rule first.** A rewind is for a disaster that damaged a whole book: a bad release that wrote nonsense into it, a book that will not open. It is never the way to change or undo one record. « Ops never edits the ledger » still stands for every single record: a wrong order, a wrong price or a wrong sale is put right by the rules that made it, never by going back in time. Each run is your tap (it waits for your approval) and leaves its record twice: in the run's own history on GitHub, and in the service's log. There, every call the run makes to the door writes one line: the calls that wait for the key, then `regarder`, `restaurer`, `redemarrer` and the reads after a restart. Each line says the answer and, when the call reached a book, which book, which act and the object's fingerprint (section 6); never the object's name, never the key.

**Practise first, and start every real run with `regarder`.** The practice run on a copy belongs to the platform repository (its RESTAURATION runbook). On the real Worker, the safe first step is always the action **regarder**: it only reads, and changes no data. Like every run, it puts its key on the service and takes it off, each making a new version that can restart the book, so while a rewind is waiting, a `regarder` run can make it happen.

- **Trigger:** a whole book of the storefront service is damaged and no forward fix can repair it.
- **Owner:** the founder, alone. Nobody else approves a run.
- **Version:** see the end of this page.

---

## 1. What a rewind does, in plain words

Cloudflare keeps 30 days of history for each of the service's stored objects. A rewind puts ONE object back exactly as it was at a moment you choose, inside those 30 days.

- **It forgets everything that one object wrote after that moment.** That includes money the payment provider confirmed after it: the payment really happened, and the book no longer says so. No check in the apps can find such a payment today: only the payment provider's own record shows it (section 4). It writes no money record, no custody fact and no event of its own.
- **One object at a time.** Each run touches one object of one book. Every other object keeps what it has now. That is the limit today: if many orders are damaged, it is one run for each, one after another. A run takes a few minutes once you approve it, and never more than 20 minutes. Count the objects before you start, so you know how long it will take.
- **30 days, no more.** A moment older than 30 days is refused before anything is touched.
- **A local run cannot rewind.** On a laptop or in the tests the storage has no history, so the door answers `501 restauration_indisponible`. That answer is honest: nothing happened.
- **It can be undone.** Every rewind prints a bookmark called `retour`, « the moment just before this rewind ». Rewinding to `retour` undoes it.

## 2. Which books, and what their objects are called

The run asks for a **classe** (the book's binding name) and a **nom** (one object's name in that book). The name is masked in the run's log. Type only a name in one of the shapes this table lists, never anything else (never a phone number, never a person's name).

| classe | what it holds | its objects are named |
| --- | --- | --- |
| `STOREFRONT` | each reseller's shop | `sf-` and four digits (for example `sf-0042`); `slug:` followed by the shop's link name (the part after `/s/` in her link); `index` (the list of shops) |
| `LISTING` | the products in the shops | the listing's own id (`lst-…`); `pid:` with the shop and the product |
| `CHECKOUT` | each frozen quote; the stop button for new orders | `quote-` and an id; `key:` and the buyer's request key; `arret-commandes` (that button, one for everybody: press it, never rewind it) |
| `ORDER` | each order | `ord-quote-` and the quote's id |
| `DISPATCH` | the list of orders the console reads | `dispatch-orders` (one for everybody) |
| `RESELLER` | the resellers' sales feed | `reseller-feed` (one for everybody) |
| `ATTRIBUTION_LOCK` | who gets the credit for each order | `ord-quote-` and the quote's id |
| `DLQ` | the payment messages put aside | `dlq` (one for everybody) |
| `PAYMENT_GROUP` | each grouped payment | `grp-` and 40 letters and digits |

**Four books are never rewound (batch 9).** The run cannot even name them:

- `LADDER`: each object is named by a buyer's phone number, and a phone number is never typed into a run.
- `WISHLIST`: each object is named by the list's secret link, and a list holds a phone number and an address.
- `COMPTES` and `COMPTES_CLIENTES` (the resellers' and the buyers' accounts): a rewind would bring back erased accounts and ended sessions. Accounts are never rewound.

## 3. Step by step

On GitHub, open **Actions → restauration → Run workflow**, on the branch **main**. Each run waits for your approval. Never use GitHub's « Re-run » on a `restaurer` run: it would ask for the same rewind again. The run refuses it and touches nothing; start a new run instead.

1. **Read the moment.** Run it with **action** `regarder`, the **classe**, the **nom**, and **instant** set to the moment you want, written in UTC like `2026-11-27T08:00:00Z`. The run prints two bookmarks: `maintenant` (the book now) and `aInstant` (the book at that moment). Write both down.
2. **Rewind.** Run it again with **action** `restaurer`, the same **classe** and **nom**, and **marque** set to the `aInstant` you wrote down. The run:
   - rewinds the object and prints `retour` with the sentence « to undo, run this again with action restaurer and marque … ». **Write `retour` down before anything else;**
   - restarts the object, so the rewind happens now;
   - reads the book again and prints its new `maintenant`.
3. **Check.** Look at what the book serves now (the shop's page, the order's tracking page, the console). For an order, a quote or a grouped payment, compare it with the payment provider's record you noted before the rewind (section 4).
4. **Undo, if needed.** Run it with **action** `restaurer` and **marque** set to the `retour` from step 2. That puts the object back as it was just before the rewind.

**`redemarrer` alone** restarts one object and changes no data. Use it when a rewind printed `retour` but its restart failed (see section 5).

## 4. Before you rewind, know what comes back

- **The neighbours keep their later facts.** Only the one object goes back. An order rewound to yesterday still sits beside today's quote, today's attribution lock, today's sales feed and today's console list. Each of them still says what happened after the moment.
- **A quote is frozen.** A quote's prices are fixed when it is made and never change afterwards, so rewinding a quote never changes a price. It can only bring back the quote's earlier state. Rewound to before the quote was made, it leaves the order pointing at a quote that is no longer there.
- **Money books: note the provider's record first.** Before you rewind an `ORDER`, a `CHECKOUT` or a `PAYMENT_GROUP` object, open the payment provider's own record of that order and write down what it says: paid or not, the amount, the date and its reference. Rewound to before the buyer paid, the object can show her « not paid » and offer to pay again, although the provider has her money. An object may also send again messages it had already sent. After the rewind, no check in the apps can find a payment the book forgot, until real provider records feed the reconciliation. Your note is the record: compare the book with it at once. Note its refunds too: every refund the provider made for that order, with its amount and reference. Rewound to before a refund was recorded, the order can ask the provider for the same refund again, under a new key, and the provider would pay it twice. Compare the refunds first.
- **The attribution lock: the first one wins.** The first reseller to lock an order gets its credit, and nobody can take it after that. Rewinding a lock to before its first claim erases it, and the next claim then wins, whoever makes it.
- **Restarting a shared object pauses everybody.** `index`, `dispatch-orders`, `reseller-feed` and `dlq` are each ONE object for everybody. Restarting one cuts every call in flight to it at that second (a reseller's sales page, the console's list, a payment message). The next calls wait for it to start again.
- **Each run makes two new versions of the Worker.** Putting the run's key on the Worker makes a version, and deleting it makes another, so the rollback list shows two new versions per run. The version between them holds the run's key. Like a release, a new version can restart every book: a call in flight at that moment is cut, and a rewind that is set but still waiting happens then.
- **After a rewind run, a rollback always names its version.** Paste the version id of the release you want (from the rollback list). Left empty, a rollback goes to the version before the current one, which is the run's key-holding version: the same code, with the run's key back on the Worker, because keys go back with the version (ROLLBACK.md). If it ever happens, only the dashboard can remove the key (see « If the key stayed » below).
- **Never during a release.** The rewind waits in the same queue as every release (**storefront-deploy**), the **rollback** and the key change (**payment-webhook-secret**), so none of them runs while another one changes the Worker. One run per service at a time. A waiting run replaced by a newer one shows « cancelled »: start it again.
- **It opens on main's newest commit, once ci's own run on it is green.** The rewind runs only from the newest commit of `main`, and only once the ci run that started when that commit reached `main` is green. A red daily board on that same commit does not stop it: a rewind is for the day something else is red.
- **A bad release and a damaged book: roll back, release the fix, then rewind.** First roll back the bad release so it stops writing. Then release the fix from main. Only then rewind. While a rolled-back version is live, Cloudflare refuses any change to the Worker's keys, so a run can neither put its key on nor take it off (it stops at « The key could not be put »). Never release the bad version again just to get the key on.

## 5. When something goes wrong

- **« The door still answers 401 after 90 s »**: the run's key never reached the Worker, or the live Worker is a release from before the door (it answers 401 there too). Nothing was changed. If the live Worker is older than the door, release it from main first; then run it again.
- **« The key could not be put »**: Cloudflare refused to put the run's key on the Worker, so nothing was changed. It does that while a rolled-back version is live: release the fix from main first, then run again.
- **`400`** with `champ_invalide` or `champ_inconnu`: the field it names is wrong (a moment not in UTC, older than 30 days or in the future; a bookmark not in its shape; a book the door does not reach). Nothing was touched.
- **`501 restauration_indisponible`**: the storage refused to read the moment or to rewind. Nothing was changed.
- **`503 classe_indisponible`**: this version of the Worker does not have that book.
- During a restore (action restaurer), two answers say « Nothing was set », with their reason: `501 restauration_indisponible` and `503 classe_indisponible`. Every other failed answer, or no answer at all, says « The rewind may be set », because the run cannot tell. Follow its cancel step: the cancel brings the object back to that bookmark, so anything it wrote since is forgotten and must be recorded again.
- **« The rewind may be set »**: the rewind was asked but its answer was lost, so the object may have set it anyway. Cancel it: run again with **action** `restaurer` and **marque** set to the `maintenant` printed just before (« this book just before the rewind »). That one run also restarts the object.
- **« The rewind is set but no undo bookmark came back »**: the rewind was set, but no `retour` came back, so the run did not restart the object. Cancel it: run again with **action** `restaurer` and **marque** set to the `maintenant` printed just before.
- **`503 redemarrage_non_confirme`**: the door asked the object to restart, but it could not confirm that it did. A rewind that is set happens at the book's next start, whatever causes it. Run **`regarder`** to see whether its bookmark `maintenant` has moved.
- **« Rewind still waiting »** (« the book has not restarted », with its bookmark): the restart was asked, but the book's bookmark after it is still the one from just before the rewind. The rewind is set and happens at the object's next start. Run **`redemarrer`** to make it happen now, or cancel it with **`restaurer`** and the `retour` the run printed. It is the door's answer to the restart that confirms it. A moved bookmark is only a second look, not proof, on a book that is being written to at that moment.
- **`restaurer` printed `retour`, but the restart failed**: the rewind is set, but it only happens at the object's next restart, which could be any time. Run **`redemarrer`** alone on the same object at once, so it happens now, then **`regarder`** to read the new `maintenant`. Keep `retour`: it still undoes the rewind. The run's own last step may already have been that restart: taking its key off makes a new version, and a new version can restart every book.

### If the key stayed

The last step runs whatever happened. It reads the Worker's list of keys, deletes the run's key if the list holds it, then reads the list again. If the key is still there, the run turns red with « Clé encore posée ». If a list cannot be read, the run turns red with « Liste des clés illisible »: the key may still be there. Either way, check the Worker and remove the key at once, in either of two ways:

- Cloudflare dashboard → **Workers & Pages** → `storefront-service` → **Settings** → **Variables and Secrets** → `RESTAURATION_CLE` → delete; or
- run this workflow again with **action** `regarder`. Its last step deletes the key again, but only if that run gets past the release guard and the check of its inputs, and its last step says « RESTAURATION_CLE is not on the Worker ». If it does not say so, use the dashboard.

After a rollback onto the run's key-holding version, only the dashboard removes the key: while a rolled-back version is live, a run can neither put nor take off a key.

Every **storefront-deploy**, **rollback** and **payment-webhook-secret** run also ends by reading the key names of the versions that are live, whatever happened before. Not the latest upload: after a rollback the version that answers is an older one. While `RESTAURATION_CLE` is on one of them, that run turns red with « Rewind key still on this service ». It never removes the key itself, because a rewind run may be going on at that moment. Check that no rewind run is in progress, then remove the key from the dashboard as above. If the list cannot be read, or the run stopped before its tools were installed, it shows the yellow warning « Rewind key not checked » and stays green: look at the Worker's keys by hand in the dashboard.

A run that stopped before its tools were installed (the release guard refused it, for example) never put a key on the Worker. Its last step says so and stays green; the earlier red step says why the run stopped.

## 6. Was this order rewound?

Every run prints, for the object it touched, one line « empreinte (this object's fingerprint): » followed by 64 letters and digits. It writes the same line, with the act and its bookmarks, on the run's summary page. The fingerprint stands for the book and the name together; the name itself is never written. The service makes it with its own fingerprint key, `RESTAURATION_EMPREINTE`, which no run and no page ever shows. So nobody can work out a fingerprint from a name, not even by trying every shop number: only a run on the service gives it.

**Put the fingerprint key on the service once.** Cloudflare dashboard → **Workers & Pages** → `storefront-service` → **Settings** → **Variables and Secrets** → **Add** → type **Secret**, name `RESTAURATION_EMPREINTE`, and as its value a long random text of at least 32 letters and digits that you keep nowhere else. Save. You never need to type it again. Keep it for good: if it is changed or deleted, every fingerprint changes or stops, and a run made before the change can no longer be matched to one made after it. Until the key is there, runs still act, but print « No fingerprint ».

To find out whether one object was ever rewound:

1. Run this workflow with **action** `regarder`, its **classe** and its **nom**. It changes no data, but like every run it makes two new versions of the service, and a new version can set off a rewind that is waiting (see the top of this page). Copy the fingerprint it prints.
2. Open **Actions → restauration** and look at the summary page of each past run whose act was `restaurer`. If one shows the same fingerprint, that run rewound this object, and its summary shows the bookmarks it used.
3. A summary with the fingerprint and no `retour` line is not enough on its own, because a run refused before it acted looks the same as one whose answer was lost. Open that run's log. If it ended « The rewind may be set » or « The rewind is set but no undo bookmark came back », count the rewind as set, unless a later run cancelled it.

A run's summary page is kept only as long as GitHub keeps the run (the repository's retention setting). So a fingerprint found in no summary means only that no run kept in that window rewound the object.

A run that says « No fingerprint » talked to a service with no fingerprint key yet, or to a release from before fingerprints: it went on with its act, but it cannot be found this way later.

Runs made before the fingerprint key existed printed another kind of fingerprint: the plain SHA-256 of the class and the name joined by a colon (« classe:nom »). It never matches a fingerprint printed now. To look for an object in those older summaries, make that value on your own computer, for example `printf '%s' 'classe:nom' | sha256sum` with the object's own class and name, and compare it instead.

## 7. After Séra's book of an order was rewound

Séra can bring one of its own books back to an earlier moment too. Its book then forgets what Shop+ told it after that moment (that the order is paid, her code, her payment at the door), and Shop+ does not send those facts again by itself, because it already sent them.

Open the order in your Boutik+ console and press **« Renvoyer à Séra »**. Shop+ sends Séra again every fact Séra had taken for that order, each exactly as it was first sent. Where Séra still has a fact, it answers as it did the first time and nothing changes there. On a refused order, « Renvoyer à Séra » sends the funded fact again and then the cancellation. On a course refused after custody took her code, it sends everything again, her code included. On a lost parcel it does nothing.

If that cannot be done, undo Séra's rewind with its own `retour` bookmark (Séra's RESTAURATION runbook).

---

**Version:** 2, 2026-12-03 (RESTAURATION-TRACE-2, batch 18). Version 1, 2026-11-28 (RESTAURATION-1, batch 9). The workflow is `.github/workflows/restauration.yml`; the door is `POST /ops/restauration` on `storefront-service`.
