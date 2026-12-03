#!/usr/bin/env node
/**
 * build-5500-index.mjs
 *
 * Turns the DOL/EBSA Form 5500 public datasets into a static, searchable
 * index you can host on Netlify — plus pre-rendered HTML pages so AI crawlers
 * (which do not run JavaScript) can actually read and cite the data.
 *
 * What it does
 *   1. Downloads (and caches) two zips per form year from the DOL FOIA server:
 *        F_5500_<year>_Latest.zip        – one row per Form 5500 filing
 *        F_SCH_A_<year>_Latest.zip       – one row per insurance contract
 *   2. Keeps only welfare benefit plans (Form 5500 line 8b has a 4x code).
 *   3. Joins Schedule A to the filing on ACK_ID to get carrier + benefit type.
 *   4. Rolls filings up by employer EIN.
 *   5. Writes shard files keyed on word prefixes, a carrier league table,
 *      pre-rendered employer pages, and a sitemap.
 *
 * Usage
 *   node scripts/build-5500-index.mjs --year 2024
 *   node scripts/build-5500-index.mjs --year 2024 --prerender 5000
 *   node scripts/build-5500-index.mjs --year 2024 \
 *        --local-5500 ./F_5500_2024_Latest.csv \
 *        --local-sch-a ./F_SCH_A_2024_Latest.csv
 *
 * Flags
 *   --year N              form year (default: 2024)
 *   --site DIR            publish directory (default: public)
 *   --base PATH           URL path the section lives at (default: /benefits)
 *   --origin URL          site origin for canonical URLs + sitemap
 *   --cache DIR           where downloads are kept (default: .cache/dol5500)
 *   --min-participants N  drop filings reporting fewer participants (default: 0)
 *   --prerender N         number of employer pages to pre-render (default: 2500)
 *   --local-5500 PATH     use a local .zip or .csv instead of downloading
 *   --local-sch-a PATH    same, for Schedule A
 *   --no-download         fail instead of downloading (CI guard)
 */

import { promises as fsp, createWriteStream, createReadStream } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { zipEntryStream, csvRows, resolveColumns, printColumnReport } from './lib/zipcsv.mjs';
import { FONTS, SITE_CSS, HEADER_HTML, FOOTER_HTML } from './lib/chrome.mjs';
import { SEARCH_CSS, SEARCH_JS, searchBody } from './lib/search-page.mjs';

/* ------------------------------------------------------------------ config */

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};
const flag = (name) => argv.includes(`--${name}`);

const YEAR = parseInt(arg('year', '2024'), 10);
const SITE = path.resolve(arg('site', 'public'));
const BASE = arg('base', '/form-5500-benefits-lookup').replace(/\/$/, '');
const ORIGIN = arg('origin', 'https://irsresolutionservice.com').replace(/\/$/, '');
const CACHE = path.resolve(arg('cache', '.cache/dol5500'));
const MIN_PARTICIPANTS = parseInt(arg('min-participants', '0'), 10);
/** 0 means "no cap — generate everything". */
const cap = (v) => (v === 0 ? Infinity : v);

const PRERENDER = cap(parseInt(arg('prerender', '0'), 10));        // 0 = every employer
const CARRIER_PAGES = cap(parseInt(arg('carrier-pages', '0'), 10));  // 0 = every carrier
const CARRIER_EMPLOYERS = cap(parseInt(arg('carrier-employers', '500'), 10));
const CARRIER_LIST = cap(parseInt(arg('carrier-list', '500'), 10));
const CARRIER_PAGE_ROWS = cap(parseInt(arg('carrier-page-rows', '250'), 10));
const DIRECTORY_ROWS = cap(parseInt(arg('directory-rows', '1000'), 10));
const EMPLOYER_CARRIERS = cap(parseInt(arg('employer-carriers', '12'), 10));
const SHARD_MAX = parseInt(arg('shard-max', '1200'), 10);       // employers per shard file
const SHARD_MAX_DEPTH = parseInt(arg('shard-depth', '4'), 10);  // longest prefix key

/** Display limits handed to the client through meta.json. */
const UI = {
  employerResults: parseInt(arg('ui-employer-results', '60'), 10),
  carrierResults: parseInt(arg('ui-carrier-results', '40'), 10),
  inlineEmployers: parseInt(arg('ui-inline-employers', '40'), 10),
  leagueRows: parseInt(arg('ui-league-rows', '25'), 10),
  quickLinks: parseInt(arg('ui-quick-links', '10'), 10),
};
const LOCAL_5500 = arg('local-5500', null);
const LOCAL_SCH_A = arg('local-sch-a', null);
const ALLOW_DOWNLOAD = !flag('no-download');

const OUT_DATA = path.join(SITE, BASE.replace(/^\//, ''), 'data');
const OUT_PAGES = path.join(SITE, BASE.replace(/^\//, ''), 'company');

const DOL_BASE = 'https://askebsa.dol.gov/FOIA%20Files';
const url5500 = `${DOL_BASE}/${YEAR}/Latest/F_5500_${YEAR}_Latest.zip`;
const urlSchA = `${DOL_BASE}/${YEAR}/Latest/F_SCH_A_${YEAR}_Latest.zip`;

/* ------------------------------------------------------- column resolution */

/** Form 5500 main table. Only ack is required. */
const SPEC_5500 = {
  ack: ['ACK_ID'],
  sponsorName: ['SPONSOR_DFE_NAME', 'SPONS_DFE_NAME', /^SPONSOR.*NAME$/],
  ein: ['SPONS_DFE_EIN', 'SPONSOR_EIN', /^SPONS.*EIN$/],
  planName: ['PLAN_NAME'],
  planNum: ['SPONS_DFE_PN', 'PLAN_NUM', /_PN$/],
  welfareCodes: ['TYPE_WELFARE_BNFT_CODE', /WELFARE.*CODE/],
  pensionCodes: ['TYPE_PENSION_BNFT_CODE', /PENSION.*CODE/],
  city: ['SPONS_DFE_MAIL_US_CITY', 'SPONS_DFE_LOC_US_CITY', /SPONS.*CITY/],
  state: ['SPONS_DFE_MAIL_US_STATE', 'SPONS_DFE_LOC_US_STATE', /SPONS.*STATE/],
  zip: ['SPONS_DFE_MAIL_US_ZIP', 'SPONS_DFE_LOC_US_ZIP', /SPONS.*ZIP/],
  naics: ['BUSINESS_CODE', /BUSINESS.*CODE/],
  partcpBoy: ['TOT_PARTCP_BOY_CNT', /PARTCP_BOY/],
  activePartcp: ['TOT_ACTIVE_PARTCP_CNT', /ACTIVE_PARTCP/],
  planYearEnd: ['FORM_TAX_PRD', 'FORM_PLAN_YEAR_END_DATE', /TAX_PRD/],
  planYearBegin: ['FORM_PLAN_YEAR_BEGIN_DATE'],
  schAAttached: ['SCH_A_ATTACHED_IND'],
  dateReceived: ['DATE_RECEIVED'],
};

/** Schedule A. ack is required; carrier is strongly expected. */
const SPEC_SCH_A = {
  ack: ['ACK_ID'],
  carrier: ['INS_CARRIER_NAME', /CARRIER.*NAME/],
  carrierEin: ['INS_CARRIER_EIN', /CARRIER.*EIN/],
  naic: ['INS_CARRIER_NAIC_CODE', /NAIC/],
  covered: ['INS_PRSN_COVERED_EOY_CNT', /PRSN_COVERED/],
  policyFrom: ['INS_POLICY_FROM_DATE'],
  policyTo: ['INS_POLICY_TO_DATE'],
  premium: ['WLFR_TOT_EARNED_PREM_AMT', /EARNED_PREM/],
  charges: ['WLFR_TOT_CHARGES_PAID_AMT', /CHARGES_PAID/],
  bHealth: ['WLFR_BNFT_HEALTH_IND', /BNFT_HEALTH/],
  bDental: ['WLFR_BNFT_DENTAL_IND', /BNFT_DENTAL/],
  bVision: ['WLFR_BNFT_VISION_IND', /BNFT_VISION/],
  bLife: ['WLFR_BNFT_LIFE_INSUR_IND', /BNFT_LIFE/],
  bStd: ['WLFR_BNFT_TEMP_DISAB_IND', /TEMP_DISAB/],
  bLtd: ['WLFR_BNFT_LONG_TERM_DISAB_IND', /LONG_TERM_DISAB/],
  bRx: ['WLFR_BNFT_DRUG_IND', /BNFT_DRUG/],
  bStopLoss: ['WLFR_BNFT_STOP_LOSS_IND', /STOP_LOSS/],
  bHmo: ['WLFR_BNFT_HMO_IND', /BNFT_HMO/],
  bPpo: ['WLFR_BNFT_PPO_IND', /BNFT_PPO/],
  bIndemnity: ['WLFR_BNFT_INDEMNITY_IND', /INDEMNITY/],
  bOther: ['WLFR_BNFT_OTHER_IND', /BNFT_OTHER_IND/],
  bOtherText: ['WLFR_BNFT_OTHER_TEXT', /BNFT_OTHER_TEXT/],
};

/** Form 5500 line 8b welfare benefit feature codes. */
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

/** Short keys used in the JSON payload, expanded by the client. */
const BENEFIT_KEYS = {
  bHealth: 'health',
  bDental: 'dental',
  bVision: 'vision',
  bLife: 'life',
  bStd: 'short-term disability',
  bLtd: 'long-term disability',
  bRx: 'prescription drug',
  bStopLoss: 'stop-loss',
  bHmo: 'HMO',
  bPpo: 'PPO',
  bIndemnity: 'indemnity',
  bOther: 'other',
};

/* --------------------------------------------------------------- utilities */

const STOP_TOKENS = new Set([
  'inc', 'incorporated', 'llc', 'llp', 'lp', 'ltd', 'corp', 'corporation', 'co',
  'company', 'companies', 'the', 'and', 'of', 'for', 'group', 'holdings',
  'holding', 'plan', 'plans', 'trust', 'welfare', 'benefit', 'benefits',
  'employee', 'employees', 'health', 'insurance', 'usa', 'us', 'national',
  'america', 'american', 'services', 'service', 'systems', 'system', 'pa',
  'pc', 'pllc', 'assoc', 'associates', 'association',
]);

const titleCase = (s) =>
  s.toLowerCase().replace(/\b([a-z])([a-z'’-]*)/g, (_, a, b) => a.toUpperCase() + b)
    .replace(/\b(Llc|Llp|Lp|Inc|Pllc|Pc|Pa|Usa|Us|Hmo|Ppo|Ein)\b/g, (m) => m.toUpperCase());

const cleanName = (s) =>
  (s || '').replace(/\s+/g, ' ').replace(/[.,;:]+$/, '').trim();

const normKey = (s) => cleanName(s).toUpperCase();

const slugify = (s) =>
  cleanName(s).toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70) || 'employer';

const num = (v) => {
  if (v == null || v === '') return 0;
  const n = Number(String(v).replace(/[$,]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

const isYes = (v) => {
  const s = String(v ?? '').trim().toUpperCase();
  return s === '1' || s === 'Y' || s === 'YES' || s === 'X' || s === 'TRUE';
};

const esc = (s) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const fmtInt = (n) => (n ? n.toLocaleString('en-US') : '0');
const fmtUsd = (n) =>
  n ? '$' + Math.round(n).toLocaleString('en-US') : '—';

function parseWelfareCodes(raw) {
  // DOL packs these as a run-together string: "4A4B4D4E"
  const s = String(raw || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  const out = [];
  const re = /4[A-U]/g;
  let m;
  while ((m = re.exec(s))) if (WELFARE_CODES[m[0]]) out.push(m[0]);
  return [...new Set(out)];
}

/**
 * Every meaningful word in an employer name, so the same employer is findable
 * by any of its words. Shard keys are prefixes of these.
 */
function searchTokens(name) {
  const out = new Set();
  const tokens = normKey(name).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  tokens.forEach((t, i) => {
    if (t.length < 2) return;
    if (i > 0 && STOP_TOKENS.has(t)) return;   // keep a leading "Health …"
    out.add(t);
  });
  if (!out.size) out.add('zz');
  return [...out];
}

/* ----------------------------------------------------------------- download */

async function ensureFile(remote, local, label) {
  try {
    const st = await fsp.stat(local);
    if (st.size > 0) {
      console.log(`  ${label}: cached (${(st.size / 1e6).toFixed(1)} MB)`);
      return local;
    }
  } catch { /* not cached */ }

  if (!ALLOW_DOWNLOAD) throw new Error(`${label} not cached and --no-download set`);

  console.log(`  ${label}: downloading ${remote}`);
  await fsp.mkdir(path.dirname(local), { recursive: true });

  const res = await fetch(remote, {
    redirect: 'follow',
    headers: { 'user-agent': 'criminallyprolific-5500-index/1.0 (+contact via site)' },
  });
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status} ${res.statusText} for ${remote}`);

  const tmp = `${local}.part`;
  await pipeline(res.body, createWriteStream(tmp));
  await fsp.rename(tmp, local);

  const { size } = await fsp.stat(local);
  console.log(`  ${label}: saved ${(size / 1e6).toFixed(1)} MB`);
  return local;
}

async function openCsv(filePath) {
  if (/\.zip$/i.test(filePath)) {
    const { entry, stream } = await zipEntryStream(filePath);
    console.log(`    reading ${entry.name} from zip`);
    return stream;
  }
  return createReadStream(filePath, { highWaterMark: 1 << 20 });
}

/* ------------------------------------------------------------------- pass 1 */

/** ACK_ID -> filing record, welfare plans only. */
async function readFilings(csvPath) {
  const stream = await openCsv(csvPath);
  const rows = csvRows(stream);

  const first = await rows.next();
  if (first.done) throw new Error('Form 5500 file is empty');
  const header = first.value;
  const { cols, report } = resolveColumns(header, SPEC_5500);
  printColumnReport('Form 5500', report, header);
  if (cols.ack === null) throw new Error('Form 5500: ACK_ID column not found — aborting');
  if (cols.welfareCodes === null) {
    throw new Error('Form 5500: welfare benefit code column not found — aborting');
  }

  const filings = new Map();
  let seen = 0, kept = 0;

  for await (const r of rows) {
    seen++;
    const codes = parseWelfareCodes(r[cols.welfareCodes]);
    if (!codes.length) continue;                                 // pension-only

    const participants = Math.max(
      num(cols.partcpBoy !== null ? r[cols.partcpBoy] : 0),
      num(cols.activePartcp !== null ? r[cols.activePartcp] : 0)
    );
    if (participants < MIN_PARTICIPANTS) continue;

    const name = cleanName(cols.sponsorName !== null ? r[cols.sponsorName] : '');
    if (!name) continue;

    const ein = String(cols.ein !== null ? r[cols.ein] : '').replace(/\D/g, '');

    filings.set(r[cols.ack], {
      ein,
      name,
      planName: cleanName(cols.planName !== null ? r[cols.planName] : ''),
      planNum: String(cols.planNum !== null ? r[cols.planNum] : '').trim(),
      codes,
      city: cleanName(cols.city !== null ? r[cols.city] : ''),
      state: String(cols.state !== null ? r[cols.state] : '').trim().toUpperCase().slice(0, 2),
      zip: String(cols.zip !== null ? r[cols.zip] : '').trim().slice(0, 5),
      naics: String(cols.naics !== null ? r[cols.naics] : '').trim(),
      participants,
      planYearEnd: String(cols.planYearEnd !== null ? r[cols.planYearEnd] : '').trim(),
      contracts: [],
    });
    kept++;
    if (seen % 250000 === 0) console.log(`    …${fmtInt(seen)} rows read, ${fmtInt(kept)} welfare plans kept`);
  }

  console.log(`    done: ${fmtInt(seen)} filings read, ${fmtInt(kept)} welfare plans kept`);
  return filings;
}

/* ------------------------------------------------------------------- pass 2 */

async function attachScheduleA(csvPath, filings) {
  const stream = await openCsv(csvPath);
  const rows = csvRows(stream);

  const first = await rows.next();
  if (first.done) throw new Error('Schedule A file is empty');
  const header = first.value;
  const { cols, report } = resolveColumns(header, SPEC_SCH_A);
  printColumnReport('Schedule A', report, header);
  if (cols.ack === null) throw new Error('Schedule A: ACK_ID column not found — aborting');
  if (cols.carrier === null) throw new Error('Schedule A: carrier name column not found — aborting');

  const benefitCols = Object.keys(BENEFIT_KEYS).filter((k) => cols[k] !== null);
  if (!benefitCols.length) {
    console.warn('    WARNING: no WLFR_BNFT_* benefit-type columns matched; ' +
      'contracts will show carriers without a benefit breakdown.');
  }

  let seen = 0, matched = 0;

  for await (const r of rows) {
    seen++;
    const f = filings.get(r[cols.ack]);
    if (!f) continue;

    const carrier = cleanName(r[cols.carrier]);
    if (!carrier) continue;

    const types = benefitCols.filter((k) => isYes(r[cols[k]])).map((k) => BENEFIT_KEYS[k]);
    const otherText = cols.bOtherText !== null ? cleanName(r[cols.bOtherText]) : '';

    f.contracts.push({
      carrier,
      naic: String(cols.naic !== null ? r[cols.naic] : '').trim(),
      types,
      otherText: otherText.slice(0, 80),
      covered: num(cols.covered !== null ? r[cols.covered] : 0),
      premium: num(cols.premium !== null ? r[cols.premium] : 0),
      charges: num(cols.charges !== null ? r[cols.charges] : 0),
    });
    matched++;
    if (seen % 500000 === 0) console.log(`    …${fmtInt(seen)} Schedule A rows read, ${fmtInt(matched)} attached`);
  }

  console.log(`    done: ${fmtInt(seen)} Schedule A rows read, ${fmtInt(matched)} attached to welfare plans`);
  return matched;
}

/* ---------------------------------------------------------------- roll up */

function rollUpByEmployer(filings) {
  const employers = new Map();

  for (const f of filings.values()) {
    const key = f.ein || `N:${normKey(f.name)}`;
    let e = employers.get(key);
    if (!e) {
      e = {
        ein: f.ein,
        name: f.name,
        city: f.city,
        state: f.state,
        zip: f.zip,
        naics: f.naics,
        participants: 0,
        plans: [],
      };
      employers.set(key, e);
    }
    // Prefer the record with the most participants for display fields.
    if (f.participants > e.participants) {
      e.name = f.name;
      e.city = f.city || e.city;
      e.state = f.state || e.state;
      e.zip = f.zip || e.zip;
      e.naics = f.naics || e.naics;
    }
    e.participants = Math.max(e.participants, f.participants);

    // Collapse duplicate contracts (same carrier + same benefit set).
    const byCarrier = new Map();
    for (const c of f.contracts) {
      const ck = `${normKey(c.carrier)}|${c.types.join(',')}`;
      const prev = byCarrier.get(ck);
      if (prev) {
        prev.covered = Math.max(prev.covered, c.covered);
        prev.premium += c.premium;
        prev.charges += c.charges;
      } else {
        byCarrier.set(ck, { ...c });
      }
    }

    // One employer can have several filings for the same plan (amendments,
    // short plan years). Merge on plan number + name so the page shows the
    // plan once with the union of its contracts.
    const planKey = `${f.planNum}|${normKey(f.planName)}`;
    let plan = e.plans.find((p) => p.key === planKey);
    if (!plan) {
      plan = {
        key: planKey,
        planName: f.planName,
        planNum: f.planNum,
        codes: [],
        participants: 0,
        planYearEnd: f.planYearEnd,
        contracts: [],
      };
      e.plans.push(plan);
    }
    plan.codes = [...new Set([...plan.codes, ...f.codes])].sort();
    plan.participants = Math.max(plan.participants, f.participants);
    if (f.planYearEnd > plan.planYearEnd) plan.planYearEnd = f.planYearEnd;

    for (const c of byCarrier.values()) {
      const ck = `${normKey(c.carrier)}|${c.types.join(',')}`;
      const prev = plan.contracts.find((x) => `${normKey(x.carrier)}|${x.types.join(',')}` === ck);
      if (prev) {
        prev.covered = Math.max(prev.covered, c.covered);
        prev.premium += c.premium;
        prev.charges += c.charges;
      } else {
        plan.contracts.push(c);
      }
    }
  }

  // Deterministic slugs, de-duplicated.
  const used = new Set();
  for (const e of employers.values()) {
    let base = slugify(e.name);
    let slug = e.ein ? `${base}-${e.ein}` : base;
    let n = 2;
    while (used.has(slug)) slug = `${base}-${n++}`;
    used.add(slug);
    e.slug = slug;
    for (const p of e.plans) {
      delete p.key;
      p.contracts.sort((a, b) => b.covered - a.covered || b.premium - a.premium);
    }
    e.plans.sort((a, b) => b.participants - a.participants);
    e.carriers = [...new Set(e.plans.flatMap((p) => p.contracts.map((c) => c.carrier)))];
    e.benefitTypes = [...new Set(e.plans.flatMap((p) => p.contracts.flatMap((c) => c.types)))];
    e.funding = fundingLabel(e);
  }

  return employers;
}

/**
 * Rough funding read, using the same logic shape EBSA uses for its Group
 * Health Plans file: a health plan with a Schedule A health contract is at
 * least partly insured; one with no health contract is self-funded or
 * administered through an arrangement that files no Schedule A.
 */
function fundingLabel(e) {
  const hasHealthCode = e.plans.some((p) => p.codes.includes('4A'));
  if (!hasHealthCode) return 'n/a';
  const hasHealthContract = e.plans.some((p) =>
    p.contracts.some((c) => c.types.includes('health') || c.types.includes('HMO') || c.types.includes('PPO'))
  );
  const hasStopLoss = e.plans.some((p) => p.contracts.some((c) => c.types.includes('stop-loss')));
  if (hasStopLoss && !hasHealthContract) return 'self-funded (stop-loss)';
  if (hasHealthContract) return 'insured or partly insured';
  return 'self-funded or unreported';
}

/* ------------------------------------------------------------------- output */

function employerPayload(e) {
  return {
    s: e.slug,
    n: e.name,
    e: e.ein,
    c: e.city,
    st: e.state,
    p: e.participants,
    f: e.funding,
    b: e.benefitTypes,
    k: e.carriers.slice(0, EMPLOYER_CARRIERS),
    pl: e.plans.map((p) => ({
      n: p.planName,
      pn: p.planNum,
      cd: p.codes,
      p: p.participants,
      ye: p.planYearEnd,
      k: p.contracts.map((c) => ({
        c: c.carrier,
        t: c.types,
        o: c.otherText || undefined,
        v: c.covered || undefined,
        pm: c.premium || undefined,
        ch: c.charges || undefined,
      })),
    })),
  };
}

/**
 * Adaptive shards.
 *
 * A flat two-letter split is fine at 5,000 employers and bad at 85,000: common
 * prefixes like "co" or "me" would grow to several megabytes and a visitor
 * would download all of it to run one search. So any shard that exceeds
 * SHARD_MAX splits into deeper prefixes, recursively, up to four characters.
 *
 * The two-character file still exists as a "head": the largest employers for
 * that prefix, so a two-letter query returns useful results immediately
 * instead of nothing. Type a third letter and the client switches to the
 * precise deeper shard. meta.shards tells the client which files exist.
 */
async function writeShards(employers) {
  const dir = path.join(OUT_DATA, 'idx');
  await fsp.rm(dir, { recursive: true, force: true });
  await fsp.mkdir(dir, { recursive: true });

  // token -> entries, so we can regroup at any prefix depth.
  const entries = [];
  for (const e of employers.values()) {
    const payload = employerPayload(e);
    for (const t of searchTokens(e.name)) entries.push({ t, payload });
  }

  const written = new Map();   // key -> [bytes, count, isHead]
  let bytes = 0;

  const write = async (key, list, isHead) => {
    const seen = new Set();
    const out = [];
    for (const x of list) {
      if (seen.has(x.payload.s)) continue;     // one entry per employer per file
      seen.add(x.payload.s);
      out.push(x.payload);
    }
    out.sort((a, b) => (b.p || 0) - (a.p || 0));
    const json = JSON.stringify(out);
    await fsp.writeFile(path.join(dir, `${key}.json`), json);
    bytes += json.length;
    written.set(key, [json.length, out.length, isHead]);
  };

  const split = async (prefix, list, depth) => {
    if (list.length <= SHARD_MAX || depth >= SHARD_MAX_DEPTH) {
      await write(prefix, list, false);
      return;
    }
    // Too big: emit a head of the largest, then recurse on the next character.
    const exact = list.filter((x) => x.t.length <= depth);
    const deeper = list.filter((x) => x.t.length > depth);

    const head = [...exact,
      ...[...deeper].sort((a, b) => (b.payload.p || 0) - (a.payload.p || 0))
        .slice(0, Math.max(0, SHARD_MAX - exact.length))];
    await write(prefix, head, true);

    const groups = new Map();
    for (const x of deeper) {
      const k = x.t.slice(0, depth + 1);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(x);
    }
    for (const [k, g] of groups) await split(k, g, depth + 1);
  };

  const top = new Map();
  for (const x of entries) {
    const k = x.t.slice(0, 2);
    if (!top.has(k)) top.set(k, []);
    top.get(k).push(x);
  }
  for (const [k, list] of top) await split(k, list, 2);

  const sizes = [...written.entries()].sort((a, b) => b[1][0] - a[1][0]);
  const heads = sizes.filter(([, v]) => v[2]).length;
  console.log(`\n  shards: ${written.size} files, ${(bytes / 1e6).toFixed(1)} MB total` +
    (heads ? ` (${heads} oversized prefixes split deeper)` : ''));
  console.log('  largest shards (this is what one search downloads):');
  for (const [k, [b, n, h]] of sizes.slice(0, 6)) {
    console.log(`    ${k.padEnd(5)} ${(b / 1024).toFixed(0).padStart(5)} KB  ${fmtInt(n).padStart(6)} employers${h ? '  (head)' : ''}`);
  }
  return { shardKeys: [...written.keys()].sort(), bytes };
}

/**
 * The reverse index: carrier -> the employers that named it.
 *
 * This is the direction that answers "which companies use Aetna?", which no
 * employer-keyed index can serve. Built in one pass over the employer roll-up.
 */
function buildCarrierIndex(employers) {
  const agg = new Map();

  for (const e of employers.values()) {
    // Per employer, collapse to one entry per carrier with the union of the
    // benefit types that carrier covers for them.
    const here = new Map();
    for (const p of e.plans) {
      for (const c of p.contracts) {
        const k = normKey(c.carrier);
        let h = here.get(k);
        if (!h) { h = { name: c.carrier, types: new Set(), covered: 0, premium: 0, plans: 0 }; here.set(k, h); }
        h.plans++;
        h.covered = Math.max(h.covered, c.covered);
        h.premium += c.premium;
        for (const t of c.types) h.types.add(t);
      }
    }

    for (const [k, h] of here) {
      let a = agg.get(k);
      if (!a) {
        a = { name: h.name, employers: 0, plans: 0, covered: 0, premium: 0,
              types: {}, states: {}, list: [] };
        agg.set(k, a);
      }
      a.employers++;
      a.plans += h.plans;
      a.covered += h.covered;
      a.premium += h.premium;
      for (const t of h.types) a.types[t] = (a.types[t] || 0) + 1;
      if (e.state) a.states[e.state] = (a.states[e.state] || 0) + 1;
      a.list.push({
        s: e.slug, n: e.name, st: e.state, c: e.city ? titleCase(e.city) : '',
        p: e.participants, v: h.covered || undefined,
        pm: Math.round(h.premium) || undefined,
        t: [...h.types],
      });
    }
  }

  // Deterministic slugs for carrier pages.
  const used = new Set();
  const all = [...agg.values()].sort((a, b) => b.employers - a.employers);
  for (const a of all) {
    a.display = titleCase(a.name);
    let base = slugify(a.name);
    let slug = base;
    let n = 2;
    while (used.has(slug)) slug = `${base}-${n++}`;
    used.add(slug);
    a.slug = slug;
    a.list.sort((x, y) => (y.p || 0) - (x.p || 0));
    a.topTypes = Object.entries(a.types).sort((x, y) => y[1] - x[1]).map(([k]) => k);
    a.topStates = Object.entries(a.states).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, v]) => [k, v]);
  }
  return all;
}

/** Compact league table for the search page. */
function carrierLeagueTable(carriers, limit = 500) {
  return carriers.slice(0, limit).map((a) => ({
    s: a.slug,
    n: a.display,
    em: a.employers,
    pl: a.plans,
    cv: a.covered,
    pm: Math.round(a.premium),
    t: a.topTypes.slice(0, 4),
  }));
}

async function writeCarrierShards(carriers, limit, perCarrier) {
  const dir = path.join(OUT_DATA, 'carrier');
  await fsp.rm(dir, { recursive: true, force: true });
  await fsp.mkdir(dir, { recursive: true });

  let bytes = 0;
  for (const a of carriers.slice(0, limit)) {
    const json = JSON.stringify({
      s: a.slug, n: a.display, em: a.employers, cv: a.covered,
      pm: Math.round(a.premium), t: a.topTypes,
      e: a.list.slice(0, perCarrier),
    });
    await fsp.writeFile(path.join(dir, `${a.slug}.json`), json);
    bytes += json.length;
  }
  console.log(`  carrier shards: ${Math.min(limit, carriers.length)} files, ${(bytes / 1e6).toFixed(1)} MB`);
  return bytes;
}

/* ------------------------------------------------- pre-rendered HTML pages */

/** Tool-specific styles, layered on top of the site stylesheet. */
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

function directoryPageHtml(top, meta) {
  const url = `${ORIGIN}${BASE}/company/`;
  const title = `Largest U.S. Employee Benefit Plans by Participants (Form 5500, ${meta.year})`;
  const desc = `Directory of the ${fmtInt(top.length)} largest employer benefit plans in the ${meta.year} Department of Labor Form 5500 data, with the insurance carriers each employer reported on Schedule A.`;

  const rows = top.map((e, i) => `
    <tr>
      <td class="n" style="color:var(--ink-muted)">${i + 1}</td>
      <td class="carrier"><a href="${BASE}/company/${esc(e.slug)}" style="color:var(--gold-dim);text-decoration:none">${esc(e.name)}</a></td>
      <td>${esc([e.city && titleCase(e.city), e.state].filter(Boolean).join(', ')) || '—'}</td>
      <td class="n">${fmtInt(e.participants)}</td>
      <td>${esc(e.carriers.slice(0, 2).map(titleCase).join(', ')) || '<span class="bx-none">self-funded or none reported</span>'}${e.carriers.length > 2 ? ` <span style="color:var(--ink-muted)">+${e.carriers.length - 2}</span>` : ''}</td>
    </tr>`).join('');

  const body = `
<section class="notice-hero">
  <div class="notice-hero-inner">
    <div class="notice-eyebrow">Form 5500 Benefits Lookup · Form Year ${meta.year}</div>
    <p class="bx-crumbs"><a href="${BASE}/">Form 5500 Benefits Lookup</a> → Directory</p>
    <div class="notice-code-display" style="font-size:clamp(2rem,5vw,3rem)">The Largest<br>Benefit Plans in America</div>
    <h1>Every employer below filed a Form 5500 for form year ${meta.year} reporting a welfare benefit plan — ranked by participants, with the insurance carriers each one named on Schedule A</h1>
  </div>
</section>

<div class="notice-body">
  <div class="bx-tw"><table class="bx-t">
    <thead><tr><th class="n">#</th><th>Employer</th><th>Location</th><th class="n">Participants</th><th>Carriers reported</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>

  <div class="section">
    <p>Source: U.S. Department of Labor, Employee Benefits Security Administration, Form 5500 datasets, form year ${meta.year}. Figures are as filed and are not audited. <a href="${BASE}/">Search all ${fmtInt(meta.employers)} employers →</a></p>
  </div>
</div>`;

  return pageShell({
    title, desc, canonical: url,
    extraCss: '.notice-body{max-width:1060px}',
    jsonLd: [{
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: title,
      description: desc,
      url,
      numberOfItems: top.length,
      itemListElement: top.slice(0, 100).map((e, i) => ({
        '@type': 'ListItem', position: i + 1, name: e.name,
        url: `${ORIGIN}${BASE}/company/${e.slug}`,
      })),
    }],
    body,
  });
}


function carrierPageHtml(a, meta, rank) {
  const url = `${ORIGIN}${BASE}/carrier/${a.slug}`;
  const top = a.list.slice(0, CARRIER_PAGE_ROWS);
  const types = a.topTypes.slice(0, 5);

  const title = `Which Companies Use ${a.display}? (Form 5500, ${meta.year})`;
  const desc =
    `${fmtInt(a.employers)} U.S. employers named ${a.display} on a Schedule A in their ${meta.year} ` +
    `Form 5500 filings${types.length ? `, most often for ${types.slice(0, 3).join(', ')}` : ''}. ` +
    `See the largest employers that use it.`;

  const rows = top.map((e, i) => `
    <tr>
      <td class="n" style="color:var(--ink-muted)">${i + 1}</td>
      <td class="carrier"><a href="${BASE}/company/${esc(e.s)}" style="color:var(--gold-dim);text-decoration:none">${esc(e.n)}</a></td>
      <td>${esc([e.c, e.st].filter(Boolean).join(', ')) || '—'}</td>
      <td>${(e.t || []).map((t) => `<span class="bx-chip">${esc(t)}</span>`).join('') || '<span class="bx-none">not specified</span>'}</td>
      <td class="n">${fmtInt(e.p)}</td>
      <td class="n">${e.v ? fmtInt(e.v) : '—'}</td>
    </tr>`).join('');

  const body = `
<section class="notice-hero">
  <div class="notice-hero-inner">
    <div class="notice-eyebrow">Form 5500 Benefits Lookup · Carrier · Form Year ${meta.year}</div>
    <p class="bx-crumbs"><a href="${BASE}/">Form 5500 Benefits Lookup</a> → <a href="${BASE}/carrier/">Carriers</a> → ${esc(a.display)}</p>
    <div class="notice-code-display" style="font-size:clamp(1.75rem,4.5vw,2.75rem)">Who uses<br>${esc(a.display)}?</div>
    <h1>${fmtInt(a.employers)} U.S. employers named ${esc(a.display)} as an insurance carrier on their ${meta.year} Form 5500 Schedule A filings — here are the largest of them, and what the carrier covers for each</h1>
    <div class="direct-answer"><p><strong>In short:</strong> ${esc(a.display)} appears on <strong>${fmtInt(a.employers)} employers'</strong> Form 5500 filings for form year ${meta.year}${rank <= 25 ? `, making it the <strong>#${rank} most-named carrier</strong> in the dataset` : ''}. It covers roughly <strong>${fmtInt(a.covered)} people</strong> across those plans${types.length ? `, most commonly for <strong>${esc(types.slice(0, 3).join(', '))}</strong>` : ''}.</p></div>
  </div>
</section>

<div class="notice-body">
  <dl class="bx-facts">
    <div class="bx-fact"><dt>Employers</dt><dd>${fmtInt(a.employers)}</dd></div>
    <div class="bx-fact"><dt>Contracts</dt><dd>${fmtInt(a.plans)}</dd></div>
    <div class="bx-fact"><dt>Persons covered</dt><dd>${fmtInt(a.covered)}</dd></div>
    ${a.premium ? `<div class="bx-fact"><dt>Premiums reported</dt><dd>${fmtUsd(a.premium)}</dd></div>` : ''}
  </dl>

  <div class="section">
    <h2>What ${esc(a.display)} covers</h2>
    <p>${a.topTypes.map((t) => `<span class="bx-chip k">${esc(t)}</span>`).join('') || '<span class="bx-none">Benefit types not specified on these filings.</span>'}</p>
    ${a.topStates.length ? `<h3>Where its clients are</h3>
    <p>${a.topStates.map(([s, n]) => `<span class="bx-chip">${esc(s)} · ${fmtInt(n)}</span>`).join('')}</p>` : ''}
  </div>

  <div class="section">
    <h2>Largest employers using ${esc(a.display)}</h2>
    <p>Ranked by plan participants. &ldquo;Covered&rdquo; is the number of people this carrier's contract covers, which can be smaller than the plan as a whole.</p>
    <div class="bx-tw"><table class="bx-t">
      <thead><tr><th class="n">#</th><th>Employer</th><th>Location</th><th>What it covers</th><th class="n">Participants</th><th class="n">Covered</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    ${a.employers > top.length ? `<p style="font-size:14px;color:var(--ink-muted)">Showing the ${fmtInt(top.length)} largest of ${fmtInt(a.employers)} employers. <a href="${BASE}/">Search the full index →</a></p>` : ''}
  </div>

  <div class="insider">
    <div class="insider-label">How to read this</div>
    <p>This counts employers that bought an insurance contract from ${esc(a.display)} and reported it on Schedule A. It does not count self-funded employers who hire the same company purely to administer claims — that arrangement produces no Schedule A, so administrative-services-only business is invisible in this data. For the large national carriers, that business is substantial.</p>
  </div>

  <div class="cta-box">
    <h2>Behind on a Form 5500?</h2>
    <p>A late filing draws penalties from two agencies at once — up to $250 a day from the IRS and up to $2,739 a day from the DOL. Both voluntary fixes close once a notice is assessed.</p>
    <a class="cta-btn" href="/form-5500-ez-late-filing-penalty">See the penalties and the fix →</a>
  </div>

  <div class="section">
    <h2>Source</h2>
    <p>U.S. Department of Labor, Employee Benefits Security Administration — <a href="https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/public-disclosure/foia/form-5500-datasets" target="_blank" rel="noopener">Form 5500 Annual Return/Report datasets</a>, form year ${meta.year}, Schedule A joined to the Form 5500 on acknowledgement ID. Carrier names are reproduced as filed, so a single insurer may appear under more than one legal entity name. Index rebuilt ${esc(meta.built.slice(0, 10))}.</p>
    <p><a href="${BASE}/carrier/">All carriers →</a> &middot; <a href="${BASE}/">Search by employer →</a></p>
  </div>
</div>`;

  return pageShell({
    title, desc, canonical: url,
    extraCss: '.notice-body{max-width:1060px}',
    jsonLd: [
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
        about: { '@type': 'Organization', name: a.display },
        variableMeasured: ['employer', 'benefit type', 'persons covered', 'plan participants'],
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Form 5500 Benefits Lookup', item: `${ORIGIN}${BASE}/` },
          { '@type': 'ListItem', position: 3, name: 'Carriers', item: `${ORIGIN}${BASE}/carrier/` },
          { '@type': 'ListItem', position: 4, name: a.display, item: url },
        ],
      },
      {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: [{
          '@type': 'Question',
          name: `Which companies use ${a.display}?`,
          acceptedAnswer: {
            '@type': 'Answer',
            text: `${fmtInt(a.employers)} U.S. employers reported ${a.display} as an insurance carrier on Schedule A of their ${meta.year} Form 5500 filings, covering about ${fmtInt(a.covered)} people. The largest include ${top.slice(0, 5).map((e) => e.n).join(', ')}. Self-funded employers that hire the same company only to administer claims do not appear, because that arrangement files no Schedule A.`,
          },
        }],
      },
    ],
    body,
  });
}

function carrierDirectoryHtml(carriers, meta) {
  const url = `${ORIGIN}${BASE}/carrier/`;
  const title = `Employee Benefit Insurance Carriers Ranked by Employers Served (Form 5500, ${meta.year})`;
  const desc = `All ${fmtInt(carriers.length)} insurance carriers named on Form 5500 Schedule A filings for form year ${meta.year}, ranked by how many U.S. employers use them.`;

  const rows = carriers.map((a, i) => `
    <tr>
      <td class="n" style="color:var(--ink-muted)">${i + 1}</td>
      <td class="carrier"><a href="${BASE}/carrier/${esc(a.slug)}" style="color:var(--gold-dim);text-decoration:none">${esc(a.display)}</a></td>
      <td>${a.topTypes.slice(0, 4).map((t) => `<span class="bx-chip">${esc(t)}</span>`).join('')}</td>
      <td class="n">${fmtInt(a.employers)}</td>
      <td class="n">${fmtInt(a.covered)}</td>
    </tr>`).join('');

  const body = `
<section class="notice-hero">
  <div class="notice-hero-inner">
    <div class="notice-eyebrow">Form 5500 Benefits Lookup · Form Year ${meta.year}</div>
    <p class="bx-crumbs"><a href="${BASE}/">Form 5500 Benefits Lookup</a> → Carriers</p>
    <div class="notice-code-display" style="font-size:clamp(2rem,5vw,3rem)">Every Carrier,<br>Ranked by Clients</div>
    <h1>The insurance carriers named on Form 5500 Schedule A filings for form year ${meta.year}, ranked by how many U.S. employers reported buying coverage from them — click any one to see which companies use it</h1>
  </div>
</section>

<div class="notice-body">
  <div class="bx-tw"><table class="bx-t">
    <thead><tr><th class="n">#</th><th>Carrier</th><th>Most common benefits</th><th class="n">Employers</th><th class="n">Persons covered</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>
  <div class="section">
    <p>Carrier names are reproduced as filed, so one insurer can appear under several legal entity names. Source: U.S. Department of Labor, EBSA Form 5500 datasets, form year ${meta.year}. <a href="${BASE}/">Search by employer →</a></p>
  </div>
</div>`;

  return pageShell({
    title, desc, canonical: url,
    extraCss: '.notice-body{max-width:1060px}',
    jsonLd: [{
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: title,
      description: desc,
      url,
      numberOfItems: carriers.length,
      itemListElement: carriers.slice(0, 100).map((a, i) => ({
        '@type': 'ListItem', position: i + 1, name: a.display,
        url: `${ORIGIN}${BASE}/carrier/${a.slug}`,
      })),
    }],
    body,
  });
}

function searchPageHtml(meta) {
  const url = `${ORIGIN}${BASE}/`;
  const title = `Form 5500 Benefits Lookup: Which Insurance Carrier Does Any Employer Use?`;
  const desc =
    `Search ${fmtInt(meta.employers)} U.S. employers and see which insurance carriers run their health, ` +
    `dental, vision, life and disability benefits — from Department of Labor Form 5500 and Schedule A filings, form year ${meta.year}.`;

  const faq = [
    ['Is Form 5500 benefit data IRS data?',
      "Form 5500 is a joint form used by the IRS, the Department of Labor and the Pension Benefit Guaranty Corporation, but the public bulk datasets are published by the DOL's Employee Benefits Security Administration, not the IRS. The IRS side governs the tax penalties for filing late."],
    ['How current is Form 5500 data?',
      `The DOL refreshes the datasets around the first of each month, but filings run roughly a year behind. A plan year ending in December is generally due the following July 31, with an extension to October 15. Form year ${meta.year} is the most complete year available.`],
    ['Why does an employer show no insurance carrier?',
      'Usually because the employer self-funds that benefit and pays claims from its own assets, so there is no insurance contract to report on Schedule A — which is how most large U.S. employers run health coverage. It can also mean the plan files under a different legal entity or sits inside a multiple-employer arrangement.'],
    ['How do I find out which health insurance carrier a company uses?',
      'Look up the employer in its Form 5500 filing. Line 8b lists the benefits the plan offers using feature codes such as 4A for health, 4D for dental and 4E for vision, and each Schedule A attached to the filing names the insurance carrier for one contract, the benefits that contract covers, the number of persons covered and the premiums paid.'],
    ['Can Form 5500 data be reused?',
      'Yes. It is a U.S. government work in the public domain, and the underlying files are free to download from the Department of Labor.'],
  ];

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Dataset',
      name: `U.S. employer benefit plans and insurance carriers, Form 5500 form year ${meta.year}`,
      description: desc,
      url,
      isAccessibleForFree: true,
      license: 'https://www.usa.gov/government-works',
      dateModified: meta.built.slice(0, 10),
      temporalCoverage: String(meta.year),
      spatialCoverage: 'United States',
      publisher: { '@id': `${ORIGIN}/#organization` },
      variableMeasured: ['employer', 'insurance carrier', 'benefit type', 'persons covered', 'premiums paid', 'plan participants'],
      isBasedOn: {
        '@type': 'Dataset',
        name: `Form 5500 Annual Return/Report datasets, form year ${meta.year}`,
        url: meta.source.page,
        creator: { '@type': 'GovernmentOrganization', name: meta.source.agency },
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'Form 5500 Benefits Lookup',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Any',
      url,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      publisher: { '@id': `${ORIGIN}/#organization` },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faq.map(([q, a]) => ({
        '@type': 'Question', name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: 'Form 5500 Benefits Lookup', item: url },
      ],
    },
  ];

  return pageShell({
    title, desc, canonical: url, jsonLd,
    body: searchBody(meta, fmtInt),
    script: SEARCH_JS,
  });
}

/**
 * One shared stylesheet instead of ~12 KB inlined into every page. At tens of
 * thousands of pages this is the difference between gigabytes and megabytes,
 * and the browser caches it once across the whole section.
 */
async function writeAssets() {
  const dir = path.join(SITE, BASE.replace(/^\//, ''), 'assets');
  await fsp.mkdir(dir, { recursive: true });
  const css = (SITE_CSS + TOOL_CSS + SEARCH_CSS)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
  await fsp.writeFile(path.join(dir, 'bx.css'), css);
  return css.length;
}

async function writePages(employers, carriers, meta) {
  await fsp.mkdir(OUT_PAGES, { recursive: true });
  const cssBytes = await writeAssets();
  console.log(`  stylesheet: assets/bx.css (${(cssBytes / 1024).toFixed(1)} KB, shared by every page)`);
  await fsp.writeFile(
    path.join(SITE, BASE.replace(/^\//, ''), 'index.html'),
    searchPageHtml(meta)
  );

  const top = [...employers.values()]
    .sort((a, b) => b.participants - a.participants)
    .slice(0, PRERENDER);

  let n = 0;
  for (const e of top) {
    await fsp.writeFile(path.join(OUT_PAGES, `${e.slug}.html`), employerPageHtml(e, meta));
    n++;
  }
  await fsp.writeFile(path.join(OUT_PAGES, 'index.html'),
    directoryPageHtml(top.slice(0, DIRECTORY_ROWS), meta));

  // Carrier pages — the reverse direction: "which companies use X?"
  const outCarrier = path.join(SITE, BASE.replace(/^\//, ''), 'carrier');
  await fsp.mkdir(outCarrier, { recursive: true });
  const carrierPages = carriers.slice(0, CARRIER_PAGES);
  let cn = 0;
  for (const [i, a] of carrierPages.entries()) {
    await fsp.writeFile(path.join(outCarrier, `${a.slug}.html`), carrierPageHtml(a, meta, i + 1));
    cn++;
  }
  await fsp.writeFile(path.join(outCarrier, 'index.html'),
    carrierDirectoryHtml(carriers.slice(0, DIRECTORY_ROWS), meta));

  const urls = [
    `${ORIGIN}${BASE}/`,
    `${ORIGIN}${BASE}/company/`,
    `${ORIGIN}${BASE}/carrier/`,
    ...top.map((e) => `${ORIGIN}${BASE}/company/${e.slug}`),
    ...carrierPages.map((a) => `${ORIGIN}${BASE}/carrier/${a.slug}`),
  ];
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u}</loc><lastmod>${meta.built.slice(0, 10)}</lastmod></url>`).join('\n')}
</urlset>`;
  await fsp.writeFile(path.join(SITE, BASE.replace(/^\//, ''), 'sitemap.xml'), sitemap);

  console.log(`  pages: ${fmtInt(n)} employer + ${fmtInt(cn)} carrier + 2 directories + sitemap`);
  return n + cn;
}

/** Total bytes written under a directory, so the size tradeoff is visible. */
async function dirSize(dir) {
  let total = 0;
  for (const ent of await fsp.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    total += ent.isDirectory() ? await dirSize(full) : (await fsp.stat(full)).size;
  }
  return total;
}

/* --------------------------------------------------------------------- main */

async function main() {
  const t0 = Date.now();
  console.log(`\nForm 5500 benefits index — form year ${YEAR}`);
  console.log(`  site dir: ${SITE}${BASE}`);

  await fsp.mkdir(OUT_DATA, { recursive: true });
  await fsp.mkdir(CACHE, { recursive: true });

  console.log('\n[1/5] Source files');
  const f5500 = LOCAL_5500
    ? path.resolve(LOCAL_5500)
    : await ensureFile(url5500, path.join(CACHE, `F_5500_${YEAR}_Latest.zip`), 'Form 5500');
  const fSchA = LOCAL_SCH_A
    ? path.resolve(LOCAL_SCH_A)
    : await ensureFile(urlSchA, path.join(CACHE, `F_SCH_A_${YEAR}_Latest.zip`), 'Schedule A');

  console.log('\n[2/5] Reading Form 5500 filings');
  const filings = await readFilings(f5500);
  if (!filings.size) throw new Error('No welfare benefit plans found — check the year and column report above');

  console.log('\n[3/5] Joining Schedule A insurance contracts');
  const attached = await attachScheduleA(fSchA, filings);

  console.log('\n[4/5] Rolling up by employer');
  const employers = rollUpByEmployer(filings);
  const withCarrier = [...employers.values()].filter((e) => e.carriers.length).length;
  console.log(`    ${fmtInt(employers.size)} employers, ${fmtInt(withCarrier)} with at least one named carrier`);

  console.log('\n[5/5] Writing output');
  const { shardKeys: keys, bytes } = await writeShards(employers);

  const carriers = buildCarrierIndex(employers);
  console.log(`    ${fmtInt(carriers.length)} distinct carriers`);
  await fsp.writeFile(path.join(OUT_DATA, 'carriers.json'),
    JSON.stringify(carrierLeagueTable(carriers, CARRIER_LIST)));
  await writeCarrierShards(carriers, CARRIER_PAGES, CARRIER_EMPLOYERS);

  const meta = {
    year: YEAR,
    built: new Date().toISOString(),
    employers: employers.size,
    filings: filings.size,
    contracts: attached,
    employersWithCarrier: withCarrier,
    shards: keys,
    shardMax: SHARD_MAX,
    base: BASE,
    prerendered: Math.min(PRERENDER, employers.size),
    ui: UI,
    carriers: carriers.length,
    carrierPages: Math.min(CARRIER_PAGES, carriers.length),
    topCarriers: carriers.slice(0, UI.quickLinks).map((a) => ({ s: a.slug, n: a.display, em: a.employers })),
    welfareCodes: WELFARE_CODES,
    benefitTypes: [...new Set(Object.values(BENEFIT_KEYS))],
    source: {
      agency: 'U.S. Department of Labor, Employee Benefits Security Administration',
      page: 'https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/public-disclosure/foia/form-5500-datasets',
      files: [`F_5500_${YEAR}_Latest`, `F_SCH_A_${YEAR}_Latest`],
    },
  };
  await fsp.writeFile(path.join(OUT_DATA, 'meta.json'), JSON.stringify(meta));
  const pages = await writePages(employers, carriers, meta);

  console.log(`\nDone in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  console.log(`  ${fmtInt(employers.size)} employers · ${fmtInt(attached)} contracts · ${fmtInt(carriers.length)} carriers`);
  console.log(`  top carrier: ${carriers[0] ? `${carriers[0].display} (${fmtInt(carriers[0].employers)} employers)` : 'none'}`);
  console.log(`  ${(bytes / 1e6).toFixed(1)} MB of shard JSON · ${fmtInt(pages)} pre-rendered pages`);
  console.log(`  ${(await dirSize(path.join(SITE, BASE.replace(/^\//, '')))/ 1e6).toFixed(0)} MB written to ${BASE}`);
  console.log(`  Search page expects data at ${BASE}/data/\n`);
}

main().catch((err) => {
  console.error(`\nBuild failed: ${err.message}\n`);
  process.exit(1);
});
