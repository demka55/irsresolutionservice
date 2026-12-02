# Form 5500 Benefits Lookup — irsresolutionservice.com

A free tool that answers "which insurance carrier runs this employer's benefits?" from the
Department of Labor's public Form 5500 data. Lives at `/form-5500-benefits-lookup`, matches
the site's existing design, and links into the Form 5500 late-filing penalty page.

## First, a correction worth knowing

It's **Form 5500**, not 550 — and it is **not an IRS dataset**. Form 5500 is a joint
IRS / DOL / PBGC form, but the public bulk files are published by the **DOL's Employee Benefits
Security Administration**. The IRS side only governs the penalties for filing late. The page
copy says this explicitly, which is worth keeping: it's a distinction almost no competing page
gets right, and it's the kind of correction an AI answer will pick up and cite.

Two files do the work:

| File | One row per | What it gives you |
|---|---|---|
| `F_5500_<year>_Latest.zip` | Form 5500 filing | employer, EIN, location, participants, which benefits the plan offers (line 8b codes `4A` health, `4D` dental, `4E` vision, `4B` life, `4H` LTD…) |
| `F_SCH_A_<year>_Latest.zip` | insurance contract | **the carrier**, which benefits that contract covers, persons covered, premiums paid |

They join on `ACK_ID`. The join is the whole product — line 8b says *what*, Schedule A says *who*.

## Install

```
scripts/
  build-5500-index.mjs       # the ETL + page generator
  lib/zipcsv.mjs             # streaming zip + CSV reader, no dependencies
  lib/chrome.mjs             # your header/footer/CSS, extracted from the live site
  lib/search-page.mjs        # the search page's copy, markup and client JS
```

Drop `scripts/` into the repo root. No `npm install` — it runs on plain Node 18+ with zero
dependencies.

Add to `package.json`:

```json
{
  "scripts": {
    "build:5500": "node scripts/build-5500-index.mjs --year 2024 --site <your-publish-dir>"
  }
}
```

Add to `.gitignore`:

```
.cache/dol5500/
```

## Run it

```bash
npm run build:5500
```

It downloads ~250 MB (cached in `.cache/dol5500/`, so reruns are instant), streams both CSVs,
joins them, and writes into your publish directory:

```
form-5500-benefits-lookup/
  index.html                 # the two-way search page
  sitemap.xml
  data/meta.json
  data/carriers.json         # carrier league table
  data/idx/*.json            # employer search shards, one per word prefix
  data/carrier/*.json        # per-carrier employer lists
  company/<slug>.html        # pre-rendered employer pages
  company/index.html         # directory of the largest plans
  carrier/<slug>.html        # "which companies use X?" pages
  carrier/index.html         # every carrier ranked by employers served
```

## Both directions

The index is built twice over the same join, so the tool answers the question either way:

- **Employer → carriers.** "What does Kroger use for dental?" Search an employer, get its plans
  and every carrier on them.
- **Carrier → employers.** "Which companies use Aetna?" Search a carrier, get the largest
  employers that named it and what it covers for each.

The reverse direction is the more linkable one. "Which companies use *X*" is a question people
actually type, there are 600 of those pages by default, and each one is a standalone static page
with its own FAQ schema answering exactly that question.

One honest limit, stated on every carrier page: this counts employers that **bought insurance**
from a carrier and filed a Schedule A for it. Self-funded employers who hire the same company
purely to administer claims file no Schedule A, so administrative-services-only business is
invisible. For the big national health insurers that book is large. A carrier's employer count
here is its insured book, not its total footprint.

Useful flags:

| Flag | Default | Notes |
|---|---|---|
| `--year N` | `2024` | form year |
| `--site DIR` | `public` | **set this to your actual publish dir** |
| `--base PATH` | `/form-5500-benefits-lookup` | URL path |
| `--prerender N` | `0` (all) | employer pages to generate; `0` means every employer |
| `--carrier-pages N` | `0` (all) | how many carrier pages to generate |
| `--carrier-employers N` | `500` | employers stored per carrier |
| `--carrier-page-rows N` | `250` | employers shown in a carrier page's table |
| `--directory-rows N` | `1000` | rows on the two directory pages |
| `--ui-employer-results N` | `60` | search results shown at once |
| `--min-participants N` | `0` | drop small filings to shrink the index |
| `--local-5500 PATH` | — | use a zip/csv you already have instead of downloading |
| `--no-download` | — | CI guard: fail rather than fetch |

## There is no limit on search

Worth being explicit, because it is easy to misread: **the search box covers every employer in
the dataset.** There is no cap, no top-N, no cutoff. Every welfare plan filer that appears in
the DOL file is in the shards and findable by name.

What *is* a choice is how many of them also get a **pre-rendered HTML page**. Those are the
pages crawlers and AI assistants can read, and they cost disk. Measured on a realistic 5,000
employer run:

| | per page | 5,000 | 25,000 | 85,000 |
|---|---|---|---|---|
| employer pages | 13.0 KB | 65 MB | 325 MB | 1,105 MB |
| everything (pages + shards + CSS) | — | 77 MB | 383 MB | ~1.3 GB |

The defaults are now `--prerender 0` and `--carrier-pages 0`, which means **every employer and
every carrier gets a page**. The build prints the total it wrote so the tradeoff is never
invisible.

Two things follow from that, honestly:

1. **At full scale you cannot commit the output to git.** 1.3 GB is not a repo. Build on
   Netlify instead (below), where the generated files are deployed but never versioned. If you
   want to keep committing the output, cap it: `--prerender 20000` keeps you near 300 MB, which
   git will tolerate.
2. **Think about whether you want all 85,000.** Mass-generated pages for tiny employers nobody
   searches for are thin content at scale, and Google's scaled-content policy treats that as a
   site-wide quality signal, not a per-page one. The principled filter is not an arbitrary page
   cap but a relevance floor: `--min-participants 500` keeps employers substantial enough that
   someone might plausibly search them, and drops the long tail. That is a judgement call about
   your domain, which is why it is a flag and not a default.

My suggestion: start at `--min-participants 250 --prerender 0`, see how many pages that is,
and raise or lower the floor from there. The carrier pages are the ones with real search demand
anyway, and there are only a few thousand of those.

## Page weight

Every generated page links one shared stylesheet at `assets/bx.css` rather than inlining your
site CSS. That took pages from 26.4 KB to 13.0 KB each and means the browser downloads the
styling once for the whole section. If you re-extract `chrome.mjs` after a site redesign, the
stylesheet regenerates automatically on the next build.

## Where to run it: locally or on Netlify

Which one depends on the choice above. **If you cap the page count** (say `--prerender 20000`),
run it locally once a month and commit the output — git handles a few hundred megabytes and
Netlify builds stay fast. **If you generate everything**, build on Netlify so the output never
touches the repo.

If you'd rather build on Netlify, chain it into your existing build command and know that the
download happens on every cold build, because Netlify does not persist `.cache/` by default:

```toml
[build]
  command = "<your existing command> && node scripts/build-5500-index.mjs --year 2024 --site <publish-dir>"
```

Either way, add caching headers so the shards aren't refetched on every search:

```toml
[[headers]]
  for = "/form-5500-benefits-lookup/data/*"
  [headers.values]
    Cache-Control = "public, max-age=86400, stale-while-revalidate=604800"
```

Netlify gzips JSON automatically, so a 2 MB shard goes over the wire at roughly 300 KB.

## Why static files and not a Netlify Function

I saw `netlify/functions` in your repo, so to be explicit about the choice: a function would
need a database behind it (the raw data is far too big to bundle), which means a service to pay
for and keep in sync, and every search would cost a cold start. Static shards make search
instant, free, and impossible to break at runtime.

The one thing a function would buy you is *live* lookup of a single plan on demand. Worth
revisiting only if you later want visitors to pull their own filing history in real time.

## The part that matters most for AI citations

**LLM crawlers do not run JavaScript.** A search box is invisible to them — ChatGPT, Perplexity
and Google's AI surfaces would see an empty page and the index would never get cited.

That's why the build also writes `company/<slug>.html` — a real, static, server-delivered page
per employer, each with its own title, description, `Dataset` and `BreadcrumbList` JSON-LD, a
canonical URL, and the actual carrier table in the HTML. Those pages are the citable surface;
the search box is for humans. The sitemap lists every one of them.

Two things to do after the first deploy:

1. Reference `/form-5500-benefits-lookup/sitemap.xml` from your sitemap index or `robots.txt`.
2. Raise `--prerender` and `--carrier-pages` once you're happy with it. Every page is another
   answerable question, and the defaults (2,500 employers, 600 carriers) cover only the top of
   each list.

Each employer page also carries a CTA into `/form-5500-ez-late-filing-penalty`, so the tool
feeds the money page rather than sitting beside it.

## Caveats, honestly

- **I could not run this against the live DOL files.** My sandbox blocks `askebsa.dol.gov`, so
  the pipeline was verified end to end against synthetic CSVs built to the documented DOL shape,
  not the real download. The logic, the zip reader, the CSV parser and the join are tested; the
  exact column spellings in the real file are not.
- Because of that, **every column is resolved against the real CSV header at runtime** rather
  than hard-coded. On each run the script prints a match report:

  ```
  Form 5500: matched 17/17 columns
  Schedule A: matched 22/22 columns
  ```

  If DOL has renamed something, it prints `MISSING <field>` plus the header it actually saw, and
  aborts if a critical column (`ACK_ID`, the welfare benefit codes, the carrier name) is gone.
  **Read that report on your first run** — it is the one thing I could not verify for you.
- Figures are reproduced as filed. Filers transpose digits, report partial policy years and
  group contracts inconsistently. The page says so.
- Coverage gaps are real and the page explains them: government and church plans generally don't
  file, small insured welfare plans under 100 participants are mostly exempt, and plans file
  under legal entity names rather than consumer brands.
- A missing carrier usually means self-funded, not missing data. The `funding` label infers this
  the way EBSA's own Group Health Plans research file does — health benefit code present, no
  Schedule A health contract — which is a reasonable read, not a certainty.
