import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
const problems = [];
const fail = (file, message) => problems.push(`${path.relative(dist, file)}: ${message}`);

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  return (await Promise.all(entries.map((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)])))).flat();
}

function resolveLocal(url) {
  const clean = decodeURI(url.split("#")[0].split("?")[0]);
  if (!clean) return true;
  const target = path.join(dist, clean);
  return existsSync(target) && (clean.endsWith("/") ? existsSync(path.join(target, "index.html")) : true);
}

const files = (await walk(dist)).filter((file) => file.endsWith(".html"));
const ids = new Map();

for (const file of files) {
  const html = await fs.readFile(file, "utf8");
  ids.set(file, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1])));
}

for (const file of files) {
  const html = await fs.readFile(file, "utf8");
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
  const description = html.match(/<meta content="([^"]*)" name="description"|<meta name="description" content="([^"]*)"/);
  const descriptionText = description?.[1] ?? description?.[2] ?? "";
  const h1 = (html.match(/<h1[\s>]/g) ?? []).length;

  if (!title || title.length > 65) fail(file, `title length ${title.length}`);
  if (descriptionText.length < 50 || descriptionText.length > 165) fail(file, `description length ${descriptionText.length}`);
  if (h1 !== 1) fail(file, `${h1} h1`);
  if (!/rel="canonical"/.test(html)) fail(file, "no canonical");
  if (!/property="og:image"/.test(html)) fail(file, "no og:image");
  if (/href="#"/.test(html)) fail(file, 'href="#"');
  if (/[–—]/.test(html)) fail(file, "en or em dash in output");

  for (const match of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { JSON.parse(match[1]); } catch { fail(file, "invalid JSON-LD"); }
  }
  for (const match of html.matchAll(/<img\s[^>]*>/g)) {
    if (!/\salt(=|\s|>)/.test(match[0])) fail(file, `img without alt: ${match[0].slice(0, 80)}`);
  }
  for (const match of html.matchAll(/(?:src|href)="(\/[^"]*)"/g)) {
    if (match[1].startsWith("/api/")) continue;
    if (!resolveLocal(match[1])) fail(file, `missing ${match[1]}`);
  }
  for (const match of html.matchAll(/srcset="([^"]+)"/g)) {
    for (const candidate of match[1].split(",")) {
      const url = candidate.trim().split(/\s+/)[0];
      if (!resolveLocal(url)) fail(file, `missing ${url}`);
    }
  }
  for (const match of html.matchAll(/href="(\/[^"]*)?#([^"]+)"/g)) {
    const page = match[1] ? path.join(dist, match[1], match[1].endsWith("/") ? "index.html" : "") : file;
    if (ids.has(page) && !ids.get(page).has(match[2]) && match[2] !== "top") fail(file, `missing anchor #${match[2]} in ${match[1] ?? "same page"}`);
  }
}

for (const file of ["robots.txt", "sitemap.xml", "_headers", "favicon.svg", "og-image.jpg", "site.webmanifest", "404.html"]) {
  if (!existsSync(path.join(dist, file))) problems.push(`missing ${file}`);
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`${problems.length} problems`);
  process.exit(1);
}
console.log(`check passed: ${files.length} pages`);
