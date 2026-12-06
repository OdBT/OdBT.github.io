# Maintenance & Updating Guide — Odei Barreñada Academic Website

This guide explains how to maintain, customize, and deploy the website using **GitHub Pages** (`.github/workflows/publish.yml`) or **GitLab Pages** (`.gitlab-ci.yml`).

---

## 1. Repository Map (Which File Does What)

| File | Edit manually? | Purpose |
|---|---|---|
| `data/profile.yml` | **Yes** | Single source of truth for biography, title, affiliation, ORCID, profile links, and portrait image path. |
| `data/resources.yml` | **Yes** | Open software, databases (`piRNA-IPdb v2`, `DisruptFem`), and protocols shown on Home and About & CV. |
| `data/publications_config.yml` | **Yes** | Controls sync start year, pinned Home highlights, excluded DOIs, and topic tag overrides. |
| `data/publications_manual.yml` | **Yes** | Optional manual entries for in-press/forthcoming papers not yet indexed online. |
| `images/` | **Yes** | Portrait image (`images/odei-barrenada.svg` by default; replace with a `.jpg` portrait anytime). |
| `index.qmd` | Occasionally | Home page intro, Research Areas (`01`–`04`), and affiliation summary. |
| `about.qmd` | Occasionally | Appointments, education timeline, scientific memberships, and contact info. |
| `publications.qmd` | Rarely | Publications page header and interactive Topic/Type/Year/BibTeX controls. |
| `styles/custom.scss` & `styles/styles.css` | Rarely | Color palette, fonts, spacing, and responsive/print layout rules. |
| `_quarto.yml` | Rarely | Site title, navbar links, footer, and Quarto build configuration (`output-dir: public`). |
| `scripts/sync-publications.ts` | Rarely | Automatic OpenAlex + ORCID fetcher & collaboration geocoder (runs on every render). |
| `scripts/verify-build.ts` | Rarely | Post-render build integrity checker run locally or in CI before deploy. |
| `data/publications.yml`, `data/highlights.yml`, `data/profile_metrics.json`, `data/profile_rendered.yml`, `assets/collaborations.json`, `assets/collaborations-data.js`, `_variables.yml` | **Auto-generated** | Automatically overwritten by `scripts/sync-publications.ts` (kept in git as an offline fallback cache). |

---

## 2. Replacing the Illustrated Avatar with a Portrait Photo

The site currently uses the custom Ghibli-style naked mole-rat scientist illustration at `images/odei-barrenada.png` (with matching navbar/favicon icons at `assets/logo.png` and `assets/favicon.png`). To switch the profile avatar to a real portrait photo:

1. Crop your portrait to a square (recommended: **400×400 px** `.jpg` or `.webp`, < 150 KB) and save it to `images/odei-barrenada.jpg`.
2. Update the `image:` field in `data/profile.yml`:
   ```yaml
   image: "images/odei-barrenada.jpg"
   ```
3. Commit and push — Quarto renders the updated portrait automatically on both the Home masthead and the About page (while keeping the Ghibli naked mole-rat scientist in the navbar and favicon).

---

## 3. Adding Your Google Scholar Profile Link

In `data/profile.yml`, fill in the `scholar:` URL (e.g., `https://scholar.google.com/citations?user=YOUR_ID`). The `Google Scholar` profile link will appear automatically on `about.html`.

---

## 4. Managing Publications (`data/publications_config.yml` & `data/publications_manual.yml`)

Publications (journal articles, reviews, book chapters, and preprints) are pulled automatically from **OpenAlex** using ORCID `0000-0003-2908-8176` (with automatic fallback to the **ORCID Public API**).

- **Pin specific papers to the Home page:** Add up to 3 DOIs under `pinned_highlight_dois:` in `data/publications_config.yml`. Leave `[]` to always showcase your 3 newest peer-reviewed publications.
- **Hide a duplicate or erratum:** Add its DOI to `exclude_dois:`.
- **Override auto-assigned Research Topics:** Add a line under `topic_overrides:` in `"doi | Topic 1, Topic 2"` format.
- **Add an accepted / in-press paper before indexing:** Add an entry to `data/publications_manual.yml`. Once OpenAlex indexes the work with the same DOI or title, `scripts/sync-publications.ts` automatically deduplicates it.

---

## 5. How the Collaboration Map Updates

The **Collaboration Network** map on the Home page (`index.qmd` + `assets/collab-map.js`) requires zero manual upkeep:

- On every OpenAlex sync, `scripts/sync-publications.ts` collects every non-Pittsburgh co-author institution across your synced publications, resolves geographic coordinates in batch via OpenAlex `/institutions`, merges co-located institutions into city hubs, and writes `assets/collaborations.json` and `assets/collaborations-data.js`.
- All map libraries (`d3.min.js`, `topojson-client.min.js`, `countries-50m.js`) are bundled locally under `assets/vendor/`, so the map works reliably offline and behind strict institutional firewalls.

---

## 6. Local Preview & Verification

Only [Quarto](https://quarto.org/docs/get-started/) is required:

```powershell
# Live local preview (reuses 30-min cache for fast hot-reload)
quarto preview

# Force a fresh live sync from OpenAlex / ORCID, render, and verify build integrity
$env:FORCE_PUB_SYNC="1"; quarto render; quarto run scripts/verify-build.ts

# Fast offline render without network calls
$env:SKIP_PUB_SYNC="1"; quarto render
```
