import { IconDeviceMobile, IconGift } from "@tabler/icons-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Image from "next/image";
import { cache } from "react";

import { AppStoreBadge } from "@/components/app-store-badge";
import { CodeCopy } from "@/components/creators/code-copy";
import { QrCode } from "@/components/creators/qr-code";
import { IconTile } from "@/components/icon-tile";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import {
  deviceOf,
  findCreator,
  pageActionsFor,
  pageUrlOf,
} from "@/lib/creator-page";
import type { Creator, PageActions } from "@/lib/creator-page";
import { siteUrl } from "@/lib/site";

interface CreatorPageProps {
  params: Promise<{ code: string }>;
}

/**
 * The Creator a code belongs to, asked once per request (the metadata and the
 * page share it) and kept for as long as the Public API caches it.
 */
const creatorFor = cache((code: string) =>
  findCreator(code, { apiUrl: process.env.PUBLIC_API_URL })
);

const offer = "Your first month of Fitme Pro free on the annual plan.";

export const generateMetadata = async ({
  params,
}: CreatorPageProps): Promise<Metadata> => {
  const { code } = await params;
  const creator = await creatorFor(code);

  const shareTitle = creator
    ? `${creator.name} sent you to Fitme`
    : "Get Fitme for iPhone";

  const description = creator
    ? `Use ${creator.name}’s code ${creator.code}. ${offer} For new subscribers.`
    : "A plan built around you, a record of every set, and an AI that knows your training.";

  return {
    description,
    openGraph: {
      description,
      // The site's own images: overriding `openGraph` and `twitter` here
      // drops the ones the root layout's image files give every other page
      images: "/opengraph-image.png",
      title: shareTitle,
      url: `/with/${creator?.code ?? code}`,
    },
    // A Creator's link is for their audience, never for search engines
    robots: { follow: false, index: false },
    title: { absolute: `${shareTitle} | Fitme` },
    twitter: {
      card: "summary_large_image",
      description,
      images: "/twitter-image.png",
      title: shareTitle,
    },
  };
};

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/** A name's first character as the reader sees it, an emoji included. */
const initialOf = (name: string) => {
  const [first] = graphemes.segment(name);

  return first?.segment.toUpperCase() ?? "";
};

/** The Creator's photo, or their initial in lime without one. */
const CreatorAvatar = ({ creator }: { creator: Creator }) =>
  creator.photoUrl ? (
    <Image
      alt=""
      className="bg-secondary size-20 rounded-full object-cover"
      height={80}
      // WinWinKit hosts it, on a host the site doesn't optimize for
      src={creator.photoUrl}
      unoptimized
      width={80}
    />
  ) : (
    <span
      aria-hidden="true"
      className="bg-primary text-primary-foreground text-title-1-emphasized inline-flex size-20 items-center justify-center rounded-full"
    >
      {initialOf(creator.name)}
    </span>
  );

/** The App Store button, or on Android a word that Fitme is iPhone only. */
const GetTheApp = ({ actions }: { actions: PageActions }) => (
  <>
    {actions.appStore ? <AppStoreBadge location="creator_page" /> : null}
    {actions.iphoneOnly ? (
      <p className="text-body text-muted-foreground flex items-center gap-2">
        <IconDeviceMobile aria-hidden="true" className="size-5 shrink-0" />
        Fitme is only on iPhone for now.
      </p>
    ) : null}
  </>
);

/** On a computer: the same page on a phone, one scan away. */
const ScanToPhone = ({ url }: { url: string }) => (
  <Card className="items-center text-center" size="sm" variant="outline">
    <QrCode
      className="size-40"
      label="QR code opening this page on your phone"
      url={url}
    />
    <p className="text-subhead text-muted-foreground max-w-56 text-balance">
      On a computer? Scan this with your iPhone’s camera.
    </p>
  </Card>
);

const CreatorOffer = ({ creator }: { creator: Creator }) => (
  <div className="flex flex-col items-center gap-6 text-center">
    <CreatorAvatar creator={creator} />
    <div className="flex flex-col gap-3">
      <p className="text-footnote-emphasized text-primary uppercase">
        {creator.name} sent you
      </p>
      <h1 className="text-display-2 sm:text-display-1 font-bold tracking-tight text-balance">
        Your first month of Fitme Pro is free.
      </h1>
      <p className="text-body text-muted-foreground text-pretty">
        On the annual plan, for new subscribers. Use {creator.name}’s code when
        you sign up.
      </p>
    </div>
    <Card className="w-full text-left" size="sm">
      <div className="flex items-center gap-3">
        <IconTile icon={IconGift} tone="primary" />
        <p className="text-subhead-emphasized text-balance">
          {creator.name}’s promo code
        </p>
      </div>
      <CodeCopy code={creator.code} />
      <p className="text-footnote text-muted-foreground">
        Enter it after you sign up in the Fitme app, when it asks for a promo
        code.
      </p>
    </Card>
  </div>
);

/** The plain download page: an unknown code, or the API not answering. */
const DownloadOnly = () => (
  <div className="flex flex-col items-center gap-6 text-center">
    <Image
      alt=""
      className="rounded-2xl"
      height={72}
      src="/fitme-icon.jpg"
      width={72}
    />
    <div className="flex flex-col gap-3">
      <p className="text-footnote-emphasized text-primary uppercase">
        Fitme for iPhone
      </p>
      <h1 className="text-display-2 sm:text-display-1 font-bold tracking-tight text-balance">
        Show up with a plan.
      </h1>
      <p className="text-body text-muted-foreground text-pretty">
        A plan built around you. A record of every set. An AI that knows your
        training.
      </p>
    </div>
  </div>
);

/**
 * `/with/<code>`, the link a Creator puts in their bio (FIT-1221, ADR 0032):
 * who sent the follower, the free month, the code to copy and the App Store.
 * A code no Creator has, or a Public API that doesn't answer, shows the plain
 * download page. Not indexed and not in the sitemap.
 */
const CreatorPage = async ({ params }: CreatorPageProps) => {
  const { code } = await params;

  const [creator, requestHeaders] = await Promise.all([
    creatorFor(code),
    headers(),
  ]);

  const actions = pageActionsFor(
    deviceOf(requestHeaders.get("user-agent") ?? undefined)
  );

  const pageUrl = pageUrlOf(`/with/${creator?.code ?? code}`, {
    fallback: siteUrl,
    host: requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"),
    proto: requestHeaders.get("x-forwarded-proto"),
  });

  return (
    <section className="relative w-full overflow-hidden pt-12 pb-20 sm:pt-20">
      <div
        aria-hidden="true"
        className="bg-primary pointer-events-none absolute -top-40 left-1/2 aspect-square w-full max-w-2xl -translate-x-1/2 rounded-full opacity-10 blur-3xl"
      />
      <Container className="relative flex flex-col items-center">
        <div className="flex w-full max-w-112 flex-col items-center gap-8">
          {creator ? <CreatorOffer creator={creator} /> : <DownloadOnly />}
          <div className="flex flex-col items-center gap-3">
            <GetTheApp actions={actions} />
          </div>
          {actions.qrCode ? <ScanToPhone url={pageUrl} /> : null}
        </div>
      </Container>
    </section>
  );
};

export default CreatorPage;
