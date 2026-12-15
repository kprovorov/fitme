import type { Metadata } from "next";
import Link from "next/link";

import { LegalPage } from "@/components/legal-page";
import { supportEmail } from "@/lib/site";

const description =
  "The rules of the Fitme Creator program: what you earn, how you get paid, what isn't allowed and how to tell your audience.";

export const metadata: Metadata = {
  alternates: { canonical: "/creators/terms" },
  description,
  openGraph: {
    description,
    title: "Creator program rules",
    url: "/creators/terms",
  },
  title: "Creator program rules",
};

/**
 * The rules of the Creator program (FIT-1214, ADR 0032). Nothing links here
 * and it isn't in the sitemap until the creators page launches.
 */
const CreatorTermsPage = () => (
  <LegalPage
    eyebrow="Fitme / Creator program"
    title="Rules for Creators"
    updated="Last updated: 15 December 2026"
  >
    <p>
      These rules are for Creators: people Fitme has accepted to share their own
      promo code with their audience. They take about two minutes to read.
      Applying to the program means you accept them.
    </p>

    <h2>What you earn</h2>
    <ul>
      <li>
        You earn <strong>20% of the full price</strong> of every Fitme Pro
        payment made by a customer who entered your code: the first payment and
        every renewal, monthly or annual.
      </li>
      <li>
        You keep earning for as long as that customer keeps paying on the same
        Fitme account.
      </li>
      <li>A free trial earns nothing until the customer pays for it.</li>
      <li>
        Only people who have never paid for Fitme Pro can use a code. Each
        person can use one code, and the first one they enter is final.
      </li>
      <li>If a payment is refunded, your share of it is taken back.</li>
      <li>
        If a customer deletes their Fitme account, earnings from them that
        haven’t been paid out yet are lost, and their later renewals don’t
        count.
      </li>
    </ul>

    <h2>How you get paid</h2>
    <ul>
      <li>
        Payouts are monthly, through WinWinKit, once you have at least $20.
      </li>
      <li>Earnings are held for 14 days before they can be paid out.</li>
      <li>You choose to be paid by Stripe, Wise or PayPal.</li>
      <li>Fitme confirms each payout before it is sent.</li>
      <li>Taxes on your earnings are yours to pay.</li>
    </ul>

    <h2>If the program changes</h2>
    <ul>
      <li>
        If we lower the rate, the new rate applies only to customers who enter
        your code after the change. Customers you already brought stay at 20%.
      </li>
      <li>
        If we close the program, you keep earning from the customers you already
        brought.
      </li>
    </ul>

    <h2>What isn’t allowed</h2>
    <ul>
      <li>Using your own code.</li>
      <li>Posting your code on coupon or deal sites.</li>
      <li>Running ads on the name Fitme.</li>
      <li>Fake reviews.</li>
      <li>Spam.</li>
      <li>Promising health or weight-loss results.</li>
    </ul>

    <h2>Tell your audience you earn from it</h2>
    <p>
      Say clearly, next to your code, that you earn money when people use it.
      Say it in the video or post itself and beside the link, not only in a
      hashtag. For example:
    </p>
    <blockquote>
      <p>
        I earn a share when you subscribe with my code MIKE, at no extra cost to
        you.
      </p>
    </blockquote>

    <h2>Approval and removal</h2>
    <p>
      Fitme approves each Creator. If you break these rules, we can remove you
      from the program. Your code then stops working and your earnings stop.
    </p>

    <h2>Contact us</h2>
    <p>
      Questions about the program? Write to <strong>{supportEmail}</strong> or
      use <Link href="/support">our support page</Link>.
    </p>
  </LegalPage>
);

export default CreatorTermsPage;
