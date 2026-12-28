# @fitme/site

Marketing site for Fitme (fitmeproject.com): landing page, plugins, MCP guide, blog, support, privacy policy and terms.

```bash
scripts/with-dev-env.sh Site -- pnpm dev:site   # next dev on :3001, with Infisical dev's /Site values (from the repo root)
pnpm site build      # next build
scripts/with-check-lock.sh pnpm site test:browser   # builds it as production and tests it in a real browser (browser-tests/)
```

`.env.example` lists the variables it reads; their values come from Infisical `dev` `/Site` (see [Secrets](../../docs/agents/secrets.md)).

- Blog posts are Markdown (`.md`) or MDX (`.mdx`) files in `blog/` with `title`, `summary` and `publishedAt` frontmatter; the file name is the URL slug. An optional cover image lives at `public/blog/<publishedAt>.png`.
- The privacy policy, the terms and the Creator program rules are MDX routes (`app/**/page.mdx`): edit the Markdown and the `updated` date.
- `public/.well-known/apple-app-site-association` enables universal links for the iOS app.
- PostHog requests are proxied through `/ingest` (see `next.config.ts`).
