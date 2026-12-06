# Odei Barreñada, PhD — Academic Website

Quarto academic website for **Dr. Odei Barreñada** (Postdoctoral Associate, Department of Obstetrics, Gynecology, and Reproductive Sciences, Magee-Womens Research Institute & University of Pittsburgh), featuring automated publication syncing, citation metrics, and an interactive collaboration network map.

> **Looking for step-by-step instructions to update the website?** See **[`UPDATING.md`](UPDATING.md)** for complete guides on updating your profile, swapping in a portrait photo, managing publications/tags/overrides, deploying to GitHub Pages or GitLab Pages, and troubleshooting.

## Key Features

- **Pages:** Home (`index.qmd`), About & CV (`about.qmd`), and Publications (`publications.qmd`).
- **Single-source-of-truth profile (`data/profile.yml`) & open resources (`data/resources.yml`):** Editing `data/profile.yml` updates the About & CV hero card and drives the ORCID used for automatic publication & collaboration syncing.
- **Zero-maintenance publication updates (`scripts/sync-publications.ts`):**
  - Runs automatically as a Quarto `pre-render` script using Quarto's bundled Deno runtime (no Python or R packages required).
  - Queries the **OpenAlex API** for ORCID `0000-0003-2908-8176` (covering journal articles, reviews, book chapters, and preprints), with automatic fallback to the zero-auth **ORCID Public API** and an offline local cache (`data/publications.yml`).
  - Automatically deduplicates preprints vs. published journal articles, assigns multi-topic tags (`Naked Mole-Rat & Aging`, `Ovarian & Germ Cell Biology`, `piRNAs & Non-Coding RNAs`, `Endocrine Disruptors`, `Genomics & Multi-Omics`, `Reproductive Biology`), bolds **Odei Barreñada** in author lists, links DOIs and Open Access versions, and refreshes the Home page's Recent Publications highlights.
- **Interactive Collaboration Network Map (`assets/collab-map.js`):** Automatically extracts real co-authored partner institutions, countries, continents, and coordinates from OpenAlex (`assets/collaborations.json` / `assets/collaborations-data.js`) and renders a self-contained **World / North America / Europe** D3/TopoJSON vector map centered on Pittsburgh (MWRI / University of Pittsburgh).
- **Interactive Publications page:** Instant search (keyword, author, journal, year), sorting (date, citations, title), pagination, simultaneous cross-filtering by **Research Topic × Publication Type × Year**, one-click **BibTeX** copy per paper, and **Export BibTeX (.bib)** for any filtered view.
- **Print-ready & CI/CD ready:** Clean `@media print` styling, GitHub Actions workflow (`.github/workflows/publish.yml`), and GitLab Pages configuration (`.gitlab-ci.yml`) with post-render verification (`scripts/verify-build.ts`).

---

## Deploying to GitHub Pages

1. Push this repository to GitHub (for example, `https://github.com/OdBT/<repo>` or `OdBT.github.io`):
   ```bash
   git init -b main
   git add .
   git commit -m "Initial Quarto academic website"
   git remote add origin https://github.com/OdBT/<repo>.git
   git push -u origin main
   ```
2. In GitHub, go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. The included workflow (`.github/workflows/publish.yml`) builds the site on every push to `main` and automatically refreshes publications every Monday at 06:00 UTC.
4. **Optional (dedicated OpenAlex quota):**
   - Request a free API key at [openalex.org/settings/api](https://openalex.org/settings/api).
   - Add it under **Settings → Secrets and variables → Actions** as `OPENALEX_API_KEY`.

---

## Local Preview

Requires only [Quarto](https://quarto.org/docs/get-started/):

```powershell
# Live preview (uses 30-min local cache for fast reloads)
quarto preview

# Force a fresh live sync from OpenAlex / ORCID and render to public/
$env:FORCE_PUB_SYNC="1"; quarto render; quarto run scripts/verify-build.ts

# Instant offline render without touching network APIs
$env:SKIP_PUB_SYNC="1"; quarto render
```
