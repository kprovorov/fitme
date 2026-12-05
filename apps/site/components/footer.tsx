import Image from "next/image";
import Link from "next/link";

import { footerColumns, socialLinks } from "@/lib/site";

const Footer = () => (
  <div className="container">
    <footer className="site-footer">
      <div>
        <Link aria-label="Fitme home" href="/">
          <Image alt="" height={35} src="/logo-black.svg" width={113} />
        </Link>
        <p className="footer-desc">
          Fitme is an intelligent workout tracker &amp; planner. Create a plan,
          log your lifts, and train smarter.
        </p>
      </div>

      {footerColumns.map((column) => (
        <div key={column.title}>
          <p className="footer-col-title">{column.title}</p>
          <ul className="footer-links">
            {column.links.map((link) => (
              <li key={link.href}>
                <Link href={link.href}>{link.title}</Link>
              </li>
            ))}
          </ul>
        </div>
      ))}

      {socialLinks.length > 0 ? (
        <div>
          <p className="footer-col-title">Follow</p>
          <ul className="footer-links">
            {socialLinks.map((link) => (
              <li key={link.id}>
                <a href={link.href} rel="noopener noreferrer" target="_blank">
                  {link.title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </footer>
  </div>
);

export default Footer;
