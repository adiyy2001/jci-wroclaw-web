import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import * as sass from "sass";
import * as esbuild from "esbuild";
import sharp from "sharp";
import nunjucks from "nunjucks";
import matter from "gray-matter";
import { marked } from "marked";
import { minify } from "html-minifier-terser";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "src");
const dist = path.join(root, "dist");
const imageCache = path.join(root, ".cache", "img");

const siteUrl = (process.env.SITE_URL || "https://jci-wroclaw-web.adrianturbinski.workers.dev").replace(/\/$/, "");
const indexable = process.env.INDEXABLE === "1";
const timeZone = "Europe/Warsaw";
const rasterWidths = [320, 480, 640, 960, 1280, 1600];
const smallImageLimit = 200;

const readJson = async (file) => JSON.parse(await fs.readFile(path.join(src, file), "utf8"));
const hash = (content) => crypto.createHash("sha256").update(content).digest("hex").slice(0, 10);
const absolute = (url) => (/^https?:\/\//.test(url) ? url : `${siteUrl}${url.startsWith("/") ? "" : "/"}${url}`);

async function writeFile(file, content) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = await Promise.all(entries.map((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  }));
  return files.flat();
}

const plDate = (iso, options) => new Intl.DateTimeFormat("pl-PL", { timeZone, ...options }).format(new Date(iso));
const localDate = (iso) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);

function warsawOffset(iso) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(localDate(iso)).find((part) => part.type === "timeZoneName").value;
  return name === "GMT" ? "+00:00" : name.replace("GMT", "");
}

const withZone = (iso) => (iso && iso.length > 10 ? `${iso}:00${warsawOffset(iso)}` : iso);

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const glueShortWords = (text) => text.replace(/(^|[\s(„])([aiouwzAIOUWZ])\s+/g, "$1$2&nbsp;").replace(/(^|[\s(„])([aiouwzAIOUWZ])\s+/g, "$1$2&nbsp;");
const glueInHtml = (html) => html.replace(/>([^<]+)</g, (match, text) => `>${glueShortWords(text)}<`);

function createEnv(context) {
  const env = nunjucks.configure([path.join(src, "templates"), path.join(src, "pages")], {
    autoescape: true,
    throwOnUndefined: false,
    trimBlocks: true,
    lstripBlocks: true,
  });
  env.addFilter("absolute", absolute);
  env.addFilter("dayMonth", (iso) => plDate(localDate(iso), { day: "2-digit", month: "2-digit" }));
  env.addFilter("dateFull", (iso) => plDate(localDate(iso), { day: "2-digit", month: "2-digit", year: "numeric" }));
  env.addFilter("dateLong", (iso) => plDate(localDate(iso), { day: "numeric", month: "long", year: "numeric" }));
  env.addFilter("eventWhen", (iso) => {
    const date = localDate(iso);
    return `${plDate(date, { weekday: "long" })}, godz. ${plDate(date, { hour: "2-digit", minute: "2-digit" })}`;
  });
  env.addFilter("iban", (value) => String(value).replace(/^(\d{2})(\d+)$/, (m, a, b) => `${a} ${b.replace(/(\d{4})(?=\d)/g, "$1 ")}`));
  env.addFilter("nbsp", (value) => glueShortWords(escapeHtml(value)));
  env.addFilter("jsonld", (value) => JSON.stringify(value).replace(/</g, "\\u003c"));
  env.addGlobal("meetupLink", (event) => {
    const url = event?.url || context.site.meetupUrl;
    const attrs = url
      ? `href="${escapeHtml(url)}" target="_blank" rel="noopener"`
      : `href="${context.home}#wydarzenia"`;
    return new nunjucks.runtime.SafeString(attrs);
  });
  return env;
}

async function loadPosts() {
  const dir = path.join(src, "content", "blog");
  const files = (await fs.readdir(dir)).filter((file) => file.endsWith(".md"));
  const posts = await Promise.all(files.map(async (file) => {
    const { data, content } = matter(await fs.readFile(path.join(dir, file), "utf8"));
    const slug = file.replace(/\.md$/, "");
    const words = content.split(/\s+/).filter(Boolean).length;
    const date = data.date instanceof Date ? data.date.toISOString().slice(0, 10) : String(data.date);
    return {
      ...data,
      date,
      slug,
      url: `/blog/${slug}/`,
      html: glueInHtml(marked.parse(content)),
      readingTime: Math.max(1, Math.round(words / 200)),
    };
  }));
  posts.sort((a, b) => b.date.localeCompare(a.date));
  posts.forEach((post) => { post.related = posts.filter((other) => other !== post).slice(0, 3); });
  return posts;
}

function organization(site, logoUrl) {
  const address = Object.fromEntries(Object.entries(site.address).filter(([, value]) => value));
  const sameAs = Object.values(site.social).filter(Boolean);
  return {
    "@type": "NGO",
    "@id": `${siteUrl}/#organization`,
    name: site.name,
    legalName: site.legalName,
    url: `${siteUrl}/`,
    logo: absolute(logoUrl),
    image: absolute("/og-image.jpg"),
    description: site.description,
    email: site.email,
    foundingDate: site.foundingDate,
    address: { "@type": "PostalAddress", ...address },
    areaServed: { "@type": "City", name: "Wrocław" },
    identifier: site.krs ? [{ "@type": "PropertyValue", propertyID: "KRS", value: site.krs }] : undefined,
    taxID: site.nip || undefined,
    sameAs: sameAs.length ? sameAs : undefined,
    parentOrganization: { "@type": "Organization", name: site.parentOrganization.name, url: site.parentOrganization.url },
  };
}

function breadcrumbs(items) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, url], index) => ({ "@type": "ListItem", position: index + 1, name, item: absolute(url) })),
  };
}

function eventSchema(event, site) {
  return {
    "@type": "Event",
    name: event.title,
    startDate: withZone(event.start),
    endDate: withZone(event.end),
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: {
      "@type": "Place",
      name: event.venue || "Wrocław",
      address: { "@type": "PostalAddress", streetAddress: event.address || undefined, addressLocality: "Wrocław", addressCountry: "PL" },
    },
    image: [absolute("/og-image.jpg")],
    description: `Otwarte spotkanie ${site.name}. Poznaj członków, zobacz, nad czym pracujemy, i zadaj pytania o członkostwo.`,
    url: event.url || site.meetupUrl || `${siteUrl}/#wydarzenia`,
    organizer: { "@id": `${siteUrl}/#organization` },
  };
}

const graph = (...nodes) => [{ "@context": "https://schema.org", "@graph": nodes.flat().filter(Boolean) }];

async function buildStyles() {
  const { css } = sass.compile(path.join(src, "styles", "main.scss"), { style: "compressed" });
  return css;
}

async function buildScripts() {
  const result = await esbuild.build({
    entryPoints: [path.join(src, "scripts", "app.js")],
    bundle: true,
    minify: true,
    format: "iife",
    target: ["es2020"],
    legalComments: "none",
    write: false,
  });
  const code = result.outputFiles[0].contents;
  const file = `/assets/app.${hash(code)}.js`;
  await writeFile(path.join(dist, file), code);
  return file;
}

async function copyFonts() {
  const fontDir = (name) => path.join(root, "node_modules", "@fontsource", name, "files");
  const fonts = [
    ["plus-jakarta-sans", "plus-jakarta-sans-latin-400-normal.woff2", "plus-jakarta-sans-latin-400.woff2"],
    ["plus-jakarta-sans", "plus-jakarta-sans-latin-600-normal.woff2", "plus-jakarta-sans-latin-600.woff2"],
    ["plus-jakarta-sans", "plus-jakarta-sans-latin-ext-400-normal.woff2", "plus-jakarta-sans-latin-ext-400.woff2"],
    ["plus-jakarta-sans", "plus-jakarta-sans-latin-ext-600-normal.woff2", "plus-jakarta-sans-latin-ext-600.woff2"],
    ["arvo", "arvo-latin-400-normal.woff2", "arvo-latin-400.woff2"],
  ];
  await fs.mkdir(path.join(dist, "assets", "fonts"), { recursive: true });
  await Promise.all(fonts.map(([pkg, from, to]) => fs.copyFile(path.join(fontDir(pkg), from), path.join(dist, "assets", "fonts", to))));
}

async function hashStaticSvgs() {
  const map = new Map();
  const files = (await walk(path.join(src, "assets"))).filter((file) => file.endsWith(".svg"));
  await Promise.all(files.map(async (file) => {
    const content = await fs.readFile(file);
    const relative = path.relative(path.join(src, "assets"), file).split(path.sep).join("/");
    const hashed = relative.replace(/\.svg$/, `.${hash(content)}.svg`);
    await writeFile(path.join(dist, "assets", hashed), content);
    map.set(`/assets/${relative}`, `/assets/${hashed}`);
  }));
  return map;
}

async function processRaster(relative) {
  const input = path.join(src, "assets", "img", relative);
  const buffer = await fs.readFile(input);
  const meta = await sharp(buffer).metadata();
  const rotated = meta.orientation && meta.orientation >= 5;
  const width = rotated ? meta.height : meta.width;
  const height = rotated ? meta.width : meta.height;
  const small = width <= smallImageLimit;
  const widths = small ? [width] : [...rasterWidths.filter((w) => w < width), Math.min(width, 1600)].filter((w, i, all) => all.indexOf(w) === i);
  const base = relative.replace(/\.(jpe?g|png)$/i, "");
  const isPng = /\.png$/i.test(relative);
  const key = hash(Buffer.concat([buffer, Buffer.from(JSON.stringify(widths))]));
  const variants = { avif: [], webp: [], fallback: null, width, height, small };

  const emit = async (name, make) => {
    const cached = path.join(imageCache, name);
    if (!existsSync(cached)) await writeFile(cached, await make());
    await fs.mkdir(path.dirname(path.join(dist, "assets", "img", name)), { recursive: true });
    await fs.copyFile(cached, path.join(dist, "assets", "img", name));
    return `/assets/img/${name}`;
  };

  for (const w of widths) {
    const pipeline = () => sharp(buffer).rotate().resize({ width: w, withoutEnlargement: true });
    variants.avif.push([await emit(`${base}-${w}.${key}.avif`, () => pipeline().avif({ quality: 52, effort: 6 }).toBuffer()), w]);
    variants.webp.push([await emit(`${base}-${w}.${key}.webp`, () => pipeline().webp({ quality: 74, effort: 6 }).toBuffer()), w]);
  }
  const fallbackWidth = Math.min(width, 1280);
  variants.fallback = await emit(`${base}-${fallbackWidth}.${key}.${isPng ? "png" : "jpg"}`, () => {
    const pipeline = sharp(buffer).rotate().resize({ width: fallbackWidth, withoutEnlargement: true });
    return isPng ? pipeline.png({ compressionLevel: 9, palette: true }).toBuffer() : pipeline.jpeg({ quality: 76, mozjpeg: true }).toBuffer();
  });
  return variants;
}

function parseAttributes(tag) {
  const attrs = new Map();
  for (const match of tag.matchAll(/([a-zA-Z-:]+)(?:="([^"]*)")?/g)) {
    if (match[1] === "img") continue;
    attrs.set(match[1], match[2] ?? "");
  }
  return attrs;
}

async function pictureTransform(html, images) {
  const tags = [...new Set(html.match(/<img\s[^>]*src="\/assets\/img\/[^"]+\.(?:jpe?g|png)"[^>]*>/gi) ?? [])];
  for (const tag of tags) {
    const attrs = parseAttributes(tag);
    const relative = attrs.get("src").replace("/assets/img/", "");
    if (!images.has(relative)) images.set(relative, processRaster(relative));
    const variants = await images.get(relative);
    const sizes = variants.small ? `${attrs.get("width") || variants.width}px` : (attrs.get("sizes") || "100vw");
    const srcset = (list) => list.map(([url, w]) => `${url} ${w}w`).join(", ");
    attrs.delete("sizes");
    attrs.set("src", variants.fallback);
    if (!attrs.has("width") || !attrs.has("height")) {
      attrs.set("width", String(variants.width));
      attrs.set("height", String(variants.height));
    }
    if (!attrs.has("loading") && !attrs.has("fetchpriority")) attrs.set("loading", "lazy");
    if (!attrs.has("decoding")) attrs.set("decoding", attrs.has("fetchpriority") ? "sync" : "async");
    if (variants.small) attrs.set("src", variants.webp[0][0]);
    const img = `<img ${[...attrs].map(([name, value]) => (value === "" && name !== "alt" ? name : `${name}="${value}"`)).join(" ")}>`;
    const picture = variants.small ? img : `<picture><source type="image/avif" srcset="${srcset(variants.avif)}" sizes="${sizes}"><source type="image/webp" srcset="${srcset(variants.webp)}" sizes="${sizes}">${img}</picture>`;
    html = html.split(tag).join(picture);
  }
  return html;
}

async function buildIcons() {
  const shield = await fs.readFile(path.join(src, "assets", "icons", "jci-mark-shield.svg"), "utf8");
  const inner = shield.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/\s(id)="[^"]*"/g, "");
  const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#130f2d"/><g transform="translate(7.6 5) scale(1.1667)">${inner}</g></svg>`;
  await writeFile(path.join(dist, "favicon.svg"), favicon);
  const render = (size, padding = 0) => sharp(Buffer.from(favicon), { density: 600 }).resize(size - padding * 2).extend({ top: padding, bottom: padding, left: padding, right: padding, background: "#130f2d" }).png().toBuffer();
  await writeFile(path.join(dist, "favicon-32.png"), await render(32));
  await writeFile(path.join(dist, "apple-touch-icon.png"), await render(180, 18));
  await writeFile(path.join(dist, "icon-512.png"), await render(512, 48));

  const logo = await fs.readFile(path.join(src, "assets", "icons", "logo-jci-wroclaw.svg"));
  const logoPng = await sharp(logo, { density: 600 }).resize({ width: 480 }).extend({ top: 40, bottom: 40, left: 40, right: 40, background: "#130f2d" }).flatten({ background: "#130f2d" }).png().toBuffer();
  await writeFile(path.join(dist, "logo.png"), logoPng);

  const og = await sharp(path.join(src, "assets", "img", "photo-group.jpg")).rotate().resize(1200, 630, { fit: "cover", position: "attention" }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
  await writeFile(path.join(dist, "og-image.jpg"), og);
}

async function main() {
  const started = Date.now();
  await fs.rm(dist, { recursive: true, force: true });
  await fs.mkdir(dist, { recursive: true });

  const [site, events, members, partners, pages, posts] = await Promise.all([
    readJson("data/site.json"), readJson("data/events.json"), readJson("data/members.json"),
    readJson("data/partners.json"), readJson("data/pages.json"), loadPosts(),
  ]);
  const [css, js, svgMap] = await Promise.all([buildStyles(), buildScripts(), hashStaticSvgs(), copyFonts(), buildIcons()]);
  const build = { css, js, indexable, year: new Date().getFullYear() };
  const context = { site, events, members, partners, posts, build, home: "/" };
  const env = createEnv(context);
  const images = new Map();
  const org = organization(site, "/logo.png");
  const website = { "@type": "WebSite", "@id": `${siteUrl}/#website`, url: `${siteUrl}/`, name: site.name, inLanguage: "pl-PL", publisher: { "@id": `${siteUrl}/#organization` } };

  const jsonldFor = {
    index: () => graph(org, website, events.upcoming.map((event) => eventSchema(event, site))),
    czlonkowie: () => graph(breadcrumbs([["Strona główna", "/"], ["Członkowie", "/czlonkowie/"]])),
    blog: () => graph(
      { "@type": "Blog", "@id": `${siteUrl}/blog/#blog`, name: `Blog ${site.name}`, url: `${siteUrl}/blog/`, inLanguage: "pl-PL", publisher: { "@id": `${siteUrl}/#organization` } },
      breadcrumbs([["Strona główna", "/"], ["Blog", "/blog/"]]),
    ),
  };

  const renders = Object.entries(pages).map(([name, meta]) => ({
    template: `${name}.njk`,
    out: name === "index" ? "index.html" : name === "404" ? "404.html" : `${name}/index.html`,
    page: { ogImage: "/og-image.jpg", ...meta, jsonld: jsonldFor[name]?.() ?? [] },
    extra: {},
  }));

  for (const post of posts) {
    renders.push({
      template: "layouts/post.njk",
      out: `blog/${post.slug}/index.html`,
      page: {
        url: post.url,
        title: post.seoTitle || (`${post.title} | ${site.name}`.length <= 60 ? `${post.title} | ${site.name}` : post.title),
        ogTitle: post.title,
        description: post.description,
        ogType: "article",
        ogImage: `/og/${post.slug}.jpg`,
        ogImageAlt: post.imageAlt,
        published: post.date,
        jsonld: graph(
          {
            "@type": "BlogPosting",
            headline: post.title,
            description: post.description,
            datePublished: post.date,
            dateModified: post.updated || post.date,
            author: { "@type": "Person", name: post.author },
            image: [absolute(`/og/${post.slug}.jpg`)],
            publisher: { "@id": `${siteUrl}/#organization` },
            mainEntityOfPage: absolute(post.url),
            inLanguage: "pl-PL",
          },
          breadcrumbs([["Strona główna", "/"], ["Blog", "/blog/"], [post.title, post.url]]),
        ),
      },
      extra: { post },
    });
    const og = await sharp(path.join(src, "assets", "img", post.image)).rotate().resize(1200, 630, { fit: "cover", position: "attention" }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
    await writeFile(path.join(dist, "og", `${post.slug}.jpg`), og);
  }

  for (const render of renders) {
    context.home = render.page.isHome ? "" : "/";
    let html = env.render(render.template, { ...context, ...render.extra, page: render.page, home: context.home });
    html = await pictureTransform(html, images);
    for (const [from, to] of svgMap) html = html.split(`"${from}"`).join(`"${to}"`);
    html = await minify(html, {
      collapseWhitespace: true,
      conservativeCollapse: true,
      removeComments: true,
      removeRedundantAttributes: true,
      minifyJS: true,
      sortAttributes: true,
    });
    await writeFile(path.join(dist, render.out), html);
  }

  const today = new Date().toISOString().slice(0, 10);
  const sitemapEntries = renders
    .filter((render) => render.page.sitemap !== false && !render.page.noindex)
    .map((render) => `<url><loc>${absolute(render.page.url)}</loc><lastmod>${render.page.published || today}</lastmod></url>`);
  await writeFile(path.join(dist, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${sitemapEntries.join("")}</urlset>\n`);

  await writeFile(path.join(dist, "robots.txt"), indexable
    ? `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`
    : "User-agent: *\nDisallow: /\n");

  await writeFile(path.join(dist, "site.webmanifest"), JSON.stringify({
    name: site.name, short_name: site.name, lang: "pl", start_url: "/", display: "browser",
    background_color: "#130f2d", theme_color: "#130f2d",
    icons: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }, { src: "/favicon.svg", sizes: "any", type: "image/svg+xml" }],
  }));

  const securityHeaders = [
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), browsing-topics=()",
    "  X-Frame-Options: DENY",
    "  Strict-Transport-Security: max-age=31536000; includeSubDomains",
    ...(indexable ? [] : ["  X-Robots-Tag: noindex, nofollow"]),
  ];
  await writeFile(path.join(dist, "_headers"), [
    "/*", ...securityHeaders, "",
    "/assets/*", "  Cache-Control: public, max-age=31536000, immutable", "",
    "/og/*", "  Cache-Control: public, max-age=86400", "",
  ].join("\n"));

  const files = await walk(dist);
  const total = (await Promise.all(files.map((file) => fs.stat(file)))).reduce((sum, stat) => sum + stat.size, 0);
  console.log(`built ${renders.length} pages, ${images.size} images, ${files.length} files, ${(total / 1024 / 1024).toFixed(1)} MB, ${((Date.now() - started) / 1000).toFixed(1)} s, ${indexable ? "indexable" : "noindex"} at ${siteUrl}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
