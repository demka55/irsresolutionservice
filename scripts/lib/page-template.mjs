/**
 * Shared page template.
 *
 * Imported by BOTH the build script and the on-demand Netlify function, so a
 * page rendered at request time is byte-identical to a pre-rendered one.
 * Keep it free of Node-only APIs — the function runs this too.
 */

import { FONTS, SITE_CSS, HEADER_HTML, FOOTER_HTML } from './chrome.mjs';

export const WELFARE_CODES = {
  '4A': 'Health (other than dental or vision)',
  '4B': 'Life insurance',
  '4C': 'Supplemental unemployment',
  '4D': 'Dental',
  '4E': 'Vision',
  '4F': 'Temporary disability (accident and sickness)',
  '4G': 'Prepaid legal',
  '4H': 'Long-term disability',
  '4I': 'Severance pay',
  '4J': 'Apprenticeship and training',
  '4K': 'Scholarship (funded)',
  '4L': 'Death benefits (not life insurance)',
  '4P': 'Taft-Hartley housing assistance',
  '4Q': 'Other',
  '4R': 'Will not file next plan year',
  '4S': 'Stopped filing in an earlier year',
  '4T': '10-or-more-employer plan (419A(f)(6))',
  '4U': 'Collectively bargained arrangement (419A(f)(5))',
};

const SMALL_WORDS = /^(of|the|and|for|to|in|at|on|a|an)$/;
const titleCase = (s) =>
  s.toLowerCase()
    .replace(/\b([a-z])([a-z'’-]*)/g, (m, a, b, off) =>
      off > 0 && SMALL_WORDS.test(m) ? m : a.toUpperCase() + b)
    .replace(/\b(Llc|Llp|Pllc|Usa|Hmo|Ppo|Ppa|Ein)\b/g, (m) => m.toUpperCase());


const esc = (s) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const fmtInt = (n) => (n ? n.toLocaleString('en-US') : '0');
const fmtUsd = (n) =>
  n ? '$' + Math.round(n).toLocaleString('en-US') : '—';


const TOOL_CSS = `
.bx-facts{display:flex;flex-wrap:wrap;gap:1px;background:var(--cream-dark);border:1px solid var(--cream-dark);border-radius:6px;overflow:hidden;margin:0 0 2rem}
.bx-fact{background:var(--white);padding:0.9rem 1.1rem;flex:1 1 155px}
.bx-fact dt{font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--ink-muted);margin:0 0 .25rem;font-weight:700}
.bx-fact dd{margin:0;font-family:var(--serif);font-size:1.4rem;font-weight:700;color:var(--ink);line-height:1.15}
.bx-fact dd.sm{font-family:var(--sans);font-size:15px;font-weight:600}
.bx-chip{display:inline-block;background:var(--cream-warm);border:1px solid var(--cream-dark);border-radius:3px;padding:2px 9px;font-size:12.5px;margin:0 4px 4px 0;color:var(--ink-soft);white-space:nowrap}
.bx-chip.k{background:var(--gold-muted);border-color:#e4d6ae;color:var(--gold-dim);font-weight:600}
.bx-tw{overflow-x:auto;border:1px solid var(--cream-dark);border-radius:6px;background:var(--white);margin:.6rem 0 1.4rem}
table.bx-t{width:100%;border-collapse:collapse;min-width:560px}
table.bx-t th{background:var(--ink);color:var(--white);font-size:11.5px;font-weight:600;text-transform:uppercase;letter-spacing:.08em;padding:10px 14px;text-align:left;white-space:nowrap}
table.bx-t td{padding:10px 14px;border-bottom:1px solid var(--cream-dark);font-size:15px;color:var(--ink-soft);vertical-align:top;line-height:1.5}
table.bx-t tr:last-child td{border-bottom:none}
table.bx-t td.n,table.bx-t th.n{text-align:right}
table.bx-t td.n{font-variant-numeric:tabular-nums;white-space:nowrap}
table.bx-t td.carrier{font-weight:600;color:var(--ink)}
.bx-plan{font-family:var(--serif);font-size:1.2rem;font-weight:600;color:var(--ink);margin:1.75rem 0 .15rem}
.bx-planmeta{font-size:13.5px;color:var(--ink-muted);margin:0 0 .6rem}
.bx-crumbs{font-size:13.5px;color:var(--ink-muted);margin:0 0 1.25rem}
.bx-crumbs a{color:var(--gold-dim);text-decoration:none;font-weight:600}
.bx-none{color:var(--ink-muted);font-style:italic}
`;

export { TOOL_CSS, titleCase, esc, fmtInt, fmtUsd };

/**
 * BASE and ORIGIN differ between the build script and the function runtime,
 * so they are injected rather than read from argv.
 */
export function makeTemplates({ base, origin }) {
  const BASE = base;
  const ORIGIN = origin;

const pageShell = ({ title, desc, canonical, jsonLd, body, extraCss = '', script = '' }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:site_name" content="IRS Resolution Service">
${FONTS}
<link rel="stylesheet" href="${BASE}/assets/bx.css">
${extraCss ? `<style>${extraCss}</style>` : ''}
${jsonLd.map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n')}
</head>
<body>
${HEADER_HTML}
${body}
${FOOTER_HTML}
${script ? `<script>${script}</script>` : ''}
</body>
</html>`;

function employerPageHtml(e, meta) {
  const url = `${ORIGIN}${BASE}/company/${e.slug}`;
  const loc = [e.city && titleCase(e.city), e.state].filter(Boolean).join(', ');
  const totalCovered = e.plans.reduce(
    (s, p) => s + p.contracts.reduce((t, c) => Math.max(t, c.covered), 0), 0);
  const totalPremium = e.plans.reduce(
    (s, p) => s + p.contracts.reduce((t, c) => t + c.premium, 0), 0);

  const title = `${e.name} Employee Benefits: Carriers & Plans (Form 5500, ${meta.year})`;
  const desc =
    `${e.name}${loc ? ` of ${loc}` : ''} reported ${fmtInt(e.participants)} plan participants ` +
    `and ${e.carriers.length} insurance ${e.carriers.length === 1 ? 'carrier' : 'carriers'} ` +
    `on its ${meta.year} Form 5500${e.benefitTypes.length ? `, covering ${e.benefitTypes.slice(0, 4).join(', ')}` : ''}.`;

  const planBlocks = e.plans.map((p) => {
    const rows = p.contracts.length
      ? p.contracts.map((c) => `
        <tr>
          <td class="carrier">${esc(titleCase(c.carrier))}${c.naic ? `<br><span style="font-weight:400;color:var(--ink-muted);font-size:12.5px">NAIC ${esc(c.naic)}</span>` : ''}</td>
          <td>${c.types.length ? c.types.map((t) => `<span class="bx-chip">${esc(t)}</span>`).join('') : '<span class="bx-none">not specified</span>'}${c.otherText ? `<br><span style="color:var(--ink-muted);font-size:12.5px">${esc(c.otherText)}</span>` : ''}</td>
          <td class="n">${c.covered ? fmtInt(c.covered) : '—'}</td>
          <td class="n">${fmtUsd(c.premium)}</td>
        </tr>`).join('')
      : `<tr><td colspan="4" class="bx-none">No Schedule A insurance contract reported for this plan — typically a self-funded plan.</td></tr>`;

    return `
    <h3 class="bx-plan">${esc(p.planName || 'Welfare benefit plan')}${p.planNum ? ` <span style="font-family:var(--sans);font-size:14px;color:var(--ink-muted);font-weight:400">· plan ${esc(p.planNum)}</span>` : ''}</h3>
    <p class="bx-planmeta">${fmtInt(p.participants)} participants${p.planYearEnd ? ` · plan year ending ${esc(p.planYearEnd)}` : ''}</p>
    <p style="margin:0 0 .5rem">${p.codes.map((c) => `<span class="bx-chip">${esc(c)} ${esc(WELFARE_CODES[c] || '')}</span>`).join('')}</p>
    <div class="bx-tw"><table class="bx-t">
      <thead><tr><th>Insurance carrier</th><th>Benefits covered</th><th class="n">Persons covered</th><th class="n">Premiums</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
  }).join('');

  const body = `
<section class="notice-hero">
  <div class="notice-hero-inner">
    <div class="notice-eyebrow">Form 5500 Benefits Lookup · Form Year ${meta.year}</div>
    <p class="bx-crumbs"><a href="${BASE}/">Form 5500 Benefits Lookup</a> → ${esc(e.name)}</p>
    <div class="notice-code-display" style="font-size:clamp(1.75rem,4.5vw,2.75rem)">${esc(e.name)}</div>
    <h1>Which insurance carriers run this employer's health, dental, vision, life and disability benefits — as reported on its ${meta.year} Form 5500 and Schedule A filings with the U.S. Department of Labor</h1>
    <div class="direct-answer"><p><strong>In short:</strong> ${esc(e.name)}${loc ? ` of ${esc(loc)}` : ''} reported <strong>${fmtInt(e.participants)} plan participants</strong> across ${fmtInt(e.plans.length)} welfare benefit ${e.plans.length === 1 ? 'plan' : 'plans'}${e.carriers.length ? `, naming <strong>${fmtInt(e.carriers.length)} insurance ${e.carriers.length === 1 ? 'carrier' : 'carriers'}</strong> on Schedule A` : ', with no insurance contracts reported on Schedule A'}. Health coverage appears to be <strong>${esc(e.funding)}</strong>.</p></div>
  </div>
</section>

<div class="notice-body">
  <dl class="bx-facts">
    <div class="bx-fact"><dt>Plan participants</dt><dd>${fmtInt(e.participants)}</dd></div>
    <div class="bx-fact"><dt>Carriers reported</dt><dd>${fmtInt(e.carriers.length)}</dd></div>
    ${totalCovered ? `<div class="bx-fact"><dt>Persons covered</dt><dd>${fmtInt(totalCovered)}</dd></div>` : ''}
    ${totalPremium ? `<div class="bx-fact"><dt>Premiums paid</dt><dd>${fmtUsd(totalPremium)}</dd></div>` : ''}
    <div class="bx-fact"><dt>Health funding</dt><dd class="sm">${esc(e.funding)}</dd></div>
    ${e.ein ? `<div class="bx-fact"><dt>EIN</dt><dd class="sm" style="font-variant-numeric:tabular-nums">${esc(e.ein)}</dd></div>` : ''}
    ${loc ? `<div class="bx-fact"><dt>Location</dt><dd class="sm">${esc(loc)}</dd></div>` : ''}
  </dl>

  <div class="section">
    <h2>Benefit plans and insurance contracts</h2>
    ${planBlocks}
  </div>

  ${e.carriers.length ? `<div class="section">
    <h2>Carriers used by ${esc(e.name)}</h2>
    <p>${e.carriers.map((c) => `<span class="bx-chip k">${esc(titleCase(c))}</span>`).join('')}</p>
  </div>` : ''}

  <div class="insider">
    <div class="insider-label">How to read this</div>
    <p>A plan that reports a health benefit but files no Schedule A health contract is almost always self-funded — it pays claims from its own assets and hires an administrator. The absence of a carrier is information, not a gap.</p>
  </div>

  <div class="cta-box">
    <h2>Filed this Form 5500 late?</h2>
    <p>A late Form 5500 draws penalties from two agencies at once — up to $250 a day from the IRS and up to $2,739 a day from the DOL. Two voluntary programs close the moment either one assesses.</p>
    <a class="cta-btn" href="/form-5500-ez-late-filing-penalty">See the penalties and the fix →</a>
  </div>

  <div class="section">
    <h2>Source</h2>
    <p>U.S. Department of Labor, Employee Benefits Security Administration — <a href="https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/public-disclosure/foia/form-5500-datasets" target="_blank" rel="noopener">Form 5500 Annual Return/Report datasets</a>, form year ${meta.year} (the Form 5500 and Schedule A &ldquo;Latest&rdquo; files, joined on acknowledgement ID). Index rebuilt ${esc(meta.built.slice(0, 10))}.</p>
    <p>Form 5500 is filed annually by private-sector employee benefit plans under ERISA. Schedule A reports each insurance contract the plan holds, naming the carrier and the benefits it covers. Figures are reproduced as filed by the employer and are not audited. <a href="${BASE}/">Search all employers →</a></p>
  </div>
</div>`;

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Dataset',
      name: title,
      description: desc,
      url,
      isAccessibleForFree: true,
      license: 'https://www.usa.gov/government-works',
      dateModified: meta.built.slice(0, 10),
      temporalCoverage: String(meta.year),
      spatialCoverage: 'United States',
      publisher: { '@id': `${ORIGIN}/#organization` },
      isBasedOn: {
        '@type': 'Dataset',
        name: `Form 5500 Annual Return/Report datasets, form year ${meta.year}`,
        url: 'https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/public-disclosure/foia/form-5500-datasets',
        creator: { '@type': 'GovernmentOrganization', name: 'U.S. Department of Labor, Employee Benefits Security Administration' },
      },
      about: { '@type': 'Organization', name: e.name, ...(e.ein ? { taxID: e.ein } : {}), ...(loc ? { address: loc } : {}) },
      variableMeasured: ['insurance carrier', 'benefit type', 'persons covered', 'premiums paid', 'plan participants'],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: 'Form 5500 Benefits Lookup', item: `${ORIGIN}${BASE}/` },
        { '@type': 'ListItem', position: 3, name: e.name, item: url },
      ],
    },
  ];

  return pageShell({ title, desc, canonical: url, jsonLd, body });
}

  return { pageShell, employerPageHtml };
}

/**
 * Expand a compact shard record back into the shape employerPageHtml wants.
 *
 * The build script and the function both render from this, so a page produced
 * at build time and one produced on request cannot drift apart.
 */
export function expandPayload(p) {
  const plans = (p.pl || []).map((pl) => ({
    planName: pl.n || '',
    planNum: pl.pn || '',
    codes: pl.cd || [],
    participants: pl.p || 0,
    planYearEnd: pl.ye || '',
    contracts: (pl.k || []).map((c) => ({
      carrier: c.c || '',
      naic: c.naic || '',
      types: c.t || [],
      otherText: c.o || '',
      covered: c.v || 0,
      premium: c.pm || 0,
      charges: c.ch || 0,
    })),
  }));
  return {
    slug: p.s,
    name: p.n,
    ein: p.e || '',
    city: p.c || '',
    state: p.st || '',
    participants: p.p || 0,
    funding: p.f || '',
    benefitTypes: [...new Set(plans.flatMap((x) => x.contracts.flatMap((c) => c.types)))],
    carriers: [...new Set(plans.flatMap((x) => x.contracts.map((c) => c.carrier)))],
    plans,
  };
}

/**
 * Which shard files might hold this slug, deepest prefix first.
 * Mirrors the build's sharding so the function needs no lookup table.
 */
export function shardCandidates(slug, shards) {
  const have = shards instanceof Set ? shards : new Set(shards || []);
  const tokens = String(slug || '').toLowerCase().split('-').filter((t) => t.length >= 2);
  const out = [];
  for (const t of tokens.slice(0, 4)) {
    for (let len = Math.min(5, t.length); len >= 2; len--) {
      const k = t.slice(0, len);
      if (have.has(k) && !out.includes(k)) { out.push(k); break; }
    }
  }
  if (have.has('zz')) out.push('zz');
  return out;
}
