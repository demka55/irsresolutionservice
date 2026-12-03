/**
 * Body + client script for the Form 5500 Benefits Lookup search page.
 * Edit the copy here; the header, footer and stylesheet come from chrome.mjs
 * and the page is written out by build-5500-index.mjs.
 */

export const SEARCH_CSS = `
.bx-search{position:sticky;top:64px;z-index:100;background:var(--cream);padding:1rem 0 .9rem;border-bottom:1px solid var(--cream-dark);margin-bottom:.5rem}
.bx-modes{display:flex;gap:0;margin:0 0 .7rem;border:1px solid var(--cream-dark);border-radius:4px;overflow:hidden;width:fit-content;background:var(--white)}
.bx-mode{font-family:var(--sans);font-size:14px;font-weight:600;padding:9px 18px;border:0;background:transparent;color:var(--ink-muted);cursor:pointer;white-space:nowrap}
.bx-mode+.bx-mode{border-left:1px solid var(--cream-dark)}
.bx-mode.on{background:var(--ink);color:var(--white)}
.bx-q{width:100%;font-family:var(--sans);font-size:17px;padding:14px 16px;border:1.5px solid var(--cream-dark);border-radius:4px;background:var(--white);color:var(--ink);outline:none}
.bx-q:focus{border-color:var(--gold);box-shadow:0 0 0 3px rgba(201,168,76,.18)}
.bx-filters{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.65rem;align-items:center}
.bx-filters select,.bx-btn{font-family:var(--sans);font-size:13.5px;padding:8px 11px;border:1px solid var(--cream-dark);border-radius:3px;background:var(--white);color:var(--ink-soft);cursor:pointer}
.bx-filters select:focus,.bx-btn:focus{outline:2px solid var(--gold);outline-offset:1px}
.bx-btn.on{background:var(--ink);color:var(--white);border-color:var(--ink);font-weight:600}
.bx-quick{font-size:13.5px;color:var(--ink-muted);margin:.9rem 0 0;line-height:2}
.bx-quick a{display:inline-block;background:var(--gold-muted);border:1px solid #e4d6ae;color:var(--gold-dim);font-weight:600;border-radius:3px;padding:3px 10px;margin:0 5px 4px 0;text-decoration:none;font-size:13px}
.bx-quick a:hover{border-color:var(--gold);color:var(--gold)}
.bx-count{font-size:13.5px;color:var(--ink-muted);margin:.9rem 0 .5rem;min-height:1.25rem}
.bx-res{border:1px solid var(--cream-dark);border-radius:6px;background:var(--white);padding:1.1rem 1.35rem;margin:0 0 .7rem}
.bx-res-h{display:flex;justify-content:space-between;gap:1rem;align-items:baseline;flex-wrap:wrap}
.bx-res-h h3{font-family:var(--serif);font-size:1.3rem;font-weight:600;color:var(--ink);margin:0}
.bx-res-h h3 a{color:var(--ink);text-decoration:none}
.bx-res-h h3 a:hover{color:var(--gold-dim);text-decoration:underline}
.bx-res-n{font-family:var(--serif);font-size:1.5rem;font-weight:700;color:var(--ink);line-height:1;text-align:right;white-space:nowrap}
.bx-res-n small{display:block;font-family:var(--sans);font-size:10.5px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--ink-muted);margin-top:3px}
.bx-res-m{font-size:13.5px;color:var(--ink-muted);margin:.2rem 0 .7rem}
.bx-res details{margin-top:.8rem;border-top:1px solid var(--cream-dark);padding-top:.7rem}
.bx-res summary{cursor:pointer;font-size:13.5px;color:var(--gold-dim);font-weight:600;list-style:none}
.bx-res summary::-webkit-details-marker{display:none}
.bx-res summary:before{content:"▸ ";font-size:11px}
.bx-res details[open] summary:before{content:"▾ "}
.bx-empty{padding:1.75rem 0;color:var(--ink-muted)}
.bx-srcbar{background:var(--white);border:1px solid var(--cream-dark);border-radius:6px;padding:.85rem 1.1rem;font-size:13.5px;color:var(--ink-muted);margin:0 0 1.5rem}
.bx-srcbar b{color:var(--ink)}
@media(max-width:640px){.bx-search{top:56px}.bx-mode{padding:9px 13px;font-size:13px}}
`;

export const searchBody = (meta, fmtInt) => `
<section class="notice-hero">
  <div class="notice-hero-inner">
    <div class="notice-eyebrow">Free Tool · Form 5500 Benefits Lookup</div>
    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 1.5rem;font-size:14px;color:var(--ink-muted)">
      <img src="/romeo-razi.png" alt="Romeo Razi, CPA — Former IRS Tax Examiner" style="width:36px;height:36px;border-radius:50%;object-fit:cover;object-position:center top;border:1.5px solid var(--gold)">
      <span>Built by <a href="/#founders" style="color:var(--gold-dim);font-weight:600;text-decoration:none">Romeo Razi, CPA</a> &mdash; Former IRS Tax Examiner</span>
      <span>&middot;</span><span>Form year ${meta.year} data &middot; rebuilt ${meta.built.slice(0, 10)}</span>
    </div>
    <div class="notice-code-display" style="font-size:clamp(2.25rem,6vw,4rem)">Who Insures Whom</div>
    <h1>Look up any employer and see which insurance carriers run its health, dental, vision, life and disability benefits &mdash; or pick a carrier and see every company that uses it. Both directions, from the Form 5500 filings every private-sector benefit plan makes with the federal government.</h1>
    <div class="direct-answer"><p><strong>What this is:</strong> every ERISA-covered benefit plan files a <strong>Form 5500</strong> each year, and attaches a <strong>Schedule A</strong> for each insurance contract it holds &mdash; naming the carrier, which benefits it covers, how many people are covered and the premiums paid. This tool joins the two public datasets and indexes them <strong>both ways</strong>: ${fmtInt(meta.employers)} employers and ${fmtInt(meta.carriers)} carriers. It is free, public-domain federal data, reproduced as filed.</p></div>
    <div class="deadline-badge">&#9888; If a plan you find here is behind on its filings, the penalties run <a href="/form-5500-ez-late-filing-penalty" style="color:var(--red);text-decoration:underline">$250&ndash;$2,739 per day</a> &mdash; and the cheap fixes close once a notice is issued</div>
  </div>
</section>

<div class="notice-body">

  <div class="bx-srcbar">
    <b>Form year ${meta.year}</b> &middot; ${fmtInt(meta.employers)} employers &middot; ${fmtInt(meta.carriers)} carriers &middot; ${fmtInt(meta.contracts)} insurance contracts. Source: U.S. Department of Labor, EBSA.
  </div>

  <div class="bx-search">
    <div class="bx-modes" role="tablist" aria-label="Search direction">
      <button class="bx-mode on" id="bxModeEmp" type="button" role="tab" aria-selected="true">Search employers &rarr; find carriers</button>
      <button class="bx-mode" id="bxModeCar" type="button" role="tab" aria-selected="false">Search carriers &rarr; find employers</button>
    </div>
    <input id="bxq" class="bx-q" type="search" autocomplete="off" spellcheck="false"
           placeholder="Search an employer &mdash; try &ldquo;Delta&rdquo;, &ldquo;Kroger&rdquo;, &ldquo;Harvard&rdquo;&hellip;"
           aria-label="Search">
    <div class="bx-filters" id="bxEmpFilters">
      <select id="bxBenefit" aria-label="Filter by benefit type"><option value="">Any benefit</option></select>
      <select id="bxState" aria-label="Filter by state"><option value="">Any state</option></select>
      <select id="bxSize" aria-label="Filter by plan size">
        <option value="0">Any size</option>
        <option value="100">100+ participants</option>
        <option value="1000">1,000+ participants</option>
        <option value="10000">10,000+ participants</option>
      </select>
      <button class="bx-btn" id="bxSelf" type="button" title="Reports a health benefit but no Schedule A health contract">Self-funded only</button>
    </div>
    <p class="bx-quick" id="bxQuick"></p>
  </div>

  <p class="bx-count" id="bxcount"></p>
  <div id="bxresults"></div>

  <noscript>
    <p class="bx-empty">Search needs JavaScript, but every page it links to is a normal page:
      browse <a href="${meta.base}/company/">the largest employer benefit plans</a> or
      <a href="${meta.base}/carrier/">every carrier ranked by employers served</a>.</p>
  </noscript>

  <div class="section" id="carriers" style="margin-top:3rem">
    <h2>The biggest carriers in the data</h2>
    <p>Ranked by how many employers name them on a Schedule A for form year ${meta.year}. Click any carrier to see which companies use it.</p>
    <div id="bxcarriers"></div>
    <p><a href="${meta.base}/carrier/">All ${fmtInt(meta.carriers)} carriers &rarr;</a></p>
  </div>

  <div class="section" id="how">
    <h2>How to read a Form 5500 benefit filing</h2>
    <p>Line 8b of the Form 5500 lists what the plan offers, using feature codes: <strong>4A</strong> health, <strong>4D</strong> dental, <strong>4E</strong> vision, <strong>4B</strong> life insurance, <strong>4F</strong> temporary disability, <strong>4H</strong> long-term disability, and so on. Those codes tell you what benefits exist, not who provides them.</p>
    <p>The provider comes from <strong>Schedule A</strong>. A plan attaches one for each insurance contract it holds, naming the carrier, its NAIC code, which benefits that contract covers, the number of persons covered and the premiums paid. Joining Schedule A back to the Form 5500 on the filing's acknowledgement ID is what lets you run the question in either direction.</p>

    <div class="insider">
      <div class="insider-label">The part most people miss</div>
      <p>An employer that reports a health benefit but files no Schedule A health contract is almost always self-funded &mdash; it pays claims from its own assets and hires an administrator to run the network. The missing carrier is the finding, not a hole in the data. A stop-loss contract alongside no health contract is the clearest tell.</p>
    </div>

    <h3>What a carrier page will not show you</h3>
    <p>Carrier pages count employers that <em>bought insurance</em> from that carrier. They do not count self-funded employers who hire the same company purely to administer claims, because that arrangement produces no Schedule A. For the big national health insurers, that administrative-services-only business is substantial and invisible here &mdash; so treat a carrier's employer count as its insured book, not its total footprint.</p>

    <h3>What will not be in here at all</h3>
    <ul>
      <li><strong>Government and church plans</strong> &mdash; generally exempt from filing entirely.</li>
      <li><strong>Small insured or unfunded welfare plans</strong> &mdash; fewer than 100 participants, generally exempt.</li>
      <li><strong>Brand names.</strong> Plans file under the legal entity, so search the employing company, not the consumer brand.</li>
      <li><strong>One tidy name per insurer.</strong> Carrier names are reproduced as filed, so a single insurer can appear under several legal entity names.</li>
      <li><strong>This year.</strong> Filings run about a year behind; a December plan year is due the following July, with extensions into October.</li>
    </ul>
  </div>

  <div class="romeo-bar">
    <div class="romeo-avatar-wrap">
      <div class="romeo-avatar"><img src="/romeo-razi.png" alt="Romeo Razi, CPA"></div>
      <a class="romeo-linkedin" href="https://www.linkedin.com/in/romeo-razi/" target="_blank" rel="noopener">LinkedIn &rarr;</a>
    </div>
    <div class="romeo-info">
      <div class="romeo-name">Romeo Razi, CPA</div>
      <div class="romeo-title">Former IRS Tax Examiner &middot; IRS Resolution Service</div>
      <div class="romeo-bio">Form 5500 data is the most under-read public filing in the country. It will tell you whether a plan filed at all, which is the first question worth asking &mdash; because the penalty for not filing runs to $250 a day from the IRS and $2,739 a day from the DOL, and both voluntary fixes close the moment a notice is assessed.</div>
    </div>
  </div>

  <div class="cta-box">
    <h2>Behind on a Form 5500?</h2>
    <p>Two agencies penalize the same late filing. There are two voluntary programs that fix it &mdash; and they close once the IRS or DOL assesses.</p>
    <a class="cta-btn" href="/form-5500-ez-late-filing-penalty">See the penalties and the fix &rarr;</a>
  </div>

  <div class="section" id="faq">
    <h2>FAQ</h2>
    <div class="faq-item"><div class="faq-q">How do I find out which insurance carrier a company uses?</div>
      <div class="faq-a">Look up the employer in its Form 5500 filing. Line 8b lists the benefits the plan offers, and each Schedule A attached to the filing names one insurance carrier, the benefits that contract covers, the persons covered and the premiums paid. Search the employer above to read it directly.</div></div>
    <div class="faq-item"><div class="faq-q">Can I go the other way and see which companies use a given carrier?</div>
      <div class="faq-a">Yes &mdash; switch the search to carriers, or open any carrier page. Each one lists the largest employers that reported buying coverage from that carrier, and what it covers for each of them.</div></div>
    <div class="faq-item"><div class="faq-q">Is this IRS data?</div>
      <div class="faq-a">Form 5500 is a joint form &mdash; the IRS, the Department of Labor and the Pension Benefit Guaranty Corporation all use it &mdash; but the public bulk files are published by the DOL's Employee Benefits Security Administration, not the IRS. The IRS side governs the tax penalties for filing late.</div></div>
    <div class="faq-item"><div class="faq-q">How current is it?</div>
      <div class="faq-a">The DOL refreshes the datasets around the first of each month, but filings themselves run roughly a year behind. A plan year ending in December is generally due the following July 31, with an extension to October 15. Form year ${meta.year} is the most complete year available.</div></div>
    <div class="faq-item"><div class="faq-q">Why does a company I know is insured show no carrier?</div>
      <div class="faq-a">Most likely it self-funds that benefit, so there is no insurance contract to report on Schedule A &mdash; which is how most large U.S. employers run health coverage. It can also mean the plan files under a different legal entity name, or the benefit sits inside a multiple-employer arrangement that files its own Form 5500.</div></div>
    <div class="faq-item"><div class="faq-q">Why are the premium figures sometimes blank or strange?</div>
      <div class="faq-a">They are reproduced exactly as the employer filed them. Filers make errors, report partial policy years, and group contracts inconsistently. Nothing here is audited or corrected.</div></div>
    <div class="faq-item"><div class="faq-q">Can I use this data myself?</div>
      <div class="faq-a">Yes. It is a U.S. government work and in the public domain. The underlying files are free to download from the DOL's Form 5500 datasets page.</div></div>
  </div>

  <div class="section" id="sources">
    <h2>Source</h2>
    <p>U.S. Department of Labor, Employee Benefits Security Administration &mdash; <a href="https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/public-disclosure/foia/form-5500-datasets" target="_blank" rel="noopener">Form 5500 Annual Return/Report datasets</a>, form year ${meta.year}: the Form 5500 and Schedule A &ldquo;Latest&rdquo; files, joined on acknowledgement ID. Index rebuilt ${meta.built.slice(0, 10)}. Figures are as filed by employers and are not audited. This page is informational and is not legal or tax advice.</p>
    <p><a href="${meta.base}/company/">Largest employer benefit plans &rarr;</a> &middot; <a href="${meta.base}/carrier/">All carriers ranked &rarr;</a></p>
  </div>
</div>`;

export const SEARCH_JS = `
(() => {
  'use strict';
  const DATA = './data';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const int = (n) => (n ? Number(n).toLocaleString('en-US') : '0');
  const usd = (n) => (n ? '$' + Math.round(n).toLocaleString('en-US') : '—');
  const title = (s) => String(s || '').toLowerCase()
    .replace(/\\b([a-z])([a-z'’-]*)/g, (_, a, b) => a.toUpperCase() + b)
    .replace(/\\b(Llc|Llp|Lp|Inc|Pllc|Pc|Pa|Usa|Us|Hmo|Ppo)\\b/g, (m) => m.toUpperCase());

  const STOP = new Set(['inc','incorporated','llc','llp','lp','ltd','corp','corporation','co',
    'company','companies','the','and','of','for','group','holdings','holding','plan','plans',
    'trust','welfare','benefit','benefits','employee','employees','health','insurance','usa','us',
    'national','america','american','services','service','systems','system','pa','pc','pllc',
    'assoc','associates','association']);

  const STATES = ('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO ' +
    'MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY').split(' ');

  let meta = null;
  let carrierList = [];
  const cache = new Map();
  const st = { mode: 'employer', q: '', benefit: '', state: '', size: 0, self: false };

  const getJson = (url, fallback) => {
    if (!cache.has(url)) {
      cache.set(url, fetch(url).then((r) => (r.ok ? r.json() : fallback)).catch(() => fallback));
    }
    return cache.get(url);
  };

  const toks = (s) => s.toLowerCase().split(/[^a-z0-9]+/i).filter(Boolean);

  /**
   * Pick the deepest shard that exists for each word typed. Big prefixes are
   * split 2 -> 3 -> 4 characters at build time, so "co" fetches a head file of
   * the largest matches while "cost" fetches an exact, small one.
   */
  let shardSet = new Set();
  let headSet = new Set();   // prefixes that were split, so their file is a partial "head"
  let partial = false;

  function keysFor(q) {
    const words = toks(q).filter((x) => x.length >= 2);
    const keys = new Set();
    partial = false;
    words.forEach((w, i) => {
      if (i > 0 && STOP.has(w)) return;
      for (let len = Math.min(4, w.length); len >= 2; len--) {
        const k = w.slice(0, len);
        if (!shardSet.size || shardSet.has(k)) {
          keys.add(k);
          if (headSet.has(k)) partial = true;
          return;
        }
      }
    });
    return [...keys];
  }

  /* --------------------------------------------------- employer -> carrier */

  function contractRows(plan) {
    if (!plan.k || !plan.k.length) {
      return '<tr><td colspan="4" class="bx-none">No insurance contract reported — typically a self-funded plan.</td></tr>';
    }
    return plan.k.map((c) => '<tr>' +
      '<td class="carrier">' + esc(title(c.c)) + '</td>' +
      '<td>' + ((c.t || []).map((t) => '<span class="bx-chip">' + esc(t) + '</span>').join('') ||
        '<span class="bx-none">not specified</span>') +
        (c.o ? '<br><span style="color:var(--ink-muted);font-size:12.5px">' + esc(c.o) + '</span>' : '') + '</td>' +
      '<td class="n">' + (c.v ? int(c.v) : '—') + '</td>' +
      '<td class="n">' + usd(c.pm) + '</td></tr>').join('');
  }

  function employerCard(e) {
    const loc = [e.c ? title(e.c) : '', e.st].filter(Boolean).join(', ');
    const codes = [...new Set((e.pl || []).flatMap((p) => p.cd || []))].slice(0, 8)
      .map((c) => '<span class="bx-chip">' + esc(c) +
        (meta.welfareCodes && meta.welfareCodes[c] ? ' ' + esc(meta.welfareCodes[c]) : '') + '</span>').join('');

    const plans = (e.pl || []).map((p) =>
      '<div class="bx-plan" style="font-size:1.05rem;margin-top:1.1rem">' +
        esc(p.n || 'Welfare benefit plan') +
        (p.pn ? ' <span style="font-family:var(--sans);font-size:13px;color:var(--ink-muted);font-weight:400">· plan ' + esc(p.pn) + '</span>' : '') +
      '</div>' +
      '<p class="bx-planmeta">' + int(p.p) + ' participants' +
        (p.ye ? ' · plan year ending ' + esc(p.ye) : '') + '</p>' +
      '<div class="bx-tw"><table class="bx-t"><thead><tr><th>Carrier</th><th>Benefits covered</th>' +
      '<th class="n">Covered</th><th class="n">Premiums</th></tr></thead><tbody>' +
      contractRows(p) + '</tbody></table></div>').join('');

    return '<article class="bx-res">' +
      '<div class="bx-res-h"><h3><a href="./company/' + esc(e.s) + '">' + esc(e.n) + '</a></h3>' +
      '<div class="bx-res-n">' + int(e.p) + '<small>participants</small></div></div>' +
      '<p class="bx-res-m">' + (esc(loc) || '—') + (e.e ? ' · EIN ' + esc(e.e) : '') +
      ' · ' + esc(e.f || '') + '</p>' +
      '<div>' + codes + '</div>' +
      '<div>' + (e.k || []).slice(0, 6).map((c) => '<span class="bx-chip k">' + esc(title(c)) + '</span>').join('') +
      ((e.k || []).length > 6 ? '<span class="bx-chip">+' + (e.k.length - 6) + ' more</span>' : '') + '</div>' +
      '<details><summary>Plans and insurance contracts</summary>' + plans + '</details></article>';
  }

  async function runEmployer(q) {
    const keys = keysFor(q);
    if (!keys.length) { $('bxresults').innerHTML = '<p class="bx-empty">Nothing to search on.</p>'; return; }
    $('bxcount').textContent = 'Searching…';
    const lists = await Promise.all(keys.map((k) => getJson(DATA + '/idx/' + k + '.json', [])));

    const t = toks(q);
    const seen = new Set();
    let hits = [];
    for (const list of lists) {
      for (const e of list) {
        if (seen.has(e.s)) continue;
        const hay = (e.n + ' ' + (e.c || '')).toLowerCase();
        if (!t.every((x) => hay.includes(x))) continue;
        seen.add(e.s); hits.push(e);
      }
    }
    if (st.benefit) hits = hits.filter((e) => (e.b || []).includes(st.benefit));
    if (st.state) hits = hits.filter((e) => e.st === st.state);
    if (st.size) hits = hits.filter((e) => (e.p || 0) >= st.size);
    if (st.self) hits = hits.filter((e) => /self-funded/.test(e.f || ''));

    const ql = q.toLowerCase();
    hits.sort((a, b) => {
      const ap = a.n.toLowerCase().startsWith(ql) ? 0 : 1;
      const bp = b.n.toLowerCase().startsWith(ql) ? 0 : 1;
      return ap - bp || (b.p || 0) - (a.p || 0);
    });

    const lim = (meta.ui && meta.ui.employerResults) || 60;
    const shown = hits.slice(0, lim);
    $('bxcount').textContent = hits.length
      ? int(hits.length) + (partial ? '+' : '') + ' employer' + (hits.length === 1 ? '' : 's') +
        ' matching “' + q + '”' +
        (hits.length > shown.length ? ' — showing the ' + shown.length + ' largest' : '') +
        (partial ? ' · type another letter to search all of them' : '')
      : '';
    $('bxresults').innerHTML = shown.length ? shown.map(employerCard).join('')
      : '<p class="bx-empty">No employer matching “' + esc(q) + '”. This index only covers plans that file a ' +
        'Form 5500, so government plans, church plans and small insured plans will not appear. ' +
        'Try the legal entity name rather than the brand.</p>';
  }

  /* --------------------------------------------------- carrier -> employer */

  function carrierCard(c) {
    return '<article class="bx-res" data-carrier="' + esc(c.s) + '">' +
      '<div class="bx-res-h"><h3><a href="./carrier/' + esc(c.s) + '">' + esc(c.n) + '</a></h3>' +
      '<div class="bx-res-n">' + int(c.em) + '<small>employers</small></div></div>' +
      '<p class="bx-res-m">' + int(c.cv) + ' persons covered' +
      (c.pm ? ' · ' + usd(c.pm) + ' in premiums reported' : '') + '</p>' +
      '<div>' + (c.t || []).map((t) => '<span class="bx-chip k">' + esc(t) + '</span>').join('') + '</div>' +
      '<details><summary>Which companies use ' + esc(c.n) + '?</summary>' +
      '<div class="bx-slot"><p class="bx-planmeta">Loading…</p></div></details></article>';
  }

  async function loadCarrierEmployers(slug, slot) {
    const d = await getJson(DATA + '/carrier/' + slug + '.json', null);
    if (!d || !d.e || !d.e.length) {
      slot.innerHTML = '<p class="bx-none">No employer detail available for this carrier. ' +
        '<a href="./carrier/' + esc(slug) + '">Open the carrier page →</a></p>';
      return;
    }
    const rows = d.e.slice(0, 40).map((e, i) =>
      '<tr><td class="n" style="color:var(--ink-muted)">' + (i + 1) + '</td>' +
      '<td class="carrier"><a href="./company/' + esc(e.s) + '" style="color:var(--gold-dim);text-decoration:none">' + esc(e.n) + '</a></td>' +
      '<td>' + (esc([e.c, e.st].filter(Boolean).join(', ')) || '—') + '</td>' +
      '<td>' + (e.t || []).map((t) => '<span class="bx-chip">' + esc(t) + '</span>').join('') + '</td>' +
      '<td class="n">' + int(e.p) + '</td></tr>').join('');
    slot.innerHTML = '<div class="bx-tw"><table class="bx-t"><thead><tr><th class="n">#</th>' +
      '<th>Employer</th><th>Location</th><th>What it covers</th><th class="n">Participants</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      (d.em > 40 ? '<p class="bx-planmeta">Showing the 40 largest of ' + int(d.em) +
        '. <a href="./carrier/' + esc(slug) + '">See more on the carrier page →</a></p>' : '');
  }

  function runCarrier(q) {
    const t = toks(q);
    let hits = carrierList.filter((c) => {
      const hay = c.n.toLowerCase();
      return t.every((x) => hay.includes(x));
    });
    const ql = q.toLowerCase();
    hits.sort((a, b) => {
      const ap = a.n.toLowerCase().startsWith(ql) ? 0 : 1;
      const bp = b.n.toLowerCase().startsWith(ql) ? 0 : 1;
      return ap - bp || b.em - a.em;
    });
    const shown = hits.slice(0, 40);
    $('bxcount').textContent = hits.length
      ? int(hits.length) + ' carrier' + (hits.length === 1 ? '' : 's') + ' matching “' + q + '”'
      : '';
    $('bxresults').innerHTML = shown.length ? shown.map(carrierCard).join('')
      : '<p class="bx-empty">No carrier matching “' + esc(q) + '” in the top ' + int(carrierList.length) +
        '. Carrier names are reproduced as filed, so try the legal entity name — ' +
        '“Aetna Life Insurance Company” rather than “Aetna”. ' +
        '<a href="./carrier/">Browse all carriers →</a></p>';
  }

  /* ------------------------------------------------------------- dispatch */

  function run() {
    const q = st.q.trim();
    if (q.length < 2) {
      $('bxcount').textContent = '';
      $('bxresults').innerHTML = '<p class="bx-empty">Type at least two letters of ' +
        (st.mode === 'employer' ? 'an employer' : 'a carrier') + ' name to search.</p>';
      return;
    }
    return st.mode === 'employer' ? runEmployer(q) : runCarrier(q);
  }

  function setMode(mode) {
    st.mode = mode;
    const emp = mode === 'employer';
    $('bxModeEmp').classList.toggle('on', emp);
    $('bxModeCar').classList.toggle('on', !emp);
    $('bxModeEmp').setAttribute('aria-selected', String(emp));
    $('bxModeCar').setAttribute('aria-selected', String(!emp));
    $('bxEmpFilters').style.display = emp ? '' : 'none';
    $('bxq').placeholder = emp
      ? 'Search an employer — try “Delta”, “Kroger”, “Harvard”…'
      : 'Search a carrier — try “Aetna”, “Delta Dental”, “MetLife”…';
    const u = new URL(location.href);
    emp ? u.searchParams.delete('mode') : u.searchParams.set('mode', 'carrier');
    history.replaceState(null, '', u);
    run();
  }

  function leagueTable(list) {
    if (!list || !list.length) return;
    const r = list.slice(0, 25).map((c, i) =>
      '<tr><td class="n" style="color:var(--ink-muted)">' + (i + 1) + '</td>' +
      '<td class="carrier"><a href="./carrier/' + esc(c.s) + '" style="color:var(--gold-dim);text-decoration:none">' + esc(c.n) + '</a></td>' +
      '<td>' + (c.t || []).map((t) => '<span class="bx-chip">' + esc(t) + '</span>').join('') + '</td>' +
      '<td class="n">' + int(c.em) + '</td><td class="n">' + int(c.cv) + '</td></tr>').join('');
    $('bxcarriers').innerHTML = '<div class="bx-tw"><table class="bx-t"><thead><tr><th class="n">#</th>' +
      '<th>Carrier</th><th>Most common benefits</th><th class="n">Employers</th>' +
      '<th class="n">Persons covered</th></tr></thead><tbody>' + r + '</tbody></table></div>';
  }

  let timer;
  async function init() {
    try { meta = await fetch(DATA + '/meta.json').then((r) => r.json()); }
    catch {
      $('bxresults').innerHTML = '<p class="bx-empty">The benefits index has not been built yet.</p>';
      return;
    }

    shardSet = new Set(meta.shards || []);
    for (const k of shardSet) {
      for (let n = 2; n < k.length; n++) if (shardSet.has(k.slice(0, n))) headSet.add(k.slice(0, n));
    }

    (meta.benefitTypes || []).forEach((t) => {
      const o = document.createElement('option');
      o.value = t; o.textContent = t[0].toUpperCase() + t.slice(1);
      $('bxBenefit').appendChild(o);
    });
    STATES.forEach((s) => {
      const o = document.createElement('option');
      o.value = s; o.textContent = s;
      $('bxState').appendChild(o);
    });

    if ((meta.topCarriers || []).length) {
      $('bxQuick').innerHTML = 'Jump to a major carrier: ' + meta.topCarriers
        .map((c) => '<a href="./carrier/' + esc(c.s) + '">' + esc(c.n) + '</a>').join('');
    }

    getJson(DATA + '/carriers.json', []).then((list) => { carrierList = list; leagueTable(list); });

    $('bxq').addEventListener('input', (e) => {
      st.q = e.target.value;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const u = new URL(location.href);
        st.q ? u.searchParams.set('q', st.q) : u.searchParams.delete('q');
        history.replaceState(null, '', u);
        run();
      }, 160);
    });
    $('bxModeEmp').addEventListener('click', () => setMode('employer'));
    $('bxModeCar').addEventListener('click', () => setMode('carrier'));
    $('bxBenefit').addEventListener('change', (e) => { st.benefit = e.target.value; run(); });
    $('bxState').addEventListener('change', (e) => { st.state = e.target.value; run(); });
    $('bxSize').addEventListener('change', (e) => { st.size = +e.target.value; run(); });
    $('bxSelf').addEventListener('click', (e) => {
      st.self = !st.self;
      e.target.classList.toggle('on', st.self);
      run();
    });

    // Lazy-load a carrier's employer list the first time its row is opened.
    $('bxresults').addEventListener('toggle', (ev) => {
      const d = ev.target;
      if (d.tagName !== 'DETAILS' || !d.open) return;
      const art = d.closest('[data-carrier]');
      if (!art || art.dataset.loaded) return;
      art.dataset.loaded = '1';
      loadCarrierEmployers(art.dataset.carrier, d.querySelector('.bx-slot'));
    }, true);

    const params = new URL(location.href).searchParams;
    if (params.get('mode') === 'carrier') {
      st.mode = 'carrier';
      await getJson(DATA + '/carriers.json', []).then((l) => { carrierList = l; });
    }
    const q0 = params.get('q');
    if (q0) { $('bxq').value = q0; st.q = q0; }
    setMode(st.mode);
  }
  init();
})();
`;
