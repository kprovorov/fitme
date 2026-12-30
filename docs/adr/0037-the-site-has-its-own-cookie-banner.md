---
status: accepted
date: 2026-12-28
---

# The site has its own cookie banner

Cookiebot asks the marketing site's Visitors about cookies, and it reaches the page through Google Tag Manager (GTM). That is an outside service and a tag manager for one question about one tool, PostHog, which our own code already switches on and off. No law we found requires a certified consent platform for what the site does. So the site gets its own banner, with no library behind it, and the Cookie choice becomes ours to store.

GTM stays, although Cookiebot is the only tag in it today and nothing on the site needs it. It now loads only after a Visitor accepts.

The evidence, legal sources included: `docs/research/custom-cookie-banner.md`.

## Considered options

- **Our own banner (chosen).** One question and two buttons are little code. The wording, and checking it again when the site's tools change, are now our job.
- **Keep Cookiebot.** It scans for cookies and hosts a consent log, for about €15 to €30 a month. Analytics and withdrawal both depend on a service we don't control, and GTM has to load before anyone has answered.
- **An open-source library.** Another dependency that saves little with one purpose. Worth another look if the site ever needs several purposes or consent records on a server.
- **No banner, with PostHog cookieless for everyone.** The least code, but it gives up session replay and returning visitors, and it relies on an analytics exemption we don't clearly meet.
- **Remove GTM as well.** Simpler, and the research recommended it. The owner chose to keep it. That leaves room to add tags without a deployment, at the cost of the rule on new tags below.

## Consequences

- **One Cookie choice covers everything**: PostHog's cookie, session replay and GTM. The first advertising tag needs a second choice, "Marketing", and every Visitor is asked again.
- **The banner gives only the purpose, in one sentence:** we use cookies to understand how our site is used. It names no tool, and it doesn't mention that Accept also records the visit, or that Reject still measures without cookies. The owner chose this for a short banner. Only the privacy policy says those things, names PostHog and GTM and lists what is measured, so it has to stay complete, and the link to it stays in the banner. A lawyer should confirm that this is enough information before an answer.
- **Nothing goes into GTM without checking the banner and the privacy policy first.** A tag added there goes live with no code review, the policy has to name it and the banner's text has to stay true. Consent Mode is set before GTM loads, with analytics granted and advertising denied.
- **A Visitor who rejects is still counted**, without cookies: page views, clicks, time on page and how fast pages load, but no replay and no heatmaps. Only the privacy policy says so, not the banner. Whether this needs consent too isn't settled, and a lawyer should confirm it.
- **A Visitor who ignores the banner isn't counted in PostHog at all.** The banner doesn't block the page, so PostHog's numbers are always lower than the real traffic.
- **Sentry and Vercel Speed Insights run for everyone**, whatever the choice. Vercel Web Analytics is removed.
- **Every Visitor sees the banner**, wherever they are. There is no location check, so every page stays static.
- **A Cookie choice lasts 12 months**, accepted or rejected. A new tool or purpose asks again sooner, even if the banner's text stays the same; a wording fix doesn't.
- **Our stored choice is the source of truth and PostHog follows it.** Clearing PostHog's own consent leaves its identifier behind, so an expired choice has to delete that identifier too.
- **There is no consent database.** The proof is the event PostHog records on Accept, with its date and the banner's version, and Git holds the text of each version, with the privacy policy it links to. PostHog keeps events for 24 months. If that is ever cut below 12, the proof expires before the choice does.
- **Switching from Accept to Reject reloads the page**, because GTM can't be unloaded. Data already collected stays.
- **At the switch, old rejections carry over and old acceptances don't.** Those Visitors are asked again.
