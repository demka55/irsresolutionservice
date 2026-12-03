/**
 * On-demand employer pages for the Form 5500 Benefits Lookup.
 *
 * Nothing is pre-rendered. The first request for an employer renders its page
 * here; the CDN then serves that HTML to everyone else without invoking this
 * function again. So all 67,000 employers have a real, crawlable page, while
 * the deploy only ever contains the data files.
 *
 * Routed by the `config.path` export below — no netlify.toml redirect needed.
 */

import { makeTemplates, expandPayload, shardCandidates } from '../../scripts/lib/page-template.mjs';

const BASE = '/form-5500-benefits-lookup';

/**
 * Canonical URLs must always point at the production domain, never at a
 * deploy-preview or *.netlify.app host. Data, by contrast, is fetched from
 * whichever host served the request, so previews read their own build.
 */
const CANONICAL_ORIGIN = (process.env.SITE_ORIGIN || 'https://irsresolutionservice.com')
  .replace(/\/$/, '');

/** Warm invocations reuse these; a cold start refetches. */
let metaCache = null;
const shardCache = new Map();

async function getJson(origin, pathname) {
  const res = await fetch(`${origin}${pathname}`);
  if (!res.ok) throw new Error(`${pathname} -> HTTP ${res.status}`);
  return res.json();
}

async function getMeta(origin) {
  if (!metaCache) metaCache = await getJson(origin, `${BASE}/data/meta.json`);
  return metaCache;
}

async function getShard(origin, key) {
  if (!shardCache.has(key)) {
    shardCache.set(key, getJson(origin, `${BASE}/data/idx/${key}.json`).catch(() => []));
  }
  return shardCache.get(key);
}

function notFound(origin, slug) {
  const body = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Employer not found — Form 5500 Benefits Lookup</title>
<link rel="stylesheet" href="${BASE}/assets/bx.css">
</head><body>
<div class="notice-body" style="padding-top:3rem">
  <h1>No employer page for that address</h1>
  <p>Nothing in the Form 5500 data matches <code>${String(slug).replace(/[<>&"]/g, '')}</code>.
     The index only covers plans that file a Form 5500, so government plans, church plans and
     small insured plans will not appear.</p>
  <p><a href="${BASE}/">Search the full index &rarr;</a></p>
</div>
</body></html>`;
  return new Response(body, {
    status: 404,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' },
  });
}

export default async (req) => {
  const url = new URL(req.url);
  const origin = url.origin;
  const slug = decodeURIComponent(
    url.pathname.replace(`${BASE}/company/`, '').replace(/\.html$/, '').replace(/\/$/, '')
  );

  if (!slug || slug.includes('/')) return notFound(origin, slug);

  let meta;
  try {
    meta = await getMeta(origin);
  } catch {
    return new Response('Benefits index is not built yet.', {
      status: 503,
      headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' },
    });
  }

  // Work out which shard files could hold this slug, then look through them.
  let record = null;
  for (const key of shardCandidates(slug, meta.shards)) {
    const list = await getShard(origin, key);
    const hit = list.find((x) => x.s === slug);
    if (hit) { record = hit; break; }
  }
  if (!record) return notFound(origin, slug);

  const { employerPageHtml } = makeTemplates({ base: BASE, origin: CANONICAL_ORIGIN });
  const html = employerPageHtml(expandPayload(record), meta);

  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      // Browsers revalidate; the CDN holds it for a month, which matches how
      // often the underlying DOL data is rebuilt.
      'cache-control': 'public, max-age=0, must-revalidate',
      'netlify-cdn-cache-control': 'public, s-maxage=2592000, stale-while-revalidate=604800, durable',
      'cache-tag': 'form5500,form5500-company',
    },
  });
};

export const config = {
  path: `${BASE}/company/:slug`,
};
