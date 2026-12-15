---
status: accepted
date: 2026-12-15
---

# Creators earn 20% of the price for life, tracked by WinWinKit

Fitme lets Creators promote it for a share of the sales they bring. A Creator earns 20% of the full price of every Fitme Pro payment made by a User who entered their Creator code, for as long as that User keeps paying. The User gets the first month free on the annual plan instead of one week. The code is the only thing that links the two: it is typed in the app, the first one is final, and nothing is guessed from the device. WinWinKit tracks the earnings and pays the Creators. The research is in `docs/research/influencer-affiliate-program.md`.

We keep no tables for this. RevenueCat sends every purchase to WinWinKit itself. Our Public API claims the code at WinWinKit under the User id, then writes the code and the Creator's name to the User's public metadata in Clerk, which the app can read and only our server can change.

## Considered options

- **20% of the full price (chosen).** A Creator can work out their own earnings. We pay commission on Apple's share and on VAT too, so what we keep differs by country.
- **25% of what we receive after Apple's share and tax.** Fairer to us, harder to explain, and a Creator can't check it.
- **Only the first 12 months of each customer.** Cheaper, but a weaker promise.
- **RevenueCat connected to WinWinKit directly (chosen).** Nothing of ours to run. WinWinKit receives the purchases of every customer, with their email and name, since RevenueCat can filter its webhook by event but not by customer or field.
- **Purchases relayed through our server with random ids.** WinWinKit would never learn who a User is, at the cost of a webhook, two tables and a setup its vendor doesn't document.
- **Other vendors.** Insert Affiliate's free plan stops at 2 Creators, and its default link tracking fingerprints the device, which Apple forbids. InfluTo takes 10% of sales and needs a deposit. Partnero costs twice as much to start. WinWinKit is $30 a month with no limit on Creators.
- **Apple's offer codes.** 10 offers per subscription, no sign-up for Creators, and no way to tell whose code a customer used.

## Consequences

- **The promise outlives the program.** A new rate applies only to new customers. If the program closes, Creators keep earning from the customers they already brought. Only a Creator removed for breaking the rules stops earning.
- **WinWinKit is named in the privacy policy** as receiving the User id, email, name and purchases.
- **Deleting an account deletes the User at WinWinKit too**, with their purchases there. The Creator loses what wasn't paid out yet and anything from later renewals. The Creator rules say so.
- **Who brought whom survives a change of vendor**, since the code is on the User in Clerk and the transactions are in RevenueCat.
- **Entering a code is an exception to "everywhere a User can act".** The app has it. MCP and Arnold don't, because it is about buying and not training.
- **RevenueCat chooses the paywall.** The app tags the RevenueCat customer with the Creator code, and a targeting rule serves tagged customers the Creator offering. Someone could tag themselves without a code and get a free month instead of a week, which we accept.
- **The offer works once per person.** Apple allows one free trial per subscription group, so a User who already used theirs gets no free month, though the Creator still earns. The app must not promise the free month to them.
- **The free month needs a second annual product** in App Store Connect, because a trial's length belongs to the product, not to the User.
