# Can we build our own cookie banner for the site instead of using Cookiebot?

Research note, 2026-12-27. Question: can `apps/site` (fitmeproject.com) have its own cookie banner instead of Cookiebot, and should it?

**Decided on 2026-12-28 in [ADR 0037](../adr/0037-the-site-has-its-own-cookie-banner.md).** We build our own banner, and Google Tag Manager stays but loads only after a visitor accepts. This note first recommended removing GTM too. Section 6 is updated to match the decision; the rest is the research behind it.

Repo facts are cited as `path:line` at `90c06f72`. Live-site facts come from my own runs against the public site today; section 8 says how. External claims link to the primary source: legal texts, regulators, and Google's, PostHog's, Vercel's and Cookiebot's own docs. **(Inference)** marks my reading, **(lawyer)** marks what needs one, and **(unverified)** marks what I couldn't check. This isn't legal advice.

## Short answer

- **Yes, we can.** No law I found requires a third-party or certified consent platform. Google requires a certified one only from publishers serving personalised ads (AdSense, Ad Manager, AdMob), which we don't do.
- **Yes, we should: build a small banner of our own and remove Cookiebot.** The published GTM container holds exactly one tag, and that tag is Cookiebot. The only thing on the site that waits for a choice is PostHog, which our own code already switches.
- **GTM can stay if it loads only after a visitor accepts.** Removing it would be simpler; keeping it leaves room to add tags without a deployment.
- **What would change the recommendation:**
  - If session replay, heatmaps and recognising returning visitors aren't worth a banner, run PostHog cookieless for everyone and show no banner (option d). That is less work still, but it leans on an analytics exemption our setup doesn't clearly meet.
  - If Google Ads, GA4, Meta or similar tags are coming soon, keeping Cookiebot gets more attractive.
  - If nobody will own the banner's wording and re-check it when the site's tools change, pay for Cookiebot.

## 1. What needs consent today

### What the site runs

| Tool | Loaded by | On the device before a choice | After accepting | Needs consent? |
| --- | --- | --- | --- | --- |
| PostHog | `apps/site/instrumentation-client.ts:15-31` | Nothing stored, no events, though it reads its own keys. Its config and two scripts are fetched through `/ingest` | A 365-day cookie, local and session storage, session replay | **Yes** for the identifier and replay |
| PostHog after declining | same | n/a | Two local storage keys: the refusal and its time. Cookieless events go out | Disputed, see section 2 |
| Cookiebot | the GTM container | Nothing stored | A [`CookieConsent` cookie for up to 12 months](https://support.cookiebot.com/hc/en-us/articles/360003782654-Logging-and-demonstration-of-user-consents) | No: it remembers the choice (inference) |
| Google Tag Manager | `apps/site/app/layout.tsx:66` | No cookie seen. Google gets the IP address and browser details | Same | It has no other job than loading Cookiebot |
| Vercel Web Analytics | `apps/site/app/layout.tsx:79` | Sends page views. Its script reads one local storage key of its own (`__va_attribution`) | Same | Disputed, see section 2 |
| Vercel Speed Insights | `apps/site/app/layout.tsx:80` | Sends load timings | Same | Disputed, see section 2 |
| Sentry | `apps/site/instrumentation-client.ts:46` | Sends an envelope on page load | Same | Disputed, see section 2 |

No cookie at all was set before a choice.

### What the GTM container holds

I read the published [`gtm.js` for GTM-WC7P6R43](https://www.googletagmanager.com/gtm.js?id=GTM-WC7P6R43) (version 3). It has one tag, one trigger and a few built-in variables:

- The tag is Cookiebot's template, fired on consent initialisation, with Consent Mode on, IAB TCF off and no region settings.
- There is **no GA4, Google Ads, Meta or other tag**, so nothing uses the Consent Mode signals it sets.
- Its `wait_for_update` of 2,000 ms seems to have no effect: as I read the template, it only applies to region settings, and there are none **(inference)**.

This matches the privacy policy, which says GTM "loads no other tool" (`apps/site/app/privacy/page.mdx:183`).

**A public container can't show** draft changes, tag names and notes, version history, or who has access. I believe paused tags are left out too **(unverified)**. Check the GTM workspace before changing anything.

## 2. What the law asks for

The guidance used here is the version published on 2026-12-27: AEPD cookie guide (May 2024), AEPD audience measurement guide (January 2024), EDPB Guidelines 05/2020 on consent and 2/2023 on technical scope (version 2.0, 7 October 2024), the EDPB cookie banner report (January 2023), CNIL's audience measurement page (July 2025), and the ICO's storage and access guidance, which already covers the UK's 2026 change.

### Does any law require a third-party or certified platform?

**No, as far as I can find.**

- **ePrivacy Art. 5(3)** requires [consent after clear information](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:02002L0058-20091219) for storing or reading information on a device, unless it's needed to transmit a communication or strictly necessary for a service the user asked for. It names no tool.
- **GDPR Art. 7(1)** requires that we can [demonstrate consent](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016R0679). The EDPB says controllers are [free to choose the method](https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_202005_consent_en.pdf) (section 5.1).
- **Spain** matters most, because the policy names Spain as the company's country. [LSSI Art. 22.2](https://www.boe.es/buscar/act.php?id=BOE-A-2002-13758) carries the same rule. The Spanish regulator (AEPD) lists consent platforms as [one of several ways to get consent](https://www.aepd.es/guias/guia-cookies.pdf) (section 3.2.3).
- **UK:** the ICO says the method of proving consent is [for you to decide](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/how-do-we-manage-consent-in-practice/).
- **Germany** has a recognition scheme for consent services, but the law says they [_can_ be recognised](https://www.gesetze-im-internet.de/ttdsg/__26.html), not that sites must use one.

### What a compliant banner must do

| Requirement | Source |
| --- | --- |
| Block everything that needs consent until the visitor acts | [EDPB cookie banner report](https://www.edpb.europa.eu/system/files/2023-01/edpb_20230118_report_cookie_banner_taskforce_en.pdf), section 3 |
| Reject on the same layer, at the same level and as visible as Accept, with a similar control | [AEPD guide](https://www.aepd.es/guias/guia-cookies.pdf), section 3.2.3 |
| No misleading colours or contrast, and no hint that accepting is needed to browse | AEPD guide, section 3.1.2; EDPB report, sections 5 and 6 |
| No pre-ticked boxes; scrolling isn't consent | [CJEU, Planet49](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62017CJ0673); [EDPB consent guidelines](https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_202005_consent_en.pdf), para. 86 |
| A separate choice per purpose | EDPB consent guidelines, section 3.1.3 |
| Say who, what for, how long the cookies last and whether third parties can read them | ePrivacy Art. 5(3); Planet49, ruling 3; AEPD guide, section 3.1.1 |
| Withdraw at any time, as easily as accepting. A link in a visible, standard place is enough; a floating icon can't be demanded | GDPR Art. 7(3); EDPB report, section 9 |
| Be able to prove consent, without collecting more than needed | GDPR Art. 7(1); EDPB consent guidelines, section 5.1 |
| Ask again at sensible intervals. AEPD good practice: consent lasts at most 24 months, and the choice is remembered meanwhile | AEPD guide, section 3.2.8 |
| Ask again if the purposes change | EDPB consent guidelines, para. 110 |
| Usable by everyone, as far as possible | [ICO](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/how-do-we-manage-consent-in-practice/) |

On accessibility, the European Accessibility Act [exempts microenterprises providing services](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32019L0882) (Art. 4(5)). Whether the Act reaches a marketing site at all, and whether that exemption covers us, I didn't settle **(lawyer)**. We should build to WCAG AA either way.

**What's at stake in Spain:** breaching Art. 22.2 is a minor infringement, with a [fine of up to €30,000](https://www.boe.es/buscar/act.php?id=BOE-A-2002-13758). A repeat within three years is a serious one, at €30,001 to €150,000. GDPR fines for the data processing are separate.

### Does "cookieless" avoid consent?

**Not automatically.** The EDPB reads Art. 5(3) broadly. JavaScript that tells the browser to send information back ["clearly falls within the scope"](https://www.edpb.europa.eu/system/files/2024-10/edpb_guidelines_202302_technical_scope_art_53_eprivacydirective_v2_en_0.pdf) (para. 33), even if nothing is stored. That reasoning reaches PostHog's cookieless mode, Vercel's scripts and Sentry **(inference)**. The same guidelines say they don't decide exemptions (para. 56), so the question becomes whether an exemption applies.

| Exemption | Main conditions | Do we fit? |
| --- | --- | --- |
| [AEPD audience measurement](https://www.aepd.es/guias/guia-cookies-analiticas-externas.pdf) (January 2024) | Only measuring this site's audience, only anonymous statistics, no matching with other processing, nothing passed to third parties, a processor contract that bans reuse, lawful transfers, and a documented assessment | **Unclear.** The data points mostly match its list (pages, referrer, device, clicks, area). Against us: event-level data, US hosting, and one PostHog project shared with the app's identified users |
| [CNIL audience measurement](https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies-solutions-pour-les-outils-de-mesure-daudience) (July 2025) | Much the same | Same doubts |
| [UK statistical purposes](https://www.legislation.gov.uk/uksi/2003/2426/schedule/A1), in force since 5 February 2026 | Only to improve the service, clear information, and a simple, free way to object | Closer for cookieless counting. We'd need a way to object, which we lack |

**Replay never fits.** The ICO lists [recordings of individual visitors](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/what-are-the-exceptions/) as needing consent, and it isn't on the AEPD's list of exempt measurements.

**This doubt isn't new.** Today's design already counts people who _decline_, cookielessly, and runs Vercel's scripts for everyone. A new banner neither adds that risk nor removes it **(lawyer)**.

### Outside Europe

- **California:** the CCPA applies above [thresholds](https://oag.ca.gov/privacy/ccpa) such as $25 million revenue or 100,000 residents' data. It gives a right to opt out of _selling or sharing_ data, including through the Global Privacy Control signal. It isn't a consent-first rule. I didn't review other US states.
- **Consent that Cookiebot implies outside the EU** is a weak basis for a company in Spain, because the GDPR covers processing by a company [established in the EU wherever it takes place](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016R0679) (Art. 3(1)) **(lawyer)**.

### What is about to change

The EU's Digital Omnibus would relax this, but it isn't law.

- The Commission proposed letting a site [measure its own audience without consent](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:52025PC0837), with a one-click refusal and no asking again for six months after one.
- The Council agreed its position on [21 October 2026](https://www.consilium.europa.eu/en/press/press-releases/2026/10/21/digital-rulebook-council-agrees-position-to-simplify-data-protection-privacy-and-cyber-reporting-rules/). It keeps the rules in the ePrivacy Directive and also exempts audience measurement. Its [text](https://data.consilium.europa.eu/doc/document/ST-14756-2026-INIT/en/pdf) wants the results anonymous and not combined with other data (recital 44d).
- Parliament is still [awaiting a committee decision](https://oeil.europarl.europa.eu/oeil/en/procedure-file?reference=2025/0360%28COD%29).

If it passes, option (d) gets safer. Replay would still need consent **(inference)**.

## 3. What Google asks for

**With today's container, nothing.** No Google advertising or analytics tag runs. This section matters only if one is added.

| Case | Certified platform needed? |
| --- | --- |
| We show ads through AdSense, Ad Manager or AdMob, personalised, in the EEA, UK or Switzerland | **Yes**, [Google-certified and on the IAB TCF](https://support.google.com/adsense/answer/13554116?hl=en) |
| We advertise or measure with Google Ads or GA4 | **No.** Google [doesn't require advertisers to use a partner platform](https://www.google.com/about/company/user-consent-policy-help/), and documents [building your own banner](https://support.google.com/google-ads/answer/13695607?hl=en) with Consent Mode |

Advertisers must still pass the visitor's choices to Google and keep records: [at least the text and choices shown, and the date and time of consent](https://www.google.com/about/company/user-consent-policy-help/).

**How a custom banner would drive Consent Mode**, per [Google's guide](https://developers.google.com/tag-platform/security/guides/consent):

1. Set the defaults before the GTM snippet. Google says the order is vital.
2. Send an update as soon as the visitor chooses, on the same page. Consent Mode doesn't save choices, so also send it on every later page.
3. Use `wait_for_update` (milliseconds) if the banner loads late. A banner in our own bundle that reads its choice in an inline script doesn't need it **(inference)**.
4. Defaults can be set by region, and the most specific region wins.

```html
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag() {
    dataLayer.push(arguments);
  }
  gtag("consent", "default", {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    analytics_storage: "denied",
  });
</script>
<!-- then GTM; later: gtag('consent', 'update', { analytics_storage: 'granted' }) -->
```

- `ad_user_data` covers sending user data to Google for advertising, and `ad_personalization` covers [personalised advertising](https://support.google.com/google-ads/answer/13695607?hl=en).
- For a banner used with GTM, Google recommends [a consent template inside the container](https://developers.google.com/tag-platform/security/guides/consent), using `setDefaultConsentState` and `updateConsentState`. The inline version is its fallback.
- Don't use the `dataLayer` prop of `@next/third-parties` for this. It pushes a plain object, not the `arguments` object `gtag` sends **(inference from its source)**.

**Tags tied to Cookiebot:** we have none to change. In general, Google's tags read Consent Mode themselves, other tags need a consent check added in GTM, and triggers on Cookiebot's own events (`cookie_consent_update`, `cookie_consent_statistics`) would need new ones.

## 4. What Cookiebot does for us

| Feature | Do we use it? | If we leave |
| --- | --- | --- |
| Banner and reopening it | Yes | Build it |
| [Consent log](https://support.cookiebot.com/hc/en-us/articles/360003782654-Logging-and-demonstration-of-user-consents): shortened IP, time, browser, URL, random key, choice | Yes | Needs a replacement (section 6) |
| [Automatic blocking](https://support.cookiebot.com/hc/en-us/articles/11438730619804-How-does-auto-blocking-work) | **Not effectively.** Cookiebot says it must load first and never `async`; ours arrives through GTM, which loads it asynchronously (inference) | Nothing lost: our code gates PostHog |
| Cookie scanning | It scanned us on 11 December | A manual check whenever the site's tools change |
| Cookie declaration on a page | No, none is embedded | Nothing |
| Location-based banner | The code handles implied consent (`cookie-consent.ts:26-27`). The account's settings aren't visible | Show everyone the banner |
| Translations | English and Spanish are configured; the site is English only | English only |
| Asking again after 12 months | Yes | One date check |
| Consent Mode | On, with nothing using it | Nothing |

It also weighs something: about 120 KB compressed for GTM and 39 KB for Cookiebot's main script, on every page.

**Cost, from [today's pricing page](https://www.cookiebot.com/en/pricing/)** (per domain, monthly billing; about 10% less billed yearly):

| Plan | Subpages | Price per month |
| --- | --- | --- |
| Free | up to 50, one domain | €0, without Premium features such as [custom banner colours and extra languages](https://support.cookiebot.com/hc/en-us/articles/360003807613-How-can-I-get-a-Free-subscription) |
| Lite | up to 50, one domain | €7 |
| Small | up to 350 | €15 |
| Medium | up to 3,500 | €30 |

- Our sitemap lists **54 pages**, and the blog keeps growing. That is over the 50 limit for Free and Lite, though Cookiebot bills on its own scanner's count, which I can't see.
- The page contradicts itself about us. The table offers Small at €15, but its FAQ says accounts with one to three domains pay **Medium, €30**. Expect €15 to €30 a month.
- Our banner is set up with custom colours and two languages, and the Free plan would drop both.
- I couldn't see which plan we're on.

## 5. Options

|  | (a) Keep Cookiebot | (b) Our own banner | (c) Our UI on an open-source library | (d) No banner |
| --- | --- | --- | --- | --- |
| **Effort** | Smallest: nothing to build | One modest PR plus manual clean-up | About the same as (b), plus a dependency | Smallest code change: delete things |
| **Legal risk** | Low once it shows. Implied consent abroad is doubtful | Low if it meets section 2. Mistakes are ours | Same as (b) | **Highest:** rests on the exemption |
| **We lose** | €15-30 a month, page weight, control over design | Scanning and a hosted log | Same as (b) | Replay, returning visitors, multi-day journeys |
| **Upkeep** | Account, billing, scanner results | Re-check text and tools when either changes | Same, plus library updates | Re-check the exemption as the law moves |

**(a) Keep Cookiebot.** The best choice if ad tags are coming. But it's an outside service that analytics and withdrawal both depend on. If we kept it, we'd need a check that the banner shows, and could drop GTM by loading Cookiebot's script directly.

**(b) Our own banner. Recommended, and chosen.** Its main weakness is that any banner loses the visitors who ignore it: PostHog counts nobody until they answer. Still, we have one tool to gate and one real choice to offer. The PostHog wiring, the footer link and the settings button already exist.

**(c) A library.** Checked on npm and GitHub today:

| Library | Licence | Latest release | Fit |
| --- | --- | --- | --- |
| [vanilla-cookieconsent](https://github.com/orestbida/cookieconsent) | MIT | 3.3.1, 2026-12-05 | Best of these for a simple site. [Consent Mode guide](https://cookieconsent.orestbida.com/advanced/google-consent-mode.html) |
| [c15t](https://github.com/c15t/c15t) | Apache-2.0 | 3.4.0, 2026-12-23 | Next.js, PostHog, regions and Consent Mode v2 built in, but consent records need its backend, self-hosted or paid |
| [tarteaucitron.js](https://github.com/AmauriC/tarteaucitron.js) | MIT | 1.40.0, 2026-12-21 | Active |
| [Klaro](https://github.com/kiprotect/klaro) | BSD-3-Clause | npm 0.7.21, March 2024 | Looks stale |
| [Osano cookieconsent](https://github.com/osano/cookieconsent) | MIT | 3.1.1, May 2019 | Old release |

I didn't check Consent Mode support in the last three. With one purpose and two buttons, a library saves little **(inference)**. Choose c15t if we later need several purposes, regions and server-side records.

**(d) No banner.** Set PostHog to `cookieless_mode: "always"` and delete Cookiebot, GTM and the consent code. PostHog says this mode [doesn't need a cookie banner](https://posthog.com/docs/privacy/data-collection), but that's a vendor's claim, and section 2 shows why it's not certain. Vercel likewise describes its analytics as [anonymous and without third-party cookies](https://vercel.com/docs/analytics/privacy-policy), which doesn't settle Art. 5(3). To do it properly:

- Put the site in its own PostHog project, ideally in the EU, apart from the app's users.
- Turn heatmaps off, and confirm the processor contract bans reuse.
- Write the assessment the AEPD asks for, and offer a way to object.
- Decide the same question for Vercel's two scripts and Sentry.

**A tempting shortcut to avoid:** PostHog can count visitors cookielessly _before_ they answer (`opt_out_capturing_by_default`). It recovers numbers from people who ignore the banner, but takes on option (d)'s risk while still showing a banner.

## 6. What we're building

### Behaviour

- **Two equal buttons**, Accept and Reject, in the same style, with no X. The bar sits at the bottom, doesn't block the page and stays until it's answered.
- **The text:**

  > We use cookies to understand how our site is used. [Privacy Policy]
  >
  > [Reject] [Accept]

  It gives only the purpose. It names no tool, and it doesn't mention the recorded visits after Accept or the measuring without cookies after Reject: the owner chose a short banner. The privacy policy behind the link covers both, names PostHog and Google Tag Manager and lists what is measured. Section 2 lists what a Visitor should be told before they answer; whether one sentence and a link are enough is a question for a lawyer **(lawyer)**. "Cookies on Fitme" is the banner's name for screen readers, not a visible heading.

- **One purpose, "Analytics"**: PostHog's cookie, session replay and GTM. A cautious reading would give session replay its own switch **(lawyer)**. The first advertising tag adds a second purpose, "Marketing", and asks everyone again.
- **After Reject**, PostHog counts without cookies: page views, clicks, time on page and page speed (its `$web_vitals` events). Heatmaps are off for these visitors.
- **Accessible**: keyboard reachable, visible focus, readable by screen readers, and never covering the focused element.
- **Shown to everyone, with no location check.** This is the simplest rule that fits a Spanish company, and every page stays static.
- **Shown on previews and locally too**, where PostHog still doesn't run.
- **"Cookie settings" in the footer** opens the banner again. Going from Accept to Reject deletes PostHog's identifier, stops the recording and reloads the page, because GTM can't be unloaded.

### Files

| File | Change |
| --- | --- |
| `lib/cookie-consent.ts` | Replace the Cookiebot reader with our own stored choice and a change event. Keep the PostHog-following logic |
| `components/cookie-banner.tsx` | New: the banner |
| `components/cookie-settings-link.tsx`, `cookie-settings-button.tsx` | Open our banner. The "couldn't load" fallback goes |
| `app/layout.tsx` | Add the banner, load `GoogleTagManager` only after Accept with Consent Mode set first, remove Vercel's `Analytics` |
| `instrumentation-client.ts` | Follow our choice |
| `app/privacy/page.mdx` | See below |
| `__tests__/cookie-consent.test.mts`, `privacy-policy.test.mts` | See below |
| `package.json`, `AGENTS.md`, README | Drop `@vercel/analytics`; update the Analytics text |

Design comes from Juice first, as our rules require.

### Google Tag Manager

- Before it loads, set Consent Mode with `analytics_storage` granted and the three advertising signals denied. It's the call in section 3, whose example denies analytics too because it runs before a choice; ours runs after Accept.
- Remove the Cookiebot tag from the container when our banner ships.
- No new tag without checking the banner and the privacy policy first.

### Storing the choice

Keep one local storage entry with the choice, its date and the banner version:

```json
{ "analytics": "granted", "at": "2027-01-10T09:00:00Z", "version": 1 }
```

- Ask again after 12 months (the AEPD's good practice is 24 at most), or when `version` goes up because a tool or purpose was added, even if the banner's text stays the same. A wording fix doesn't raise it.
- Our entry is the source of truth and PostHog follows it. When ours is missing or expired, clear PostHog's stored choice **and delete its identifier**. In posthog-js 1.467.8, `clear_opt_in_out_capturing()` only clears the consent: it leaves the identifier, and a running recorder keeps going **(read from its code, not tested)**.
- If the browser blocks storage, the banner asks again on the next page.
- Remembering a refusal should count as strictly necessary. The EDPB report recalls that cookies [keeping a user's expressed preferences](https://www.edpb.europa.eu/system/files/2023-01/edpb_20230118_report_cookie_banner_taskforce_en.pdf) should be deemed essential (section 8).
- Withdrawing already works in code: in my test, going from accepted to declined removed PostHog's cookie and stored identifiers.

### Proof of consent, without a backend

The site has no database, and it doesn't need one for this **(inference, worth a lawyer's nod)**:

- PostHog sends an `$opt_in` event when someone accepts, tied to the same identifier it then uses. Add the banner version to it: `opt_in_capturing` takes extra properties.
- Git keeps the exact text shown at each version. That matches the EDPB's example of keeping [session information plus a copy of what was shown](https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_202005_consent_en.pdf).
- PostHog keeps our events for 24 months, longer than a choice lasts.
- Refusals need no server record: only consent has to be proven.

If a lawyer wants a separate log, add a small endpoint later. It would need storage the site doesn't have.

### Existing visitors at the switch

- **Earlier refusals:** carry them over from the `CookieConsent` cookie or PostHog's stored refusal, so nobody is asked again without reason.
- **Earlier acceptances, including implied ones:** clear PostHog's stored opt-in, delete its identifier and ask again. Implied ones were never a clear action.
- Delete the `CookieConsent` cookie once read.

### If location is ever needed

Vercel adds the visitor's country to requests as [`x-vercel-ip-country`](https://vercel.com/docs/headers/request-headers). Read it in a small route handler that the banner calls only when there's no stored choice. Don't read it in the layout: that would make every page dynamic **(inference)**.

### Privacy policy

- Replace the Cookiebot section with our banner, and take Usercentrics out of the transfers paragraph.
- Say that Google Tag Manager loads only after Accept.
- Say what PostHog stores and measures after a refusal: the refusal and its time, page views, clicks, time on page and page speed.
- Remove Vercel Web Analytics.
- Add how long a choice and PostHog's cookie last (12 months and 365 days) and how consent is recorded.
- Update the date.

### Tests

- A browser test on every pull request that touches the site: the banner shows, nothing loads or is sent before a choice, and both buttons do what they say. The repo already has Playwright.
- Expired choices and older versions ask again; refusals carry over; old acceptances don't.
- The footer link opens the banner on every page.
- Accept and Reject look equal at 320 px and work by keyboard.
- One manual check on the live site at launch.

## 7. Still open, for a lawyer

- Is a banner that gives only the purpose enough, with the recorded visits and the cookieless counting left to the privacy policy?
- May we count people cookielessly after they decline?
- Do Vercel Speed Insights and Sentry fit an exemption?
- Does session replay need its own switch?
- Is PostHog's `$opt_in` event enough proof?

## 8. How this was checked

- **Live site:** Chrome through Playwright from an EU connection, 2026-12-27. Data sent to PostHog, Vercel and Sentry was intercepted in these runs. One separate page load through a scraping service, from a US location, was not, so it may have added a page view.
- **After a choice:** I ran the site's own code with a simulated Cookiebot answer. Storage and request results come from that.
- **PostHog:** read-only queries for when site events last arrived and which settings are on.
- **Nothing was changed** in GTM, Cookiebot, PostHog or any other service.

**Not verified:**

- Cookiebot's plan, region settings and how long it keeps the log.
- What visitors outside the EU see. My one attempt from a US location was inconclusive.
- Paused or draft GTM tags.
- Whether our PostHog, Vercel and Sentry contracts meet the AEPD's processor conditions.
- Other US states' laws, and national rules beyond Spain, France, Germany and the UK.
- How the Council's final text treats the six-month rule: its PDF mixes deleted and kept wording.
