/**
 * Post-render build integrity check for Dr. Odei Barreñada's academic website.
 *
 * Runs via `quarto run scripts/verify-build.ts` locally or in CI
 * after `quarto render` to verify that all pages, publications, citations,
 * collaboration map assets, and profile media were generated cleanly before deploy.
 */

const PUBLIC_DIR = "public";
const errors: string[] = [];

async function checkFile(relPath: string, minBytes = 100): Promise<string | null> {
  const full = `${PUBLIC_DIR}/${relPath}`;
  try {
    const info = await Deno.stat(full);
    if (!info.isFile) {
      errors.push(`Expected file, found directory: ${full}`);
      return null;
    }
    if (info.size < minBytes) {
      errors.push(`File too small (${info.size} bytes < ${minBytes}): ${full}`);
      return null;
    }
    return full;
  } catch {
    errors.push(`Missing required build output: ${full}`);
    return null;
  }
}

// 1. Core rendered HTML pages
const indexHtmlPath = await checkFile("index.html", 5000);
const aboutHtmlPath = await checkFile("about.html", 4000);
const pubsHtmlPath = await checkFile("publications.html", 8000);

// 2. Core visual & interactive assets
await checkFile("styles/styles.css", 5000);
await checkFile("assets/logo.png", 2000);
await checkFile("assets/favicon.png", 500);
await checkFile("images/heterocephalus-oogenesis.jpg", 10000);
await checkFile("assets/vendor/d3.min.js", 50000);
await checkFile("assets/vendor/topojson-client.min.js", 2000);
await checkFile("assets/vendor/countries-50m.js", 100000);
await checkFile("assets/collab-map.js", 5000);
await checkFile("assets/collaborations-data.js", 2000);
const collabsJsonPath = await checkFile("assets/collaborations.json", 2000);

// 3. Verify collaboration map JSON integrity
let partnerCount = 0;
let countryCount = 0;
if (collabsJsonPath) {
  try {
    const data = JSON.parse(await Deno.readTextFile(collabsJsonPath));
    partnerCount = Array.isArray(data.partners) ? data.partners.length : 0;
    countryCount = Number(data.total_countries ?? 0);
    if (partnerCount === 0) {
      errors.push("assets/collaborations.json has 0 mapped partner hubs.");
    }
    if (countryCount === 0) {
      errors.push("assets/collaborations.json has 0 collaborating countries.");
    }
  } catch (err) {
    errors.push(`assets/collaborations.json is not valid JSON: ${String(err)}`);
  }
}

// 4. Verify profile portrait image listed in data/profile.yml exists in public/
let profileImageCount = 0;
try {
  const profileYaml = await Deno.readTextFile("data/profile.yml");
  const imgMatches = Array.from(profileYaml.matchAll(/^\s*image:\s*["']?([^"'\r\n]+)["']?/gm));
  if (imgMatches.length === 0) {
    errors.push("No profile image found in data/profile.yml.");
  }
  for (const m of imgMatches) {
    const imgPath = m[1].trim();
    if (!imgPath || /^https?:\/\//i.test(imgPath)) continue;
    profileImageCount++;
    await checkFile(imgPath, 300);
  }
} catch (err) {
  errors.push(`Could not read data/profile.yml: ${String(err)}`);
}

// 5. Verify key HTML contents (map scripts, profile block, publications & citation sort)
if (indexHtmlPath) {
  const html = await Deno.readTextFile(indexHtmlPath);
  for (const needle of ["countries-50m.js", "collaborations-data.js", "collab-map.js", "masthead-portrait"]) {
    if (!html.includes(needle)) {
      errors.push(`public/index.html is missing expected element/script reference: ${needle}`);
    }
  }
}

let pubEntryCount = 0;
if (pubsHtmlPath) {
  const html = await Deno.readTextFile(pubsHtmlPath);
  pubEntryCount = (html.match(/class="pub-entry"/g) ?? []).length;
  if (pubEntryCount === 0) {
    errors.push("public/publications.html rendered 0 publication entries.");
  }
  if (!html.includes("listing-cited_by-sort")) {
    errors.push("public/publications.html is missing citation sort option (listing-cited_by-sort).");
  }
}

if (aboutHtmlPath) {
  const html = await Deno.readTextFile(aboutHtmlPath);
  if (!html.includes("member-avatar-lg")) {
    errors.push("public/about.html did not render the researcher profile block.");
  }
  if (!html.includes("member-citations")) {
    errors.push("public/about.html did not render OpenAlex citation metrics.");
  }
}

let careerCitations = 0;
let hIndex = 0;
try {
  const metrics = JSON.parse(await Deno.readTextFile("data/profile_metrics.json"));
  careerCitations = Number(metrics.career_citations ?? 0);
  hIndex = Number(metrics.h_index ?? 0);
  if (careerCitations <= 0) {
    errors.push("data/profile_metrics.json has invalid career_citations.");
  }
} catch (err) {
  errors.push(`Missing or invalid data/profile_metrics.json: ${String(err)}`);
}

if (errors.length > 0) {
  console.error("[verify-build] FAILED with the following issues:");
  for (const e of errors) {
    console.error(`  - ${e}`);
  }
  Deno.exit(1);
}

console.log(
  `[verify-build] OK — ${pubEntryCount} publications, ${careerCitations.toLocaleString("en-US")} citations (h-index ${hIndex}), ${partnerCount} map hubs (${countryCount} countries), ${profileImageCount} portrait asset verified in ${PUBLIC_DIR}/.`
);
