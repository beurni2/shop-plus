# Bringing a Shop+ book back to an earlier moment (restauration)

This page says how to put ONE of the storefront service's books back to how it was at an earlier moment, in plain words. Read it before you need it.

**The one rule first.** A rewind is for a disaster that damaged a whole book: a bad release that wrote nonsense into it, a book that will not open. It is never the way to change or undo one record. « Ops never edits the ledger » still stands for every single record: a wrong order, a wrong price or a wrong sale is put right by the rules that made it, never by going back in time. Each run is your tap (it waits for your approval) and leaves its record twice: in the run's own history on GitHub, and in the service's log. There, every call the run makes to the door writes one line: the calls that wait for the key, then `regarder`, `restaurer`, `redemarrer` and the reads after a restart. Each line says the answer and, when the call reached a book, which book and which act; never the object's name, never the key.

**Practise first, and start every real run with `regarder`.** The practice run on a copy belongs to the platform repository (its RESTAURATION runbook). On the real Worker, the safe first step is always the action **regarder**: it only reads, and changes nothing.

- **Trigger:** a whole book of the storefront service is damaged and no forward fix can repair it.
- **Owner:** the founder, alone. Nobody else approves a run.
- **Version:** see the end of this page.

---

## 1. What a rewind does, in plain words

Cloudflare keeps 30 days of history for each of the service's stored objects. A rewind puts ONE object back exactly as it was at a moment you choose, inside those 30 days.

- **It forgets everything that one object wrote after that moment.** That includes money the payment provider confirmed after it: the payment really happened, the book no longer says so, and the reconciliation then shows the gap. It writes no money record, no custody fact and no event of its own.
- **One object at a time.** Each run touches one object of one book. Every other object keeps what it has now.
- **30 days, no more.** A moment older than 30 days is refused before anything is touched.
- **A local run cannot rewind.** On a laptop or in the tests the storage has no history, so the door answers `501 restauration_indisponible`. That answer is honest: nothing happened.
- **It can be undone.** Every rewind prints a bookmark called `retour`, « the moment just before this rewind ». Rewinding to `retour` undoes it.

## 2. Which books, and what their objects are called

The run asks for a **classe** (the book's binding name) and a **nom** (one object's name in that book). The name is masked in the run's log.

| classe | what it holds | its objects are named |
| --- | --- | --- |
| `STOREFRONT` | each reseller's shop | `sf-` and four digits (for example `sf-0042`); `slug:` followed by the shop's link name (the part after `/s/` in her link); `index` (the list of shops) |
| `LISTING` | the products in the shops | the listing's own id (`lst-…`); `pid:` with the shop and the product |
| `CHECKOUT` | each frozen quote | `quote-` and an id; `key:` and the buyer's request key |
| `ORDER` | each order | `ord-quote-` and the quote's id |
| `DISPATCH` | the list of orders the console reads | `dispatch-orders` (one for everybody) |
| `RESELLER` | the resellers' sales feed | `reseller-feed` (one for everybody) |
| `ATTRIBUTION_LOCK` | who gets the credit for each order | `ord-quote-` and the quote's id |
| `DLQ` | the payment messages put aside | `dlq` (one for everybody) |
| `PAYMENT_GROUP` | each grouped payment | `grp-` and 40 letters and digits |

**Four books are never rewound, by your ruling (batch 9).** The run cannot even name them:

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
3. **Check.** Look at what the book serves now (the shop's page, the order's tracking page, the console). Read the reconciliation: anything that was paid after the moment shows as a gap there.
4. **Undo, if needed.** Run it with **action** `restaurer` and **marque** set to the `retour` from step 2. That puts the object back as it was just before the rewind.

**`redemarrer` alone** restarts one object and changes no data. Use it when a rewind printed `retour` but its restart failed (see section 5).

## 4. Before you rewind, know what comes back

- **The neighbours keep their later facts.** Only the one object goes back. An order rewound to yesterday still sits beside today's quote, today's attribution lock, today's sales feed and today's console list. Each of them still says what happened after the moment.
- **A quote is frozen.** A quote's prices are fixed when it is made and never change afterwards, so rewinding a quote never changes a price. It can only bring back the quote's earlier state. Rewound to before the quote was made, it leaves the order pointing at a quote that is no longer there.
- **An order or a quote rewound to before its payment.** An `ORDER` or `CHECKOUT` object rewound to before the buyer paid can show her « not paid » and offer to pay again, although the payment provider has her money. An object may also send again messages it had already sent. The reconciliation shows the gap: check it at once.
- **The attribution lock: the first one wins.** The first reseller to lock an order gets its credit, and nobody can take it after that. Rewinding a lock to before its first claim erases it, and the next claim then wins, whoever makes it.
- **Restarting a shared object pauses everybody.** `index`, `dispatch-orders`, `reseller-feed` and `dlq` are each ONE object for everybody. Restarting one cuts every call in flight to it at that second (a reseller's sales page, the console's list, a payment message). The next calls wait for it to start again.
- **Each run makes two new versions of the Worker.** Putting the run's key on the Worker makes a version, and deleting it makes another, so the rollback list shows two new versions per run. The version between them holds the run's key. Like a release, a new version can restart every book: a call in flight at that moment is cut, and a rewind that is set but still waiting happens then.
- **After a rewind run, a rollback always names its version.** Paste the version id of the release you want (from the rollback list). Left empty, a rollback goes to the version before the current one, which is the run's key-holding version: the same code, with the run's key back on the Worker, because keys go back with the version (ROLLBACK.md). If it ever happens, only the dashboard can remove the key (see « If the key stayed » below).
- **Never during a release.** The rewind waits in its own queue, so it never replaces a waiting release and a release never replaces it. That also means the two could run at the same time. Start a rewind only when no **storefront-deploy**, **payment-webhook-secret** or **rollback** run is in progress, and start none of them while a rewind runs.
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
- **`restaurer` printed `retour`, but the restart failed**: the rewind is set, but it only happens at the object's next restart, which could be any time. Run **`redemarrer`** alone on the same object at once, so it happens now, then **`regarder`** to read the new `maintenant`. Keep `retour`: it still undoes the rewind. The run's own last step may already have been that restart: taking its key off makes a new version, and a new version can restart every book.

### If the key stayed

The last step runs whatever happened. It reads the Worker's list of keys, deletes the run's key if the list holds it, then reads the list again. If the key is still there, the run turns red with « Clé encore posée ». If a list cannot be read, the run turns red with « Liste des clés illisible »: the key may still be there. Either way, check the Worker and remove the key at once, in either of two ways:

- Cloudflare dashboard → **Workers & Pages** → `storefront-service` → **Settings** → **Variables and Secrets** → `RESTAURATION_CLE` → delete; or
- run this workflow again with **action** `regarder`. Its last step deletes the key again, but only if that run gets past the release guard and the check of its inputs, and its last step says « RESTAURATION_CLE is not on the Worker ». If it does not say so, use the dashboard.

After a rollback onto the run's key-holding version, only the dashboard removes the key: while a rolled-back version is live, a run can neither put nor take off a key.

A run that stopped before its tools were installed (the release guard refused it, for example) never put a key on the Worker. Its last step says so and stays green; the earlier red step says why the run stopped.

---

**Version:** 1, 2026-11-28 (RESTAURATION-1, batch 9). The workflow is `.github/workflows/restauration.yml`; the door is `POST /ops/restauration` on `storefront-service`.
