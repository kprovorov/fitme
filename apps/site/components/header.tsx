import { IconArrowRight } from "@tabler/icons-react";
import Image from "next/image";
import Link from "next/link";

import { navLinks } from "@/lib/site";

import { AppStoreLink } from "./app-store-link";
import { MobileMenu } from "./mobile-menu";
import { Button } from "./ui/button";
import { Container } from "./ui/container";

const Header = () => (
  <header className="bg-background/90 sticky top-0 z-50 w-full border-b backdrop-blur-md">
    <Container>
      <div className="flex h-16 items-center justify-between gap-6">
        <Link aria-label="Fitme home" className="shrink-0" href="/">
          <Image alt="Fitme" height={30} priority src="/logo.svg" width={100} />
        </Link>
        <nav aria-label="Main" className="hidden md:block">
          <ul className="flex items-center gap-8">
            {navLinks.map((link) => (
              <li key={link.href}>
                <Link
                  className="text-subhead text-muted-foreground hover:text-foreground transition-colors"
                  href={link.href}
                >
                  {link.title}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center gap-1">
          <span className="hidden sm:block">
            <Button
              asChild
              icon={IconArrowRight}
              iconPosition="trailing"
              size="default"
            >
              <AppStoreLink location="header">Get Fitme</AppStoreLink>
            </Button>
          </span>
          <MobileMenu />
        </div>
      </div>
    </Container>
  </header>
);

export default Header;
