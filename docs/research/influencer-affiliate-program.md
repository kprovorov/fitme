# An affiliate program for influencers

Research note, 2026-12-15. Question: we want influencers to sign themselves up, promote Fitme and earn a commission on the Fitme Pro sales they bring. Should they share a code, a link or both? Where should a follower land? Is Insert Affiliate the right tool?

In this note an _influencer_ is the person who promotes Fitme, and a _follower_ is someone who sees that post and may become a User. `GLOSSARY.md` has since named the first one a **Creator**, and ADR 0032 records the decision.

Repo facts are cited as `path:line`. External claims link to the page that owns them: vendor docs and source, Apple, Google, RevenueCat, the FTC, the European Commission and the US courts. All were read on 2026-12-15 unless dated otherwise. "Observed" means I read it in source code or in a live page's source. "Inference" marks my own conclusions. Anything I couldn't check is marked **(unverified)**. I signed up for nothing, and ran no SDK in our app or on a device.

## TL;DR

- **Decision (2026-12-15): WinWinKit on its $30 Starter plan.** The owner has one influencer today, wants others to sign themselves up later, and prefers a small monthly price to a share of sales. Section 9 has the setup and the plan's limits. The comparisons in between are why.
- **Code or link: both, but the code does the attributing.** The link only carries the code. The influencer says "use MIKE" and posts a link. Both end in the same claim inside the app, tied to a signed-in User.
- **Destination: a light page per influencer on fitmeproject.com**, with the code, what it gives and an App Store button. Going straight to the App Store loses the code. A full web funnel is a later experiment.
- **Insert Affiliate works for us only in its "Short Code Only" mode.** Its default link tracking on iOS sends a detailed device profile to its server, and its own policies call the technique fingerprinting. Apple's answer to "can I fingerprint?" is ["No"](https://developer.apple.com/support/user-privacy-and-data-use/), with or without permission.
- **Even in that mode Insert Affiliate isn't the best fit for open sign-up.** Its plans cap affiliates at 5, 25 or 100 on most tiers, and the revenue-share plans charge 7.5–10% of gross sales, renewals included.
- **Partnero is the option to look at again if we outgrow WinWinKit.** It ties a code to the User id through one documented call, with no device matching. It has no cap on influencers or sales and costs a flat $59 a month. Its mobile support is very new, and nobody here has run it.
- **The code needs to give the follower something**, such as a longer trial. Without a reward many followers won't type it, and those sales go unattributed (inference).
- **One typed code can do both jobs**: credit the influencer and switch the User to a better RevenueCat offering, still bought through In-App Purchase. Apple's own offer codes can't: they don't tell us which influencer's code a given customer used.
- **There is no Android app on Google Play today**, so everything here is iOS first.
- **The owner's decisions so far** are in section 8: 20% of the price for life, one month free for the follower, and approval by hand.

## 1. Recommended flow

**Influencer**

1. Opens "Become a Fitme creator" on fitmeproject.com, which links to the vendor's sign-up page.
2. Accepts our program terms and picks a code.
3. Is approved, by hand at first (section 8).
4. Gets the code, a link (`fitmeproject.com/with/MIKE`, say) and a dashboard with claims, sales and earnings.
5. Is paid monthly, after a holding period that covers refunds.

**Follower**

1. Taps the link and sees the code, the reward, **Copy code** and **Get Fitme**. Or hears the code in a video and goes to the App Store alone.
2. Installs Fitme and registers.
3. Enters the code in an optional "Have a creator code?" step. If the page is still open, a second button, **Open Fitme with this code**, fills it in through our existing `fitme://` scheme (`apps/mobile/app.json:8`).
4. Sees the reward applied on the paywall and buys through the App Store as usual.
5. The vendor matches the purchase to the code by the User id and credits the influencer, renewals included if we choose that.

The **Open Fitme with this code** button gives link users a no-typing path with no clipboard read, fingerprint or universal link. WinWinKit [documents the same pattern](https://winwinkit.com/docs/pages/code-link/). Whether the Instagram and TikTok in-app browsers let a page open a custom scheme, or the App Store, is **(unverified)**. I found no primary source, so it needs a test on a real phone.

## 2. How link attribution survives an App Store install

The App Store passes nothing from a web link to the installed app. A tool that promises "tap a link, install, get credited" has to rebuild that connection.

**Insert Affiliate on iOS** (React Native SDK 1.19.0, commit `4fd0256`):

- **Observed:** with Insert Links on, the SDK ([trigger](https://github.com/Insert-Affiliate/InsertAffiliateReactNativeSDK/blob/4fd0256/src/DeepLinkIapProvider.tsx#L270-L285), [request](https://github.com/Insert-Affiliate/InsertAffiliateReactNativeSDK/blob/4fd0256/src/DeepLinkIapProvider.tsx#L1437-L1459)) collects the device model, OS version, screen size and pixel ratio, memory, languages, time zone and network type on first launch. It posts them to `insertaffiliate.link` and gets back a matched affiliate. This runs whether or not clipboard matching is on.
- **Observed:** with clipboard matching also on, it reads the clipboard for an id the link page copied there. iOS [notifies the user](https://developer.apple.com/documentation/uikit/uipasteboard) when an app reads the clipboard without a clear user action.
- **Vendor states:** it collects "device fingerprinting data" and uses "probabilistic attribution models that may not be 100% accurate" ([terms](https://insertaffiliate.com/terms-of-conditions/)). Its [privacy policy](https://insertaffiliate.com/privacy-policy/) describes "advanced fingerprinting techniques". The terms put App Review and App Tracking Transparency (ATT) compliance on the customer.
- **Inference:** the server matches the app's profile to the one from the web click. The matching code isn't public.

**On Android** it reads `insertAffiliate=` from the Play Install Referrer, which is exact. That doesn't help us while there is no Android app.

**Apple's rules**

- Apple [says no](https://developer.apple.com/support/user-privacy-and-data-use/) to using device signals to identify a device or user. It names device configuration and network connection as examples, and says apps that reference SDKs doing this, attribution services included, may be rejected.
- The [Developer Program License Agreement](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/) bans deriving data from a device to identify it uniquely, and makes us responsible for third-party SDKs.
- The same Apple page says deferred deep linking tools need the ATT prompt when they share a user's identity between companies for ad measurement.
- **Inference:** the default Insert Links mode is a real rejection risk for us, and an ATT prompt wouldn't cure it. Whether App Review would catch it is unknown.

**A typed code avoids this.** The User tells us who sent them. Insert Affiliate sells the same idea as [Short Code Only](https://docs.insertaffiliate.com/short-codes), with "no fingerprinting". That this needs no ATT prompt is my inference, not something Apple has confirmed for our case.

**A cross-check we already have.** App Store [campaign links](https://developer.apple.com/help/app-store-connect-analytics/acquisition/campaign-links) (`pt`, `ct`) count first-time downloads within 24 hours of a tap. They are totals only, and a campaign shows up after five downloads. The site already builds them (`apps/site/lib/site.ts:21-48`), so `ct` can name the influencer. This can't pay anyone, but it shows how many installs never claimed a code.

## 3. Codes

|  | Code typed in our app | Apple custom offer code | Google Play custom promo code |
| --- | --- | --- | --- |
| Credits the influencer | Yes, per User | Not per customer, unless each influencer gets their own offer | Not checked |
| Gives a discount | Yes, by showing another offering | Yes, natively | [Free trial of 3–90 days](https://support.google.com/googleplay/android-developer/answer/6321495?hl=en), new subscribers only |
| Limits | The vendor's | [10 active offers per subscription](https://developer.apple.com/help/app-store-connect/manage-subscriptions/set-up-subscription-offer-codes/); codes up to 64 characters | In-app redemption only |
| Works before install | No | Yes, its link installs the app and then redeems | No |

**Why Apple's offer codes can't carry the program.** Influencers could each have a custom code under one shared offer. But the transaction carries the [offer's identifier](https://developer.apple.com/documentation/appstoreserverapi/offeridentifier), which is the reference name we set for the offer. The customer's code appears only in an [aggregate report](https://developer.apple.com/help/app-store-connect/reference/reporting/subscription-offer-redemption-report). RevenueCat's webhook has an [`offer_code` field](https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields), which [holds the same reference name](https://www.revenuecat.com/blog/engineering/create-and-track-offer-codes-ios-app). One offer per influencer would work, but stops at 10.

The in-app sheet is a weak spot too. `react-native-purchases` 11.0.2 has `presentCodeRedemptionSheet`, but RevenueCat calls Apple's sheet ["extremely unstable"](https://www.revenuecat.com/docs/subscription-guidance/subscription-offers/ios-subscription-offers) and recommends the redemption link.

**One code for both jobs.** The code changes which RevenueCat offering the User sees:

1. Create one extra subscription product in App Store Connect, for example the annual plan with a longer trial.
2. Put it in its own RevenueCat offering.
3. When a code is claimed, switch that User to it. Insert Affiliate does it through an attribute and [RevenueCat Targeting](https://docs.insertaffiliate.com/discounts-for-end-users), WinWinKit through a per-customer [offering override](https://winwinkit.com/docs/guides/configuring-a-free-month-reward/). The app must then reload the RevenueCat customer.

Our paywall is RevenueCat's own (`apps/mobile/lib/paywall.ts:14-16`), so it should follow the switch once offerings refresh (inference, to test). One product serves every influencer.

One limit: Apple allows [one introductory offer per person per subscription group](https://developer.apple.com/help/app-store-connect/manage-subscriptions/set-up-introductory-offers-for-auto-renewable-subscriptions/). A longer trial therefore does nothing for someone who already used our one-week trial. The reward works for new subscribers, which is who influencers bring.

**Guideline 3.1.1.** Apps [may not](https://developer.apple.com/app-store/review/guidelines/#in-app-purchase) unlock features with their own mechanisms such as license keys. Inference: a code that records a referral and changes which In-App Purchase is offered is fine. A code that grants Fitme Pro by itself is not, so don't use the vendors' "grant an entitlement" rewards for followers.

## 4. Where the follower lands

|  | (a) App Store directly | (b) Light page per influencer | (c) Web funnel with web payment |
| --- | --- | --- | --- |
| Taps before install | Fewest | One more | Many, plus a payment |
| Code reaches the app | Only if remembered | Copied, or through the `fitme://` button | Attributed on the web |
| Attribution | Totals only | Per User, if claimed | Per sale |
| Store fee | Apple's | Apple's | None from Apple (inference, below) |
| Work for us | None | A page and an app step | Funnel, tax, redemption, support |

**(b) is the recommendation.** Both vendors host a page like this, but our own lets us:

- name the influencer in the App Store campaign link;
- keep our domain and design;
- use the site's existing consent setup;
- change vendor without breaking links already posted.

Start with the vendor's page only if speed matters more. Insert Affiliate's link page adds its own step: today it asks "Continue to the app?" and, unless the company opts out, copies an id to the clipboard (observed in its source).

fitmeproject.com serves this repo's site today: its response comes from Vercel and its association file matches `apps/site`. The page can live there. (`AGENTS.md:15` and `:242` still say the domain points elsewhere; they are out of date.)

**(c) as of 2026-12-15.** Two cases are easy to mix up.

_A link inside our app to a web checkout_ follows storefront rules:

| Storefront | Rule for links inside the app |
| --- | --- |
| US | Allowed with [no entitlement](https://developer.apple.com/app-store/review/guidelines/#link-to-other-purchase-methods). In December 2025 the Ninth Circuit [sent the zero-commission order back](https://cdn.ca9.uscourts.gov/datastore/opinions/2025/12/11/25-2935.pdf). It said Apple should be able to charge a cost-based commission, but none until the district court approves one. I found no approved fee **(unverified)**. The Supreme Court [hears the case on 2027-01-11](https://www.supremecourt.gov/docket/docketfiles/html/public/25-1311.html). |
| EU | Allowed with an entitlement. [Since 2026-10-01](https://developer.apple.com/support/payment-options-on-the-app-store-in-the-eu) Apple takes 15%, or 10% at the reduced rate, on sales within 7 days of the tap. |
| Japan, Brazil | Similar programs at [15% or 10%](https://www.revenuecat.com/app-to-web-purchase-guidelines) (RevenueCat's summary). |
| Elsewhere | Mostly not allowed. The app may not link to, or call for, another way to pay. |

On Google Play, US apps using external links [owe service fees from 2026-10-01](https://support.google.com/googleplay/android-developer/answer/15582165?hl=en), with until 2027-02-01 to report and pay for downloads.

_A funnel that starts in an influencer's post_ has no link inside our app. Apple's commissions are defined by taps on in-app links, so I expect none here (inference). [Guideline 3.1.3(b)](https://developer.apple.com/app-store/review/guidelines/#multiplatform-services) lets the app honour a subscription bought on our website if it is also sold as an In-App Purchase, which Fitme Pro is.

The saving is real. On a $99.99 annual plan Apple keeps about $15 at the [Small Business rate of 15%](https://developer.apple.com/app-store/small-business-program/), or $30 at 30%. A card processor takes a few dollars.

The costs are why it comes later:

- **Trust:** the follower pays before seeing the app.
- **Tax:** with RevenueCat Billing [we are the merchant of record](https://www.revenuecat.com/docs/web/overview), so VAT and sales tax are ours. Paddle or Stripe Managed Payments can take that on.
- **Getting Pro into the app:** an anonymous web purchase needs a [Redemption Link](https://www.revenuecat.com/docs/web/redemption-links). It expires after 60 minutes (a new one is emailed) and works only with the app installed. `app.json` registers a second URL scheme that looks like RevenueCat's, but no code handles a redemption.
- **Attribution splits:** Insert Affiliate [can credit web sales](https://docs.insertaffiliate.com/revenuecat-web-billing) through URL parameters, but a web purchase link tracks web sales only. A follower who buys in the app needs the code anyway.

So the code has to exist first either way.

## 5. Insert Affiliate and the alternatives

|  | Insert Affiliate, Short Code Only | WinWinKit |
| --- | --- | --- |
| Self sign-up | [Hosted or embedded page](https://docs.insertaffiliate.com/create-affiliate-affiliate-self-signup), approval optional | [Hosted page](https://winwinkit.com/docs/pages/affiliate-form/), not listed as limited on any plan; auto-approve from the $75 plan |
| Affiliate cap | [2 free, 5, 25, then unlimited or 100](https://insertaffiliate.com/#pricing), depending on plan | [None](https://winwinkit.com/pricing/) |
| Price | £20 + 10%, £70 + 8%, £200 + 7.5% of affiliate sales; or fixed £50, £99, £300 a month | $30, $75 or $150 a month + 7%, 5% or 3% payout fee; the first two cap monthly attributed revenue at $3k and $7.5k |
| Commission | Percent or fixed, renewals optional and limited | Percent, profit share, fixed per claim or conversion, retainer |
| Two codes from two influencers | [Last wins](https://docs.insertaffiliate.com/prevent-affiliate-transfer), can be set to first | [First wins](https://winwinkit.com/docs/users/introduction/), one claim per user |
| Attribution window | [None by default](https://docs.insertaffiliate.com/attribution-timeout), can be set | 90 days by default, 7–365 or unlimited |
| Refunds | [Reversed](https://docs.insertaffiliate.com/paying-affiliates), even after a payout (the balance goes negative) | [Adjusted](https://winwinkit.com/docs/introduction/revenue-tracking/introduction/) while the payout is upcoming or on hold; nothing said about later |
| Payouts | Stripe, Wise, or pay outside and mark as paid | Stripe, Wise, PayPal; automatic from the $75 plan |
| New native code | Four native modules plus `axios`, even with links off; possibly none without the SDK (section 6) | None; the [SDK](https://github.com/winwinkit/winwinkit-js) needs only `openapi-fetch`, which we already use |
| Deleting a user | No API found; the public API is [Enterprise only](https://docs.insertaffiliate.com/public-api) | [API call](https://docs.winwinkit.com/api-reference/users/delete-user.md) |
| Data agreement | None found. Terms say processor, privacy policy says controller | [Public DPA](https://winwinkit.com/dpa/): processor, data stored in Ireland |

**A worked example.** Take $1,000 a month of influencer sales and a 20% commission, so $200 to influencers:

- Insert Affiliate Starter costs £20 + $100 and allows 5 influencers. Growth costs £70 + $80 and allows 25, or £99 at the fixed price.
- WinWinKit Starter costs $30 + $14, and Essential $75 + $10, with no affiliate cap. Starter has [no automatic payouts, auto-approval or analytics](https://winwinkit.com/pricing/), so Essential is the realistic plan once more than a few influencers earn. This reads the payout fee as a percentage of what is paid out (inference). Stripe's 3% is extra.

Insert Affiliate's share is taken from the [gross price, before Apple's cut](https://docs.insertaffiliate.com/revenue-share-billing), on every renewal, even after the influencer's own commission ends.

**Other Insert Affiliate points that matter**

- A short code is permanent once set. Links on our own domain need [Enterprise](https://docs.insertaffiliate.com/custom-domains), which is one more reason to own the page.
- Commission past its hold and minimum must be [paid at least every four months](https://docs.insertaffiliate.com/paying-affiliates).
- It has a ready [affiliate agreement template](https://docs.insertaffiliate.com/affiliate-agreement) with recorded acceptance. I found none in WinWinKit's docs, so we would write our own.
- Both vendors list apps to creators: Insert Affiliate in a [marketplace](https://docs.insertaffiliate.com/app-affiliate-marketplace), WinWinKit in its [creator network](https://winwinkit.com/creators/). So that doesn't decide it.

**Fraud.** I found no documented block in either product on an influencer buying through their own code. Program terms, a payout hold and manual approval have to cover it.

**WinWinKit's weak points**

- It looks like a very small company, and its SDK repositories have almost no outside users.
- A user can claim only within 7 days of first being seen unless we change that setting.
- Its terms are thin on payouts, tax and fraud.
- Its Offering reward needs a RevenueCat API key stored in its dashboard. We can avoid that by switching the offering ourselves.

**Partnero, the better fit** (added after the first version of this note)

[Partnero](https://www.partnero.com/partnero-for-revenuecat) is general affiliate software that also covers apps on RevenueCat. It works the way section 1 does: the app [claims a code for a User id](https://docs.partnero.com/guides/tracking/mobile-app), then RevenueCat's webhook reports that User's purchases.

- **Price:** [$59 a month, or $49 billed yearly](https://www.partnero.com/pricing), with unlimited influencers and sales and no share of revenue. Payouts through our own PayPal or Wise account are free; having Partnero pay costs [7%](https://docs.partnero.com/knowledge-base/payout-management/intermediary-payouts).
- **Sign-up:** open by default, with an optional [approval form](https://docs.partnero.com/knowledge-base/partner-portal/create-an-approval-form) and a portal on our own domain.
- **No SDK needed:** the claim is one [HTTP call](https://docs.partnero.com/api-reference/mobile/claim). The first claim wins, and anonymous RevenueCat ids are refused.
- **Commission:** recurring or one-time, with a limit in months, and [optionally after tax and the store's fee](https://docs.partnero.com/integrations/revenuecat). Refunds reverse it.
- **Paperwork:** a [data processing addendum](https://www.partnero.com/legal), hosting in the EU, an API to [delete a customer](https://docs.partnero.com/api-reference/customers/delete), W-9 / W-8BEN collection and self-billing invoices.

What to watch:

- Mobile support is very new. The [React Native SDK](https://www.npmjs.com/package/@partnero/react-native) is 0.1.0, published in December 2026. We wouldn't need it.
- It [ignores sandbox purchases](https://docs.partnero.com/integrations/revenuecat), so the last test has to be a real purchase.
- It doesn't switch the follower's RevenueCat offering. Our server would do that when the claim succeeds.
- It lists no app-focused creator marketplace, and it isn't in RevenueCat's partner directory as far as I found.

**What each would cost a month**, beyond the influencers' 20% commission. List prices, the cheapest plan that fits the sales. The influencer caps above still apply, and card processing is extra.

| Sales from influencers | Partnero | WinWinKit | Insert Affiliate | GoMarketMe |
| --- | --- | --- | --- | --- |
| $1,000 | $59 | $44 | £20 + $100 | $100 |
| $5,000 | $59 | $125 | £70 + $400 | $500 |

Partnero's column assumes we pay through our own PayPal or Wise account. Insert Affiliate also has fixed prices: £50, £99 or £300 for 5, 25 or 100 influencers.

**Other options**

- **[GoMarketMe](https://gomarketme.co/):** no monthly fee, 10% of sales, unlimited influencers, one app. It has a [codes-only mode](https://gomarketme.co/blog/privacy-first-attribution-for-mobile-apps/) that it says collects no device or network data. It needs its SDK in the app, and codes only arrived in September 2026. A good choice if paying nothing up front matters most.
- **[InfluTo](https://influ.to/pricing):** no monthly fee, 10% of sales falling to 3% with volume, unlimited creators. Its link matching falls back to the [IP address](https://influ.to/terms), but typed codes don't use it. The owner turned it down: the fee is on the sale price, and a campaign needs a $50 deposit.
- **[Attribloom](https://attribloom.com/pricing):** iOS only, free in beta, then $9.99 a month. It avoids fingerprinting, but we would pay every influencer ourselves, and it is a beta.
- **[Affiliateo](https://affiliateo.com/features/mobile-app-affiliate-program):** takes 1% of sales, but matches installs by IP address, system and country, which is the problem in section 2.
- **[Tapp](https://www.tapp.so/):** built around deferred deep links, and keeps 7–20% of commissions.
- **Branch or AppsFlyer:** they add deferred deep links, which brings back Apple's ATT answer above, and don't run an affiliate program for us. I couldn't read Branch's pages.
- **Build it ourselves:** a claimed code in our database, a RevenueCat attribute and manual payouts. This is cheap for five invited influencers. Open sign-up needs dashboards, refunds, payouts and tax records, which is what a vendor is for.
- **RevenueCat alone:** it holds attributes and targeting, but says it ["is not an attribution network"](https://www.revenuecat.com/docs/customers/customer-attributes).

## 6. Fit with our stack

- **Claim through our Public API, not a vendor SDK in the app** (recommended, inference). The app sends the code to `apps/api`, which calls the vendor. That means no new native module, no vendor key on the phone and a vendor we can swap. Our rule also asks for the same action in MCP and Arnold (`AGENTS.md:520`). A shared service makes that possible, but whether a creator code belongs there is a call to make.
  - With Partnero this is the [claim endpoint](https://docs.partnero.com/api-reference/mobile/claim), and with WinWinKit a [documented call](https://docs.winwinkit.com/api-reference/claim-actions/claim-code.md).
  - With Insert Affiliate, a RevenueCat sale is credited through one customer attribute, `insert_affiliate`, set to `{SHORT_CODE}-{UUID}` ([README](https://github.com/Insert-Affiliate/InsertAffiliateReactNativeSDK/blob/4fd0256/README.md)). Our server could probably set it, which would skip the SDK and its native modules (inference). But it would have to check codes against an [endpoint](https://github.com/Insert-Affiliate/InsertAffiliateReactNativeSDK/blob/4fd0256/src/DeepLinkIapProvider.tsx#L1494) that isn't documented as public. Ask them to confirm both. If they do, the affiliate cap and the missing data agreement are the main differences left.
- **Insert Affiliate's SDK in our app is a risk.** Whether it builds with our React Native 0.88, Expo SDK 58 and the New Architecture is **(unverified)**.
  - It is actively maintained by the vendor (1.19.0, 2026-11-26) but developed against React Native 0.76, and the repository has no tests.
  - It needs `@react-native-clipboard/clipboard`, `@react-native-community/netinfo`, `react-native-device-info` and `react-native-play-install-referrer`, so a new native build.
  - It ships no Expo config plugin and no privacy manifest. With links on, Expo Router needs a `+native-intent.tsx` workaround from its README.
- **Ask for the code after registration.** A fresh install is anonymous in RevenueCat (`apps/mobile/app/_layout.tsx:112`) until `logIn` with the Clerk User id (`apps/mobile/components/auth-sync.tsx:115`). RevenueCat [merges](https://www.revenuecat.com/docs/customers/identifying-customers) the anonymous customer into a new User, but drops it for a returning User who already has an anonymous alias, and the attribution with it.
  - Onboarding runs after registration, so an optional step there is safe. Add the same field to the Subscription screen for people who skipped it.
  - A code that arrives by link before sign-in has to wait on the phone until then.
- **Customer emails would reach the vendor.** We set the User's email and name on the RevenueCat customer (`auth-sync.tsx:119-122`). RevenueCat says attributes can be read [in webhooks](https://www.revenuecat.com/docs/customers/customer-attributes#reading-attributes), and both vendors want that webhook. So the emails of paying customers, with or without a code, would likely be sent (inference). Before connecting, check a sandbox event, then either stop setting them or accept and disclose it.
- **Account deletion.** On `user.deleted` we clean Postgres, Arnold and PostHog (`apps/webhooks/src/routes/clerk.ts`), not RevenueCat. The vendor needs a step there.
- **Privacy policy and App Privacy label.** The policy covers PostHog and RevenueCat but no affiliate vendor (`apps/site/app/privacy/page.tsx`). Add the vendor, what it gets and why, and review the App Store label.
- **Cookie consent.** A static page that only shows the code and uses today's analytics needs nothing new (inference). A vendor script on it would.
- **Analytics.** Add an event for a claimed code to the typed plan in `apps/mobile/lib/analytics.ts`, and a location for the new App Store button on the site. ADR 0026 freezes existing names but doesn't stop new ones.
- **Universal links are not needed.** The app claims no `applinks` domain today (`apps/mobile/app.json:14-17`). If we ever add fitmeproject.com, narrow the site's association file first: it claims every path (`apps/site/public/.well-known/apple-app-site-association:8`), so blog and privacy links would open the app.

## 7. Obligations, in short

This is not legal or tax advice.

- **Disclosure, US.** Influencers must disclose the commission clearly and close to the recommendation, in the video and beside the link. The [FTC says](https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking) "affiliate link" alone isn't adequate, and that a personal discount code may not make the payment clear.
- **Our duty, US.** The same page says advertisers need a reasonable program to train and monitor the people who promote them, with more supervision for health products. Open sign-up with no review makes that harder.
- **Disclosure, EU.** Affiliate marketing is advertising and [must be disclosed](https://commission.europa.eu/topics/consumers/consumer-rights-and-complaints/influencer-legal-hub_en). Countries add their own rules.
- **Program terms should cover:**
  - disclosure, and no health or body-result claims we can't prove;
  - no bidding on our brand name, no spam, no coupon sites;
  - no buying through your own code;
  - commission, window, refunds, holding period and minimum payout;
  - use of our name and screenshots, and our right to end the deal.
- **Tax.** Insert Affiliate says tax forms [stay with us](https://docs.insertaffiliate.com/paying-affiliates), though it can issue self-billed VAT invoices. WinWinKit's terms don't cover it. A US business generally reports payments of $2,000 or more a year to a contractor [from tax year 2026](https://www.irs.gov/instructions/i1099mec). What applies to us depends on our company's country, so ask an accountant before the first payout.

## 8. Decisions and open questions

**For the owner**

1. **Vendor.** Decided: WinWinKit, Starter plan (section 9).
2. **Commission.** Decided: 20% of the price the customer pays, for as long as they keep paying. It is simple to explain, and the public page says it. The price in the EU includes VAT, which Apple collects and pays, so 20% of the price is a bigger share of what we receive there. What we keep is `(price − VAT) × (1 − Apple's share) − 20% × price × 1.10`, where the 10% on top is WinWinKit's 7% and Stripe's 3% payout fees. With Apple's [15% small business rate](https://developer.apple.com/app-store/small-business-program/), a $99.99 sale in the US leaves about $63 and a €99.99 sale in Spain about €48. A later rate applies only to new customers, and influencers keep earning from existing ones if the program closes, unless we removed them for breaking the rules.
3. **The follower's reward.** Decided: one month free on the annual plan, instead of one week.
4. **Approval.** Decided: anyone can apply and we approve each person by hand. They need a real public profile with fitness or health content; there is no minimum audience. We don't promise them free Fitme Pro.
5. **First or last code wins?** Decided: the first one, for good.
6. **Customer emails.** Decided: they stay in RevenueCat, and the owner accepts that WinWinKit receives them too, since RevenueCat is connected to it directly (section 9). The privacy policy has to say so.
7. **Web funnel.** Decided: not in this project. The quiz can replace the simple page later, behind the same link, and needs its own design because it includes web sign-up.
8. **After a valid code.** Decided: "Mike's code applied: your first month is free on the annual plan", then the paywall, which can be skipped. The offer and the influencer's credit don't expire, so WinWinKit's attribution window is set to unlimited. The monthly plan keeps its one-week trial, and the influencer earns on it too.
9. **The follower's page.** Decided: the influencer's name and photo, the free month, the code with a Copy button, and the App Store button. Desktop visitors get a QR code, Android visitors a note that Fitme is on iPhone only, and an unknown code shows the normal download page.
10. **Languages.** Decided: the app step in every App language, the two web pages in English.
11. **Rules for influencers.** Decided: no using their own code, coupon sites, ads on the Fitme name, fake reviews, spam, or health and weight-loss promises. They must say clearly that they earn money from the code.
12. **Payouts.** Decided: monthly, $20 minimum, each one confirmed by us. To check: what WinWinKit does with earnings under the minimum once its 60-day payout period ends.
13. **Public API, MCP and Arnold.** Decided: entering a code is an exception to "everywhere a User can act". The app's own route exists, but MCP and Arnold don't offer it, since it is about buying and not training.

**To check before building**

1. On a real iPhone, inside Instagram and TikTok: does the page open the App Store, copy the code, and open `fitme://`?
2. In a sandbox where the vendor supports one, or with a real purchase on Partnero: does a claim switch the RevenueCat paywall, and does a renewal and a refund reach the vendor correctly?
3. What exactly is in the RevenueCat webhook for a User with an email set?
4. Vendor answers in writing: Partnero on how many apps use its RevenueCat integration; WinWinKit on refunds after a payout, self-purchases and tax documents; Insert Affiliate on a DPA, deletion, and checking codes from a server.
5. Who can claim is decided: anyone who has never paid for Fitme Pro, however old the account. Someone who already used or is in a trial counts for the influencer but gets no free month, since Apple allows one per person, and the app must not promise it to them. WinWinKit's 7-day claim limit has to be switched off for this.

## 9. The setup: WinWinKit Starter

Decided on 2026-12-15. One influencer to start with, a page on our site where others can apply, and a small fixed price.

**What Starter gives us** ([pricing](https://winwinkit.com/pricing/))

|  |  |
| --- | --- |
| Price | $30 a month, plus 7% of what we pay influencers and Stripe's 3% |
| Before launch | Free [sandbox](https://winwinkit.com/changelog/#sandbox-mode), no card and no time limit |
| Deposit | None. A [payment method is required](https://winwinkit.com/docs/guides/setting-up-affiliates-with-revenuecat/), charged only once there are commissions to pay |
| Influencers | Unlimited |
| Sales through influencers | Up to $3,000 a month, then Essential at $75 |
| Sign-up | A [hosted form](https://winwinkit.com/docs/pages/affiliate-form/); we approve each person. Our own questions on the form need Essential |
| Payouts | We send them [from the dashboard](https://winwinkit.com/docs/affiliates/for-affiliates/) after a 14-day hold. Automatic payouts need Essential |
| Reports | No analytics on Starter. Each influencer still has a dashboard |

With a 20% commission, the cost is $30 plus about 2% of sales: $50 on $1,000. InfluTo's 10% is cheaper only below about $375 of sales a month.

**How to wire it, so the vendor can be swapped**

1. `fitmeproject.com/creators`: what Fitme is, the commission, how payouts work, and an Apply button to the WinWinKit form.
2. `fitmeproject.com/with/CODE`: the follower's page from section 4.
3. A "Do you have a promo code?" step after registration. The app sends the code to our Public API, which [claims it at WinWinKit](https://docs.winwinkit.com/api-reference/claim-actions/claim-code.md) under the User id, then writes the code and the influencer's name to the User's public metadata in Clerk. We keep no table of our own: the transactions are in RevenueCat.
4. RevenueCat's webhook goes [straight to WinWinKit](https://winwinkit.com/docs/introduction/revenue-tracking/revenuecat/), matched by the User id. Its settings filter events, not customers or fields, so WinWinKit gets every customer's purchases, with the [attributes](https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields) (email and name) attached. The owner accepted this on 2026-12-15 over a relay through our server that would have hidden them.
5. The app tags the RevenueCat customer with the code, and a [targeting rule](https://www.revenuecat.com/docs/tools/targeting/custom-attributes) serves tagged customers the offering with the free month. The app's paywall code doesn't change.
6. Account deletion calls [delete user](https://docs.winwinkit.com/api-reference/users/delete-user.md), which also deletes the claim and the transactions there. The influencer loses what wasn't paid out yet.

**Two ways in, one claim** (agreed on 2026-12-15)

- **In the app:** a skippable onboarding step between Profile and Create Plan, "Do you have a promo code?", and a row on the Subscription screen for later. Both are for Users who aren't linked to an influencer yet. Someone already linked sees that the code is applied instead. It is needed whatever the web does, since some people only hear the code.
- **On the web:** `fitmeproject.com/with/CODE` can change without breaking posted links. Version 1 is the simple page with the code and the App Store button. Version 2 is a short quiz, then web sign-up, which links the User to the influencer before the download, so nothing has to be typed.
- Both end in the same claim on our server, keyed by the User id, and the first claim wins.

Version 2 works with what we have: the app skips onboarding for a User who already has a Profile (`apps/mobile/app/(tabs)/(home)/index.tsx`). It needs a place to store goal, place, experience and days a week, which a Profile doesn't hold. Its risks are a different login in the app (a second account, so no credit), Google sign-in inside social apps' browsers **(unverified)**, and people leaving before the download.

Compare the two by credited trials and payments per page visit, not by sign-ups. Version 1 will look worse partly because some of its followers never type the code.

**Check in the sandbox first**

- **How long commission lasts.** Settled: the owner checked in the dashboard that a campaign can run with no end date.
- A claim, a purchase, a renewal and a refund each reach the right influencer.
- The follower's offer shows on the paywall after a claim.
- The commission is counted on the full price, as the docs say.

**Settings to know about**

- A user can claim only within 7 days of first being seen, by default.
- The form's subdomain can be set only once.
- Going live can be done once, and deletes the sandbox data.

**Ruled out for the start**

- **Apple's offer codes:** 10 offers per subscription, no sign-up and no dashboard. RevenueCat also calls Apple's in-app redemption sheet ["extremely unstable"](https://www.revenuecat.com/docs/subscription-guidance/subscription-offers/ios-subscription-offers).
- **InfluTo:** 10% of the [sale price](https://docs.influ.to/platform/commissions), and a [$50 deposit](https://docs.influ.to/platform/wallet) that has to stay topped up.
- **Insert Affiliate's free plan:** £0 a month, all integrations, but [2 influencers and 100 transactions](https://insertaffiliate.com/#pricing). It is enough for one influencer, not for a sign-up page: the third one needs a paid plan (£20 + 10% of sales, or a fixed £50, for up to 5). Section 6 has the integration risk. One thing it documents clearly and WinWinKit doesn't is paying for [the first year of each subscription](https://docs.insertaffiliate.com/renewal-attribution-window).
- **Partnero:** $59 a month is more than the owner wants to pay now. With a 20% commission it becomes cheaper than WinWinKit from about $1,450 of sales a month, if we pay influencers through our own PayPal or Wise account.
