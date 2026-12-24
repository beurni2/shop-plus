# What Shop+ keeps of a buyer's place, phone and voice

This page says, in plain words, what the storefront service keeps of a buyer's phone, landmark, exact point on the map and recorded voice note, for how long, and what stays after. Read it before anyone asks you « what do you keep about me? ».

**The rule (founder's ruling, 2026-12-03).** A buyer's phone, map point, landmark and voice note are erased 30 days after her order ends. The amounts and the order's history stay, for the books. A refund still open keeps them until it closes.

---

## 1. On each order

When she orders, her order keeps her phone, her quartier (her area of the city), her landmark, the exact point she may have tapped on the map, and the reference of her voice note when she recorded one. Only the founder's console reads them, to send a rider.

**When an order ends.** Shop+ counts the 30 days from a fact it holds, never from a guess:

- **delivered**: the moment Séra said « delivered »;
- **refunded**: the moment the payment provider confirmed her last refund;
- **refund decided with nothing to give back**: the moment that was decided;
- **cancelled**: the moment it was cancelled;
- **a payment that failed**: the moment its price stopped being valid (15 minutes after the price was given), or the failure if it came later. After that moment nobody can pay that order any more, so it is over. From that same moment the console shows that order without her contact.

If the console showed an alert on the order (« À vérifier »), the 30 days count from the alert when it is later: from the moment it names, or the moment it reached the order if that is later.

**What keeps an order open.** Nothing is erased while:

- a refund is still open or blocked;
- a payment the provider may have taken is still waiting for its answer.

Once that is settled, the 30 days count from the moment the order ended; a refund confirmed is itself such a moment.

**What the erase removes, in one write:** her phone, her landmark, her exact point, her voice note's reference, and the scrambled copy of her number kept for a payment at the door.

**What stays:** her quartier, the order's numbers and dates, its state and its journey, every amount, the ledger, the refund and who gets the credit for the sale.

**After the erase:**

- The console shows the order without a contact, as it shows any finished order. A refund that opens later does not bring her details back.
- Recording a refusal on that order answers « sans contact » (no contact on this order).
- Her own order page, her tracking and every message to Séra and Boutik+ are unchanged: none of them ever carried her details.

**Orders stored before this rule** are reached through the console's list of orders, which is gone through once; each order on it is then erased on the same rule.

## 2. Her voice recording

The recording itself is kept by Boutik+ media, not by Shop+. When Shop+ erases its reference from an order, the order keeps one small row that holds the reference and nothing else of hers. Right after, the order asks Boutik+ media to erase the recording, through a private link between the two services: it has no web address and no key; only a service linked to it can use it, and Shop+'s is the only one linked; it erases voice recordings and nothing else.

**What the row then says:**

- **erased**: Boutik+ media answered that the recording is gone. Nothing else marks it erased.
- **refused**: Boutik+ media refused, in its own word (for example, the reference names something that is not a voice recording). The row keeps that word, the service log says it once, and the order never asks again.
- **left to another order of the same payment**: see below.
- **waiting**: Boutik+ media could not be reached, did not answer in time or answered anything else, or the link is not set up. The row waits and is tried again, on the same schedule as the order's other messages to Boutik+ and Séra: soon at first, then less often, and at least once an hour, until it ends in one of the three ways above. Each try that fails writes one line in the service log, saying why.

**One payment for several articles.** When she paid for several articles at once, each of those orders keeps the reference of the same recording. Before asking Boutik+ media, an order asks each of the others whether it still holds that reference:

- one still holds it (it has not been erased yet): Boutik+ media is not asked, and the row says the recording is left to that order, which asks in turn when its own details are erased;
- one cannot answer: Boutik+ media is not asked; the row waits and is tried again;
- none holds it: the order asks Boutik+ media.

The recording asked for is the one whose reference the order holds when her details on it are erased. It is erased once the last of those orders is erased, and never while one of them still keeps it. Two orders erased at the same moment can never both leave it to the other.

**An order made from a gift list:** when the gift goes to the address the list keeps, the voice note belongs to the list, not to the order, so the order leaves it to the list and erases nothing of it: only the order's copy of the reference is erased; no row is written and Boutik+ media is not asked. When the list has no address, the friend who orders gives her own, and a voice note she records is hers: it goes with her details, as for any other order.

**When she closes her gift list,** the list is emptied at once: her name, her phone, her address and her articles. Its voice recording goes last, because a gift still on its way needs it for the rider. Each order that takes her address writes its name on the list, so the closed list asks those orders whether one still holds the recording: a minute after she closes it, then once a day. (An order made before LISTE-FERMEE-1 wrote no name: the list knows it once its gift is paid.) An order lets it go when its own details are erased, 30 days after it ends. Once no order holds it, the list asks Boutik+ media to erase it, and then keeps nothing at all. If an order or Boutik+ media cannot answer, the list tries again on the same schedule as above; if Boutik+ media refuses in its own word, the list keeps that word and the reference, the service log says it once, and it never asks again.

## 3. What she keeps herself

These are her own records. She deletes them when she wants; the 30 days do not apply:

- **A gift list** she made: it keeps its address, phone and voice note for as long as the list exists; the 30 days do not apply to it. When she closes it, section 2 says what happens to the recording.
- **Her buyer account**: her phone (her login), her name and her list of orders stay until she deletes her account.

## 4. What is kept by ruling

**The refusal ladder.** Shop+ keeps, for each phone number, the record of her refused deliveries across all her orders. That record is how the rule « after a refusal, pay before delivery » works from one order to the next. It is kept by the founder's ruling, and the 30 days do not apply to it.

## 5. On her own phone

- **While she orders:** the buyer app keeps what she typed (phone, landmark, area) in the open tab only, so a refresh does not lose her place. Her phone and landmark leave it once her payment is confirmed, and the rest goes when she closes the tab or her journey ends.
- **« Ma commande »:** the app keeps her order numbers and her tracking key, never her phone or address.
- **Her account:** when she is signed in, the app keeps her phone until she signs out.

## 6. Where Séra's copy meets this

Séra gets her details from the founder's console when a rider takes the course. Séra keeps its own copy for that course and erases it 30 days after the course ends; Séra's own page says how. Shop+ keeps its copy until 30 days after the ORDER ends, so while a refund is open Shop+ still has her details even if Séra's are gone.

## 7. Rewinding a book

Cloudflare keeps 30 days of history for each stored object (see RESTAURATION.md). A rewind of an order to a moment before its erase brings her details back on that one order, so never rewind an order to before its erase.
