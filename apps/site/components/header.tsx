import Image from "next/image";
import Link from "next/link";

import { appStoreUrl, navLinks } from "@/lib/site";

const Header = () => (
  <div className="container">
    <header className="site-header">
      <Link aria-label="Fitme home" className="wordmark-link" href="/">
        <Image alt="" height={38} priority src="/logo-black.svg" width={123} />
      </Link>

      <nav aria-label="Primary" className="nav-links">
        {navLinks.map((link) => (
          <Link href={link.href} key={link.href}>
            {link.title}
          </Link>
        ))}
      </nav>

      <a className="btn-download-nav" href={appStoreUrl}>
        Download App
      </a>
    </header>
  </div>
);

export default Header;
