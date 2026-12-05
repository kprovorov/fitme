import type { Metadata } from "next";
import Link from "next/link";

import { LegalPage } from "@/components/legal-page";
import { supportEmail } from "@/lib/site";

const description =
  "Read the Fitme Terms of Service covering fitness and AI features, ChatGPT connections, mobile subscriptions, privacy, and your consumer rights.";

export const metadata: Metadata = {
  alternates: { canonical: "/terms" },
  description,
  openGraph: { description, title: "Terms of Service", url: "/terms" },
  title: "Terms of Service",
};

const TermsOfServicePage = () => (
  <LegalPage
    eyebrow="Fitme / Terms of service"
    title="Fitme Terms of Service"
    updated="Last updated: 1 November 2026"
  >
    <p>
      These Terms govern your use of the Fitme mobile application, website, and
      connections to services such as ChatGPT (together, “Fitme”). Fitme is
      provided by <strong>Kyrylo Provorov</strong> (“we,” “us,” or “our”).
    </p>
    <p>
      You can contact us at <strong>{supportEmail}</strong> or through{" "}
      <Link href="/support">our support page</Link>.
    </p>
    <p>
      By using Fitme, you agree to these Terms. If you do not agree, please do
      not use the service.
    </p>

    <h2>1. Using Fitme</h2>
    <p>
      Fitme helps you create and manage training plans, find exercise
      information, record workouts, and review your training history. Some
      features use artificial intelligence.
    </p>
    <p>
      You must meet any applicable age and consent requirements to use Fitme. If
      you cannot legally agree to these Terms yourself, your parent or legal
      guardian must agree on your behalf.
    </p>
    <p>
      You are responsible for keeping your account secure and providing accurate
      information. Please contact us if you suspect unauthorized access.
    </p>
    <p>
      Do not use Fitme unlawfully, access another person’s account without
      permission, interfere with the service, or attempt to bypass its security
      or access controls.
    </p>

    <h2>2. Fitness information and AI features</h2>
    <p>
      Fitme provides general fitness information. It does not provide medical
      advice, diagnosis, treatment, or emergency services, and it does not
      replace a qualified healthcare professional or trainer.
    </p>
    <p>
      AI-generated plans and responses may contain mistakes or be unsuitable for
      your circumstances. Review exercise instructions, training plans, and
      suggested changes before following them.
    </p>
    <p>
      Choose exercises and weights appropriate to your abilities and
      circumstances. Seek qualified advice when needed, particularly if you have
      an injury, medical condition, or concerns about exercising safely.
    </p>
    <p>
      We do not guarantee particular fitness, health, or performance results.
    </p>

    <h2>3. Connecting Fitme to ChatGPT</h2>
    <p>
      Using the Fitme connection requires a Fitme account and authentication.
      Once connected, ChatGPT can use Fitme’s available tools to retrieve
      information and carry out requests, such as managing training plans,
      recording sets, and reviewing workout history.
    </p>
    <p>
      Changes made through ChatGPT affect the same Fitme records used by the
      mobile app. In particular:
    </p>
    <ul>
      <li>Creating a training plan makes it your active plan.</li>
      <li>Replacing a plan’s workouts recreates those workouts.</li>
      <li>
        Updating an existing logged set can overwrite its recorded values.
      </li>
      <li>
        Deleting a workout session removes that session and its associated sets.
      </li>
    </ul>
    <p>
      Review requested changes and any confirmation prompts carefully. Check the
      results of important actions in Fitme.
    </p>
    <p>
      The Fitme ChatGPT connection currently has no paid features or purchases.
      Mobile subscriptions are separate. Access to ChatGPT is subject to
      OpenAI’s own terms, availability, and any applicable charges.
    </p>

    <h2>4. Mobile subscriptions and purchases</h2>
    <p>
      Fitme may offer paid features through mobile app subscriptions. The
      purchase screen explains the applicable price, features, billing period,
      trial conditions, and renewal terms before you purchase.
    </p>
    <p>
      Where a subscription automatically renews, you can manage or cancel
      renewal through the store or payment service where you purchased it.
      Deleting Fitme or disconnecting ChatGPT does not itself cancel a
      subscription.
    </p>
    <p>
      Cancellation, refunds, and any withdrawal rights are subject to applicable
      law and the relevant purchase terms. Nothing in these Terms limits rights
      you have under consumer protection law.
    </p>

    <h2>5. Your content and privacy</h2>
    <p>
      You retain any rights you have in information and content you provide to
      Fitme. You permit us to process that information as necessary to provide
      the features you use, including sending requested information to a service
      you connect.
    </p>
    <p>
      Our <Link href="/privacy">Privacy Policy</Link> explains how we collect,
      use, share, retain, and delete personal information.
    </p>
    <p>
      Disconnecting Fitme from ChatGPT does not delete your Fitme account or
      training records. It also does not delete information already shared with
      ChatGPT. You can request help with account deletion or your personal
      information through our support channels.
    </p>

    <h2>6. Fitme’s intellectual property</h2>
    <p>
      Fitme’s software, branding, and original materials belong to us or our
      licensors. These Terms give you permission to use them as part of your
      permitted use of Fitme; they do not transfer ownership.
    </p>
    <p>
      This does not limit your rights in your own content or any rights granted
      by applicable law or open-source licenses.
    </p>

    <h2>7. Availability, changes, and account restrictions</h2>
    <p>
      Fitme may occasionally be unavailable because of maintenance, technical
      problems, or issues affecting third-party services.
    </p>
    <p>
      We may update the service to improve it, address security issues, or
      comply with legal requirements. Changes affecting paid features remain
      subject to your purchase terms and applicable law.
    </p>
    <p>
      We may restrict or suspend access when reasonably necessary to address
      misuse, a material breach of these Terms, security risks, or legal
      requirements. Where reasonably possible and lawful, we will explain the
      restriction and how to contact us about it.
    </p>
    <p>You may stop using Fitme at any time.</p>

    <h2>8. Responsibility and consumer rights</h2>
    <p>
      We will provide Fitme with reasonable care and skill. AI outputs, exercise
      information, and third-party services may nevertheless contain errors or
      experience interruptions.
    </p>
    <p>
      Nothing in these Terms excludes or limits liability that cannot lawfully
      be excluded or limited, including liability for fraud or death or personal
      injury caused by negligence.
    </p>
    <p>
      Your mandatory consumer rights, including any applicable rights to
      remedies, refunds, or compensation, remain unaffected.
    </p>

    <h2>9. Changes to these Terms</h2>
    <p>
      We may update these Terms to reflect changes to Fitme or legal
      requirements. We will publish the revised Terms with an updated date and
      provide any notice or obtain any agreement required by law.
    </p>
    <p>
      Material changes will not apply retroactively to resolve an existing
      dispute.
    </p>

    <h2>10. Questions and disputes</h2>
    <p>
      Please contact <strong>{supportEmail}</strong> if you have a question,
      complaint, or dispute so we can try to resolve it.
    </p>
    <p>
      These Terms do not require you to use binding arbitration or give up
      access to courts, consumer authorities, or other remedies available under
      applicable law.
    </p>
  </LegalPage>
);

export default TermsOfServicePage;
