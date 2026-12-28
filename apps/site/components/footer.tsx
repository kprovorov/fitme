import Image from "next/image";
import Link from "next/link";

import { footerLinks, socialLinks } from "@/lib/site";

import { AppStoreBadge } from "./app-store-badge";
import { CookieSettingsLink } from "./cookie-settings-link";
import { Container } from "./ui/container";

/** The year for the copyright line: the build year, since the site is prerendered. */
const thisYear = () => new Date().getFullYear();

const footerLinkClassName =
  "text-subhead text-foreground hover:text-primary inline-flex min-h-11 items-center transition-colors";

const Footer = () => (
  // Its end is the page's: it leaves room for the cookie banner while that
  // shows, and none without the variable (components/cookie-banner.tsx)
  <footer className="bg-card w-full border-t pt-16 pb-10 after:block after:h-(--cookie-banner-height)">
    <Container>
      <div className="flex flex-col gap-12">
        <div className="flex flex-col justify-between gap-10 lg:flex-row">
          <div className="flex flex-col items-start gap-5">
            <Link aria-label="Fitme home" href="/">
              <Image alt="Fitme" height={30} src="/logo.svg" width={100} />
            </Link>
            <p className="text-body text-muted-foreground">
              Your plan. Your lifts. Your Arnold.
            </p>
            <AppStoreBadge location="footer" />
          </div>
          <nav aria-label="Footer">
            <ul className="grid grid-cols-2 gap-x-10 sm:grid-cols-3">
              {footerLinks.map((link) => (
                <li key={link.href}>
                  <Link className={footerLinkClassName} href={link.href}>
                    {link.title}
                  </Link>
                </li>
              ))}
              <li>
                <CookieSettingsLink className={footerLinkClassName} />
              </li>
            </ul>
          </nav>
        </div>
        <div className="text-footnote text-muted-foreground flex flex-col-reverse items-start justify-between gap-6 border-t pt-8 sm:flex-row sm:items-center">
          <p>© {thisYear()} Fitme. Made for your next workout.</p>
          {socialLinks.length > 0 ? (
            <ul className="flex items-center gap-2">
              {socialLinks.map((link) => (
                <li key={link.id}>
                  <a
                    aria-label={link.label}
                    className="group hover:border-muted-foreground flex size-11 items-center justify-center rounded-full border transition-colors"
                    href={link.href}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    <Image
                      alt=""
                      className="opacity-60 transition-opacity group-hover:opacity-100"
                      height={16}
                      src={`/social/${link.id}.icon.svg`}
                      width={16}
                    />
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </Container>
  </footer>
);

export default Footer;
