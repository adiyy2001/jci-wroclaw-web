# JCI Wrocław website

Static site built from Nunjucks templates, SCSS and vanilla JS, served by a Cloudflare Worker with static assets.

## Commands

- `npm run build` renders `src/` into `dist/` (pages, AVIF and WebP images, inlined CSS, bundled JS, sitemap, robots, headers)
- `npm run check` validates `dist/` (titles, descriptions, one h1, canonical, JSON-LD, links, anchors, image alts)
- `npm run deploy` builds and deploys with wrangler (needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`)

## Environment

- `SITE_URL` absolute origin used for canonical, Open Graph, JSON-LD and sitemap
- `INDEXABLE=1` turns off `noindex` (only for the production domain)

Worker secrets for forms: `RESEND_API_KEY`, `CONTACT_TO`, `MAIL_FROM`. Without them `/api/contact` and `/api/newsletter` answer 503.

## Content

- `src/data/site.json` organisation data, Meetup link, donation details, social profiles
- `src/data/events.json` upcoming and past meetups (also emitted as Event JSON-LD)
- `src/data/members.json`, `src/data/partners.json`
- `src/content/blog/*.md` blog posts with front matter
- `src/assets/img` source photos; EXIF and GPS data are stripped at build time
