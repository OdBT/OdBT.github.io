/**
 * Automatic Publication & Collaboration Sync for Dr. Odei Barreñada
 * (Magee-Womens Research Institute · University of Pittsburgh)
 *
 * Runs automatically as a Quarto pre-render script (via Quarto's bundled Deno runtime,
 * zero external dependencies required — works identically locally, on GitHub Actions,
 * and on GitLab CI).
 *
 * Data sources:
 *   1. Primary:  OpenAlex API (https://api.openalex.org/works) — full authors, venues, DOIs, OA PDFs
 *   2. Fallback: ORCID Public API (https://pub.orcid.org/v3.0/{orcid}/works) — zero-auth fallback
 *   3. Offline:  Preserves existing data/publications.yml cache so builds never fail offline
 *
 * Environment controls:
 *   - SKIP_PUB_SYNC=1   : Skip syncing and reuse existing data/publications.yml
 *   - FORCE_PUB_SYNC=1  : Force a fresh sync even if cache is recent
 *   - OPENALEX_API_KEY  : Optional free OpenAlex API key for dedicated daily quota
 */

interface ResearcherProfile {
  name: string;
  display_name?: string;
  section?: string;
  orcid?: string;
  aliases: string[];
}

interface SyncConfig {
  from_year: number;
  max_results: number;
  contact_email: string;
  home_highlights_count: number;
  pinned_highlight_dois: string[];
  exclude_dois: string[];
  topic_overrides: Map<string, string[]>;
}

interface Publication {
  title: string;
  date: string;
  year: number;
  authors: string;
  authors_marked: string;
  journal: string;
  doi: string;
  url: string;
  oa_url: string;
  cited_by: number;
  topic: string;
  topics: string[];
  work_type: string;
  work_type_label: string;
  members: string[];
  categories: string[];
}

const PROFILE_PATH = "data/profile.yml";
const CONFIG_PATH = "data/publications_config.yml";
const MANUAL_PATH = "data/publications_manual.yml";
const OUT_PUBS_PATH = "data/publications.yml";
const OUT_HIGHLIGHTS_PATH = "data/highlights.yml";
const OUT_PROFILE_METRICS_PATH = "data/profile_metrics.json";
const OUT_PROFILE_RENDERED_PATH = "data/profile_rendered.yml";
const OUT_COLLABS_PATH = "assets/collaborations.json";
const OUT_COLLABS_JS_PATH = "assets/collaborations-data.js";
const OUT_VARS_PATH = "_variables.yml";

const PREFERRED_TOPIC_ORDER = [
  "Naked Mole-Rat & Aging",
  "Ovarian & Germ Cell Biology",
  "piRNAs & Non-Coding RNAs",
  "Endocrine Disruptors",
  "Genomics & Multi-Omics",
  "Reproductive Biology",
];

interface MemberMetrics {
  name: string;
  orcid: string;
  h_index: number;
  i10_index: number;
  cited_by_count: number;
  works_count: number;
}

interface ProfileMetricsData {
  updated: string;
  source: string;
  career_citations: number;
  h_index: number;
  i10_index: number;
  members: Record<string, MemberMetrics>;
}

interface CollaboratorPaper {
  title: string;
  year: number;
  url: string;
  topics: string[];
  members: string[];
}

interface CollaboratorNode {
  id: string;
  name: string;
  institutions: { name: string; papers: number }[];
  city: string;
  country: string;
  country_code: string;
  lat: number;
  lon: number;
  papers: number;
  by_topic: Record<string, number>;
  by_member: Record<string, number>;
  recent_papers: CollaboratorPaper[];
}

interface CollaborationData {
  updated: string;
  from_year: number;
  origin: {
    name: string;
    short_name: string;
    city: string;
    country: string;
    country_code: string;
    lat: number;
    lon: number;
  };
  total_institutions: number;
  total_countries: number;
  total_continents: number;
  continents: string[];
  available_topics: string[];
  available_members: string[];
  country_papers: Record<string, number>;
  country_papers_by_topic: Record<string, Record<string, number>>;
  country_papers_by_member: Record<string, Record<string, number>>;
  partners: CollaboratorNode[];
}

const COUNTRY_TO_CONTINENT: Record<string, string> = {
  // Europe
  AD:"Europe",AL:"Europe",AT:"Europe",AX:"Europe",BA:"Europe",BE:"Europe",BG:"Europe",BY:"Europe",CH:"Europe",CY:"Europe",CZ:"Europe",DE:"Europe",DK:"Europe",EE:"Europe",ES:"Europe",FI:"Europe",FO:"Europe",FR:"Europe",GB:"Europe",GG:"Europe",GI:"Europe",GR:"Europe",HR:"Europe",HU:"Europe",IE:"Europe",IM:"Europe",IS:"Europe",IT:"Europe",JE:"Europe",LI:"Europe",LT:"Europe",LU:"Europe",LV:"Europe",MC:"Europe",MD:"Europe",ME:"Europe",MK:"Europe",MT:"Europe",NL:"Europe",NO:"Europe",PL:"Europe",PT:"Europe",RO:"Europe",RS:"Europe",RU:"Europe",SE:"Europe",SI:"Europe",SJ:"Europe",SK:"Europe",SM:"Europe",UA:"Europe",VA:"Europe",XK:"Europe",
  // North America
  AG:"North America",AI:"North America",AW:"North America",BB:"North America",BL:"North America",BM:"North America",BQ:"North America",BS:"North America",BZ:"North America",CA:"North America",CR:"North America",CU:"North America",CW:"North America",DM:"North America",DO:"North America",GD:"North America",GL:"North America",GP:"North America",GT:"North America",HN:"North America",HT:"North America",JM:"North America",KN:"North America",KY:"North America",LC:"North America",MF:"North America",MQ:"North America",MS:"North America",MX:"North America",NI:"North America",PA:"North America",PM:"North America",PR:"North America",SV:"North America",SX:"North America",TC:"North America",TT:"North America",US:"North America",VC:"North America",VG:"North America",VI:"North America",
  // South America
  AR:"South America",BO:"South America",BR:"South America",CL:"South America",CO:"South America",EC:"South America",FK:"South America",GF:"South America",GY:"South America",PE:"South America",PY:"South America",SR:"South America",UY:"South America",VE:"South America",
  // Asia
  AE:"Asia",AF:"Asia",AM:"Asia",AZ:"Asia",BD:"Asia",BH:"Asia",BN:"Asia",BT:"Asia",CN:"Asia",GE:"Asia",HK:"Asia",ID:"Asia",IL:"Asia",IN:"Asia",IQ:"Asia",IR:"Asia",JO:"Asia",JP:"Asia",KG:"Asia",KH:"Asia",KP:"Asia",KR:"Asia",KW:"Asia",KZ:"Asia",LA:"Asia",LB:"Asia",LK:"Asia",MM:"Asia",MN:"Asia",MO:"Asia",MV:"Asia",MY:"Asia",NP:"Asia",OM:"Asia",PH:"Asia",PK:"Asia",PS:"Asia",QA:"Asia",SA:"Asia",SG:"Asia",SY:"Asia",TH:"Asia",TJ:"Asia",TL:"Asia",TM:"Asia",TR:"Asia",TW:"Asia",UZ:"Asia",VN:"Asia",YE:"Asia",
  // Africa
  AO:"Africa",BF:"Africa",BI:"Africa",BJ:"Africa",BW:"Africa",CD:"Africa",CF:"Africa",CG:"Africa",CI:"Africa",CM:"Africa",CV:"Africa",DJ:"Africa",DZ:"Africa",EG:"Africa",EH:"Africa",ER:"Africa",ET:"Africa",GA:"Africa",GH:"Africa",GM:"Africa",GN:"Africa",GQ:"Africa",GW:"Africa",KE:"Africa",KM:"Africa",LR:"Africa",LS:"Africa",LY:"Africa",MA:"Africa",MG:"Africa",ML:"Africa",MR:"Africa",MU:"Africa",MW:"Africa",MZ:"Africa",NA:"Africa",NE:"Africa",NG:"Africa",RE:"Africa",RW:"Africa",SC:"Africa",SD:"Africa",SH:"Africa",SL:"Africa",SN:"Africa",SO:"Africa",SS:"Africa",ST:"Africa",SZ:"Africa",TD:"Africa",TG:"Africa",TN:"Africa",TZ:"Africa",UG:"Africa",YT:"Africa",ZA:"Africa",ZM:"Africa",ZW:"Africa",
  // Oceania
  AS:"Oceania",AU:"Oceania",CK:"Oceania",FJ:"Oceania",FM:"Oceania",GU:"Oceania",KI:"Oceania",MH:"Oceania",MP:"Oceania",NC:"Oceania",NF:"Oceania",NR:"Oceania",NU:"Oceania",NZ:"Oceania",PF:"Oceania",PG:"Oceania",PN:"Oceania",PW:"Oceania",SB:"Oceania",TK:"Oceania",TO:"Oceania",TV:"Oceania",VU:"Oceania",WF:"Oceania",WS:"Oceania",
};

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes for local preview convenience

// ---------------------------------------------------------------------------
// Minimal zero-dependency YAML helpers (tailored for our structured data files)
// ---------------------------------------------------------------------------

function unquoteYaml(raw: string): string {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    const inner = s.slice(1, -1);
    return s.startsWith('"')
      ? inner.replace(/\\"/g, '"').replace(/\\\\/g, "\\").replace(/\\n/g, "\n")
      : inner.replace(/''/g, "'");
  }
  return s;
}

function stripInlineComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && line[i - 1] !== "\\") inDouble = !inDouble;
    else if (ch === "#" && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line;
}

function parseSimpleYamlListOfObjects(text: string): Record<string, unknown>[] {
  const items: Record<string, unknown>[] = [];
  let current: Record<string, unknown> | null = null;
  let currentArrayKey: string | null = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = stripInlineComment(rawLine);
    const trimmed = line.trim();
    if (!trimmed || trimmed === "[]" || trimmed === "---") continue;

    const itemStart = line.match(/^- ([A-Za-z0-9_]+):\s*(.*)$/);
    if (itemStart) {
      if (current) items.push(current);
      current = {};
      currentArrayKey = null;
      const key = itemStart[1];
      const val = itemStart[2].trim();
      if (val === "" || val === "[]") {
        current[key] = [];
        currentArrayKey = val === "" ? key : null;
      } else {
        current[key] = unquoteYaml(val);
      }
      continue;
    }

    if (!current) continue;

    const nestedList = line.match(/^\s{2,}-\s+(.*)$/);
    if (nestedList && currentArrayKey) {
      const arr = current[currentArrayKey] as string[];
      arr.push(unquoteYaml(nestedList[1]));
      continue;
    }

    const propMatch = line.match(/^\s{2}([A-Za-z0-9_]+):\s*(.*)$/);
    if (propMatch) {
      const key = propMatch[1];
      const val = propMatch[2].trim();
      if (val === "") {
        current[key] = [];
        currentArrayKey = key;
      } else if (val === "[]") {
        current[key] = [];
        currentArrayKey = null;
      } else {
        current[key] = unquoteYaml(val);
        currentArrayKey = null;
      }
    }
  }

  if (current) items.push(current);
  return items;
}

function parseSimpleYamlObject(text: string): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  let currentArrayKey: string | null = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = stripInlineComment(rawLine);
    const trimmed = line.trim();
    if (!trimmed || trimmed === "---") continue;

    const listMatch = line.match(/^\s+-\s+(.*)$/);
    if (listMatch && currentArrayKey) {
      (obj[currentArrayKey] as string[]).push(unquoteYaml(listMatch[1]));
      continue;
    }

    const kvMatch = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (kvMatch) {
      const key = kvMatch[1];
      const val = kvMatch[2].trim();
      if (val === "") {
        obj[key] = [];
        currentArrayKey = key;
      } else if (val === "[]") {
        obj[key] = [];
        currentArrayKey = null;
      } else if (/^\d+$/.test(val)) {
        obj[key] = Number(val);
        currentArrayKey = null;
      } else {
        obj[key] = unquoteYaml(val);
        currentArrayKey = null;
      }
    }
  }

  return obj;
}

function yamlStr(value: string): string {
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, " ")
    .trim();
  return `"${escaped}"`;
}

function serializePublicationsYaml(pubs: Publication[], headerComment: string): string {
  const lines: string[] = [headerComment, ""];
  if (pubs.length === 0) {
    lines.push("[]");
    return lines.join("\n") + "\n";
  }

  for (const p of pubs) {
    lines.push(`- title: ${yamlStr(p.title)}`);
    lines.push(`  date: ${yamlStr(p.date)}`);
    lines.push(`  year: ${p.year}`);
    lines.push(`  authors: ${yamlStr(p.authors)}`);
    lines.push(`  authors_marked: ${yamlStr(p.authors_marked)}`);
    lines.push(`  journal: ${yamlStr(p.journal)}`);
    lines.push(`  doi: ${yamlStr(p.doi)}`);
    lines.push(`  url: ${yamlStr(p.url)}`);
    lines.push(`  oa_url: ${yamlStr(p.oa_url)}`);
    lines.push(`  cited_by: ${p.cited_by}`);
    lines.push(`  topic: ${yamlStr(p.topic)}`);
    lines.push("  topics:");
    for (const t of p.topics) {
      lines.push(`    - ${yamlStr(t)}`);
    }
    lines.push(`  work_type: ${yamlStr(p.work_type)}`);
    lines.push(`  work_type_label: ${yamlStr(p.work_type_label)}`);
    lines.push("  members:");
    for (const m of p.members) {
      lines.push(`    - ${yamlStr(m)}`);
    }
    lines.push("  categories:");
    for (const c of p.categories) {
      lines.push(`    - ${yamlStr(c)}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Text normalization, classification & author formatting
// ---------------------------------------------------------------------------

function normalizeText(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeDoi(doi?: string | null): string {
  if (!doi) return "";
  return doi
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .trim()
    .toLowerCase();
}

function normalizeOrcid(orcid?: string | null): string {
  if (!orcid) return "";
  const match = orcid.match(/(\d{4}-\d{4}-\d{4}-\d{3}[\dX])/i);
  return match ? match[1].toUpperCase() : "";
}

function cleanTitle(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, "")
    .replace(/\s*[\u2010\u2011]\s*/g, "-")
    .replace(/\s*[\u2020\u2021†‡]+\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanJournal(raw: string): string {
  const s = raw.replace(/\s+/g, " ").trim();
  if (/^Zenodo\s*\(/i.test(s)) return "Zenodo";
  if (/^bioRxiv\s*\(/i.test(s)) return "bioRxiv";
  if (/^medRxiv\s*\(/i.test(s)) return "medRxiv";
  if (/^Methods in molecular biology/i.test(s)) return "Methods in Molecular Biology";
  if (/^Results and problems in cell differentiation/i.test(s)) {
    return "Results and Problems in Cell Differentiation";
  }
  if (/^Scientific reports$/i.test(s)) return "Scientific Reports";
  const dupMatch = s.match(/^(.+?)\s*\((.+?)\)$/);
  if (dupMatch && dupMatch[1].trim().toLowerCase() === dupMatch[2].trim().toLowerCase()) {
    return dupMatch[1].trim();
  }
  return s;
}

function formatWorkTypeLabel(workType: string): string {
  const wt = workType.toLowerCase();
  if (wt === "preprint") return "Preprint";
  if (wt === "review") return "Review";
  if (wt === "book-chapter" || wt === "book_chapter") return "Book Chapter";
  return "Journal Article";
}

function isNoiseWork(title: string, workType: string): boolean {
  const t = title.toLowerCase().trim();
  if (!t || t.length < 8) return true;
  if (["erratum", "paratext", "retraction", "dataset", "grant"].includes(workType.toLowerCase())) {
    return true;
  }
  const noisePrefixes = [
    "correction to:",
    "correction:",
    "author correction",
    "publisher correction",
    "erratum",
    "corrigendum",
    "retraction",
    "reply to ",
    "response to ",
    "comment on ",
    "re: ",
    "acknowledgement of reviewers",
    "acknowledgment of reviewers",
  ];
  return noisePrefixes.some((p) => t.startsWith(p));
}

function classifyTopics(title: string, journal: string, openAlexTopic = ""): string[] {
  const hay = normalizeText(`${title} ${journal} ${openAlexTopic}`);
  const topics: string[] = [];

  if (
    /\b(naked mole|heterocephalus|longevity|unlimited reproductive|reproductive lifespans?|everlasting ovary|aging|ageing)\b/.test(
      hay,
    )
  ) {
    topics.push("Naked Mole-Rat & Aging");
  }

  if (
    /\b(ovary|ovaries|ovarian|oogenesis|oocyte|follicle|germ cell|pgc|pgcs|gonad|gonadal|meiotic|meiosis|gametogenesis|reproductive lifespans?)\b/.test(
      hay,
    )
  ) {
    topics.push("Ovarian & Germ Cell Biology");
  }

  if (
    /\b(pirna|pirnas|piwi|sncrna|sncrnas|mirna|mirnas|non coding rna|small rna|rna biology)\b/.test(
      hay,
    )
  ) {
    topics.push("piRNAs & Non-Coding RNAs");
  }

  if (
    /\b(vinclozolin|mehp|phthalate|endocrine disrupt|antiandrogenic|toxicolog)\b/.test(hay)
  ) {
    topics.push("Endocrine Disruptors");
  }

  if (
    /\b(genome|genomic|genomics|telomere|database|pirna ipdb|ngs|bioinformatic|transcriptom|phosphopeptides?|proteom|multi omics|sequencing|computational)\b/.test(
      hay,
    )
  ) {
    topics.push("Genomics & Multi-Omics");
  }

  if (
    !topics.includes("Ovarian & Germ Cell Biology") &&
    /\b(seminal|sperm|testicular|fertility|reproduct|endocrin)\b/.test(hay)
  ) {
    topics.push("Reproductive Biology");
  }

  if (topics.length === 0) {
    topics.push("Reproductive Biology");
  }

  return topics;
}

function matchResearcher(
  authorName: string,
  authorOrcid: string,
  profiles: ResearcherProfile[],
): ResearcherProfile | undefined {
  const normOrcid = normalizeOrcid(authorOrcid);
  if (normOrcid) {
    const byOrcid = profiles.find((m) => normalizeOrcid(m.orcid) === normOrcid);
    if (byOrcid) return byOrcid;
  }

  const normName = normalizeText(authorName);
  if (!normName) return undefined;
  return profiles.find((m) =>
    [m.name, ...m.aliases].some((alias) => normalizeText(alias) === normName),
  );
}

function normalizeAuthorCase(name: string): string {
  return name
    .replace(/[\u2010\u2011]/g, "-")
    .replace(/\b(\p{Lu})(\p{Lu}{3,})\b/gu, (_m, first: string, rest: string) =>
      first + rest.toLowerCase(),
    );
}

function formatAuthors(
  authorEntries: { name: string; orcid: string }[],
  profiles: ResearcherProfile[],
): { plain: string; marked: string; matchedMembers: string[] } {
  const matchedSet = new Set<string>();
  const annotated = authorEntries.map((a) => {
    const member = matchResearcher(a.name, a.orcid, profiles);
    if (member) matchedSet.add(member.name);
    return {
      display: member ? member.name : normalizeAuthorCase(a.name),
      isMember: Boolean(member),
    };
  });

  const matchedMembers = profiles.map((m) => m.name).filter((n) => matchedSet.has(n));

  const renderEntry = (e: { display: string; isMember: boolean }, withMarks: boolean) => {
    if (!withMarks) return e.display;
    return e.isMember ? `[[${e.display}]]` : e.display;
  };

  if (annotated.length <= 12) {
    return {
      plain: annotated.map((e) => renderEntry(e, false)).join(", "),
      marked: annotated.map((e) => renderEntry(e, true)).join(", "),
      matchedMembers,
    };
  }

  // For large consortium papers, display first 4, the researcher, and last author
  const keepIndices = new Set<number>([0, 1, 2, 3, annotated.length - 1]);
  annotated.forEach((e, idx) => {
    if (e.isMember) keepIndices.add(idx);
  });

  const sorted = Array.from(keepIndices).sort((a, b) => a - b);
  const plainParts: string[] = [];
  const markedParts: string[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const idx = sorted[i];
    if (i > 0 && idx > sorted[i - 1] + 1) {
      plainParts.push("…");
      markedParts.push("…");
    }
    plainParts.push(renderEntry(annotated[idx], false));
    markedParts.push(renderEntry(annotated[idx], true));
  }

  return {
    plain: plainParts.join(", "),
    marked: markedParts.join(", "),
    matchedMembers,
  };
}

// ---------------------------------------------------------------------------
// Data source 1: OpenAlex API (Publications + Collaborating Institutions)
// ---------------------------------------------------------------------------

function isHomeInstitution(id: string, name: string): boolean {
  const shortId = id.replace(/^https?:\/\/openalex\.org\//i, "");
  if (["I170201317", "I4210097282", "I4210106153", "I4210134769"].includes(shortId)) return true;
  const n = normalizeText(name);
  return /\b(university of pittsburgh|magee womens|upmc)\b/.test(n);
}

class NonRetryableHttpError extends Error {}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonWithRetry(
  url: string,
  headers: Record<string, string>,
  label: string,
  { retries = 3, baseDelayMs = 5000, timeoutMs = 20000 } = {},
): Promise<Record<string, unknown>> {
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { headers, signal: controller.signal });
      if (resp.ok) {
        return (await resp.json()) as Record<string, unknown>;
      }
      const status = resp.status;
      const retryable = status === 408 || status === 429 || status >= 500;
      if (!retryable) {
        throw new NonRetryableHttpError(`${label} HTTP ${status}`);
      }
      lastErr = new Error(`${label} HTTP ${status}`);
      if (attempt === retries) {
        throw lastErr;
      }
      const retryAfterSec = Number(resp.headers.get("retry-after"));
      const delayMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? Math.min(retryAfterSec * 1000, 60000)
        : baseDelayMs * Math.pow(3, attempt - 1);
      console.warn(
        `[sync-publications] ${label} returned HTTP ${status} (attempt ${attempt}/${retries}); retrying in ${Math.round(delayMs / 1000)}s...`,
      );
      await sleep(delayMs);
    } catch (err) {
      if (err instanceof NonRetryableHttpError || attempt === retries) throw err;
      lastErr = err;
      const delayMs = baseDelayMs * Math.pow(3, attempt - 1);
      console.warn(
        `[sync-publications] ${label} failed (${String(err)}, attempt ${attempt}/${retries}); retrying in ${Math.round(delayMs / 1000)}s...`,
      );
      await sleep(delayMs);
    } finally {
      clearTimeout(timeoutId);
    }
  }
  throw lastErr ?? new Error(`${label} failed`);
}

async function fetchInstitutionGeos(
  ids: string[],
  apiKey: string,
  contactEmail: string,
  userAgent: string,
): Promise<Map<string, { name: string; city: string; country: string; country_code: string; lat: number; lon: number }>> {
  const result = new Map<
    string,
    { name: string; city: string; country: string; country_code: string; lat: number; lon: number }
  >();
  if (ids.length === 0) return result;

  for (let i = 0; i < ids.length; i += 45) {
    const chunk = ids.slice(i, i + 45);
    const params = new URLSearchParams({
      filter: `openalex:${chunk.join("|")}`,
      "per-page": "50",
      select: "id,display_name,country_code,geo",
    });
    if (apiKey) params.set("api_key", apiKey);
    if (contactEmail) params.set("mailto", contactEmail);

    const data = await fetchJsonWithRetry(
      `https://api.openalex.org/institutions?${params.toString()}`,
      { "User-Agent": userAgent, Accept: "application/json" },
      `OpenAlex institutions batch ${Math.floor(i / 45) + 1}`,
    );
    const rows = Array.isArray(data.results) ? data.results : [];
    for (const row of rows) {
      const shortId = String(row.id ?? "").replace(/^https?:\/\/openalex\.org\//i, "");
      const geo = (row.geo ?? {}) as Record<string, unknown>;
      const lat = Number(geo.latitude);
      const lon = Number(geo.longitude);
      if (!shortId || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      result.set(shortId, {
        name: String(row.display_name ?? ""),
        city: String(geo.city ?? ""),
        country: String(geo.country ?? ""),
        country_code: String(row.country_code ?? geo.country_code ?? ""),
        lat,
        lon,
      });
    }
  }

  return result;
}

async function loadOpenAlexApiKey(): Promise<string> {
  const fromEnv = Deno.env.get("OPENALEX_API_KEY")?.trim();
  if (fromEnv) return fromEnv;

  for (const envFile of [".env", ".env.local"]) {
    if (!(await fileExists(envFile))) continue;
    try {
      const content = await Deno.readTextFile(envFile);
      for (const line of content.split(/\r?\n/)) {
        const m = line.match(/^\s*OPENALEX_API_KEY\s*=\s*(.+?)\s*$/);
        if (m) return unquoteYaml(m[1]);
      }
    } catch {
      // ignore unreadable local .env
    }
  }
  return "";
}

function calculateHIndex(citationCounts: number[]): number {
  const sorted = [...citationCounts]
    .map((n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0))
    .sort((a, b) => b - a);
  let h = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i] >= i + 1) h = i + 1;
    else break;
  }
  return h;
}

async function fetchProfileMetricsFromOpenAlex(
  profiles: ResearcherProfile[],
  apiKey: string,
  contactEmail: string,
  userAgent: string,
): Promise<ProfileMetricsData> {
  const allOrcids = profiles.map((m) => normalizeOrcid(m.orcid)).filter(Boolean);
  const membersMap: Record<string, MemberMetrics> = {};

  if (allOrcids.length > 0) {
    const params = new URLSearchParams({
      filter: `orcid:${allOrcids.join("|")}`,
      "per-page": String(Math.max(25, allOrcids.length * 2)),
      select: "id,orcid,display_name,works_count,cited_by_count,summary_stats",
    });
    if (apiKey) params.set("api_key", apiKey);
    if (contactEmail) params.set("mailto", contactEmail);

    const data = await fetchJsonWithRetry(
      `https://api.openalex.org/authors?${params.toString()}`,
      { "User-Agent": userAgent, Accept: "application/json" },
      "OpenAlex author metrics",
    );
    const rows = Array.isArray(data.results) ? data.results : [];
    for (const raw of rows) {
      const row = raw as Record<string, unknown>;
      const normOrcid = normalizeOrcid(String(row.orcid ?? ""));
      if (!normOrcid) continue;
      const stats = (row.summary_stats ?? {}) as Record<string, unknown>;
      const hIndex = Number(stats.h_index ?? 0);
      const i10Index = Number(stats.i10_index ?? 0);
      const citedBy = Number(row.cited_by_count ?? 0);
      const worksCount = Number(row.works_count ?? 0);
      const profile = profiles.find((m) => normalizeOrcid(m.orcid) === normOrcid);
      const existing = membersMap[normOrcid];
      if (!existing || hIndex > existing.h_index || worksCount > existing.works_count) {
        membersMap[normOrcid] = {
          name: profile?.name ?? String(row.display_name ?? ""),
          orcid: normOrcid,
          h_index: Number.isFinite(hIndex) ? hIndex : 0,
          i10_index: Number.isFinite(i10Index) ? i10Index : 0,
          cited_by_count: Number.isFinite(citedBy) ? citedBy : 0,
          works_count: Number.isFinite(worksCount) ? worksCount : 0,
        };
      }
    }
  }

  let careerCitations = 0;
  let hIndex = 0;
  let i10Index = 0;
  if (allOrcids.length > 0) {
    const dedupedCitations = new Map<string, number>();
    const perPage = 200;
    for (let page = 1; page <= 10; page++) {
      const params = new URLSearchParams({
        filter: `author.orcid:${allOrcids.join("|")},is_retracted:false,cited_by_count:>0`,
        sort: "cited_by_count:desc",
        "per-page": String(perPage),
        page: String(page),
        select: "id,doi,title,cited_by_count",
      });
      if (apiKey) params.set("api_key", apiKey);
      if (contactEmail) params.set("mailto", contactEmail);

      const data = await fetchJsonWithRetry(
        `https://api.openalex.org/works?${params.toString()}`,
        { "User-Agent": userAgent, Accept: "application/json" },
        `OpenAlex career citations page ${page}`,
      );
      const results = Array.isArray(data.results) ? data.results : [];
      for (const raw of results) {
        const w = raw as Record<string, unknown>;
        const doi = normalizeDoi(w.doi as string | null);
        const normTitle = normalizeText(cleanTitle(String(w.title ?? "")));
        const key = normTitle || doi || String(w.id ?? "");
        if (!key) continue;
        const cites = Number(w.cited_by_count ?? 0);
        dedupedCitations.set(key, Math.max(dedupedCitations.get(key) ?? 0, cites));
      }

      const totalCount = Number((data.meta as Record<string, unknown> | undefined)?.count ?? results.length);
      if (results.length < perPage || page * perPage >= totalCount) {
        break;
      }
    }
    const allCounts = Array.from(dedupedCitations.values());
    careerCitations = allCounts.reduce((sum, c) => sum + c, 0);
    hIndex = calculateHIndex(allCounts);
    i10Index = allCounts.filter((c) => c >= 10).length;

    const maxMemberCites = allOrcids.reduce((mx, o) => Math.max(mx, membersMap[o]?.cited_by_count ?? 0), 0);
    if (careerCitations < maxMemberCites) careerCitations = maxMemberCites;
    const maxMemberH = allOrcids.reduce((mx, o) => Math.max(mx, membersMap[o]?.h_index ?? 0), 0);
    if (hIndex < maxMemberH) hIndex = maxMemberH;
    const maxMemberI10 = allOrcids.reduce((mx, o) => Math.max(mx, membersMap[o]?.i10_index ?? 0), 0);
    if (i10Index < maxMemberI10) i10Index = maxMemberI10;
  }

  return {
    updated: new Date().toISOString().slice(0, 10),
    source: "OpenAlex",
    career_citations: careerCitations,
    h_index: hIndex,
    i10_index: i10Index,
    members: membersMap,
  };
}

async function writeRenderedProfileYaml(metrics: ProfileMetricsData | null): Promise<void> {
  const rawProfile = await Deno.readTextFile(PROFILE_PATH);
  const membersByOrcid = metrics?.members ?? {};
  const lines = rawProfile.split(/\r?\n/);
  const outLines: string[] = [
    "# AUTO-GENERATED from data/profile.yml + OpenAlex citation metrics.",
    "# Do NOT edit this file directly — edit data/profile.yml instead.",
    "",
  ];

  let currentBlockHasManualCites = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^- /.test(line)) {
      currentBlockHasManualCites = false;
      for (let j = i + 1; j < lines.length && !/^- /.test(lines[j]); j++) {
        if (/^\s{2}cited_by_count:\s*/.test(lines[j])) {
          currentBlockHasManualCites = true;
          break;
        }
      }
    }
    outLines.push(line);

    const orcidMatch = line.match(/^\s{2}orcid:\s*(.+)$/);
    if (orcidMatch && !currentBlockHasManualCites) {
      const norm = normalizeOrcid(unquoteYaml(orcidMatch[1]));
      const m = norm ? membersByOrcid[norm] : undefined;
      if (m && m.cited_by_count > 0) {
        outLines.push(`  cited_by_count: ${m.cited_by_count}`);
      }
      if (m && m.h_index > 0) {
        outLines.push(`  h_index: ${m.h_index}`);
      }
      if (m && m.i10_index > 0) {
        outLines.push(`  i10_index: ${m.i10_index}`);
      }
    }
  }

  await Deno.writeTextFile(OUT_PROFILE_RENDERED_PATH, outLines.join("\n"));
}

async function loadCachedProfileMetrics(): Promise<ProfileMetricsData | null> {
  if (!(await fileExists(OUT_PROFILE_METRICS_PATH))) return null;
  try {
    return JSON.parse(await Deno.readTextFile(OUT_PROFILE_METRICS_PATH)) as ProfileMetricsData;
  } catch {
    return null;
  }
}

async function fetchFromOpenAlex(
  profiles: ResearcherProfile[],
  config: SyncConfig,
): Promise<{ pubs: Publication[]; collabs: CollaborationData | null; profileMetrics: ProfileMetricsData | null }> {
  const orcids = profiles.map((m) => normalizeOrcid(m.orcid)).filter(Boolean);
  if (orcids.length === 0) return { pubs: [], collabs: null, profileMetrics: null };

  const apiKey = await loadOpenAlexApiKey();
  const userAgent = config.contact_email
    ? `OdeiBarrenadaWebpage/1.0 (mailto:${config.contact_email})`
    : "OdeiBarrenadaWebpage/1.0 (https://orcid.org/0000-0003-2908-8176)";

  const filter = [
    `author.orcid:${orcids.join("|")}`,
    `from_publication_date:${config.from_year}-01-01`,
    "type:article|review|preprint|book-chapter",
    "is_retracted:false",
  ].join(",");

  const select = [
    "id",
    "doi",
    "title",
    "publication_year",
    "publication_date",
    "type",
    "cited_by_count",
    "primary_location",
    "open_access",
    "authorships",
    "primary_topic",
  ].join(",");

  const perPage = Math.min(100, config.max_results);
  const maxPages = Math.ceil(config.max_results / perPage);
  const rawWorks: Record<string, unknown>[] = [];

  for (let page = 1; page <= maxPages; page++) {
    const params = new URLSearchParams({
      filter,
      sort: "publication_date:desc",
      "per-page": String(perPage),
      page: String(page),
      select,
    });
    if (apiKey) params.set("api_key", apiKey);
    if (config.contact_email) params.set("mailto", config.contact_email);

    const url = `https://api.openalex.org/works?${params.toString()}`;
    const data = await fetchJsonWithRetry(
      url,
      { "User-Agent": userAgent, Accept: "application/json" },
      `OpenAlex works page ${page}`,
    );
    const results = Array.isArray(data.results) ? data.results : [];
    rawWorks.push(...results);

    const totalCount = Number((data.meta as Record<string, unknown> | undefined)?.count ?? results.length);
    if (results.length < perPage || rawWorks.length >= totalCount || rawWorks.length >= config.max_results) {
      break;
    }
  }

  const pubs: Publication[] = [];
  const instPaperCounts = new Map<
    string,
    {
      name: string;
      country_code: string;
      workIds: Set<string>;
      byTopicWorks: Map<string, Set<string>>;
      byMemberWorks: Map<string, Set<string>>;
      papers: CollaboratorPaper[];
    }
  >();
  const allCountries = new Set<string>();
  const countryWorks = new Map<string, Set<string>>();
  const countryTopicWorks = new Map<string, Map<string, Set<string>>>();
  const countryMemberWorks = new Map<string, Map<string, Set<string>>>();

  const addNestedSet = (
    outer: Map<string, Map<string, Set<string>>>,
    k1: string,
    k2: string,
    val: string,
  ) => {
    let m = outer.get(k1);
    if (!m) {
      m = new Map();
      outer.set(k1, m);
    }
    let s = m.get(k2);
    if (!s) {
      s = new Set();
      m.set(k2, s);
    }
    s.add(val);
  };

  for (const w of rawWorks) {
    const title = cleanTitle(String(w.title ?? ""));
    const workType = String(w.type ?? "article");
    if (isNoiseWork(title, workType)) continue;

    const year = Number(w.publication_year ?? 0);
    if (!year || year < config.from_year) continue;

    const date = String(w.publication_date ?? `${year}-01-01`);
    const doi = normalizeDoi(w.doi as string | null);
    const workKey = doi || normalizeText(title);

    const primaryLoc = (w.primary_location ?? {}) as Record<string, unknown>;
    const source = (primaryLoc.source ?? {}) as Record<string, unknown>;
    const journal = cleanJournal(String(source.display_name ?? (workType === "preprint" ? "Preprint" : "")));

    const oa = (w.open_access ?? {}) as Record<string, unknown>;
    const oaUrl = String(oa.oa_url ?? "");
    const landingUrl = String(primaryLoc.landing_page_url ?? "");
    const url = doi ? `https://doi.org/${doi}` : landingUrl || oaUrl;

    const authorships = Array.isArray(w.authorships) ? w.authorships : [];
    const authorEntries = authorships.map((a: Record<string, unknown>) => {
      const author = (a.author ?? {}) as Record<string, unknown>;
      return {
        name: String(author.display_name ?? a.raw_author_name ?? "").trim(),
        orcid: String(author.orcid ?? ""),
      };
    }).filter((a) => a.name.length > 0);

    const { plain, marked, matchedMembers } = formatAuthors(authorEntries, profiles);
    if (matchedMembers.length === 0) continue;

    const primaryTopic = ((w.primary_topic ?? {}) as Record<string, unknown>).display_name;
    const topics = (doi && config.topic_overrides.get(doi)) || classifyTopics(title, journal, String(primaryTopic ?? ""));
    const workTypeLabel = formatWorkTypeLabel(workType);

    // Track unique collaborating partner institutions and countries for this publication
    const seenInstsForWork = new Set<string>();
    const seenCountriesForWork = new Set<string>();
    for (const a of authorships) {
      const insts = Array.isArray((a as Record<string, unknown>).institutions)
        ? ((a as Record<string, unknown>).institutions as Record<string, unknown>[])
        : [];
      for (const inst of insts) {
        const rawId = String(inst.id ?? "");
        const shortId = rawId.replace(/^https?:\/\/openalex\.org\//i, "");
        const instName = String(inst.display_name ?? "").trim();
        const cc = String(inst.country_code ?? "").trim().toUpperCase();
        if (!shortId || !instName || isHomeInstitution(shortId, instName)) continue;
        if (seenInstsForWork.has(shortId)) continue;
        seenInstsForWork.add(shortId);

        if (cc && !seenCountriesForWork.has(cc)) {
          seenCountriesForWork.add(cc);
          allCountries.add(cc);
          let cw = countryWorks.get(cc);
          if (!cw) {
            cw = new Set();
            countryWorks.set(cc, cw);
          }
          cw.add(workKey);
          for (const t of topics) addNestedSet(countryTopicWorks, t, cc, workKey);
          for (const m of matchedMembers) addNestedSet(countryMemberWorks, m, cc, workKey);
        }

        const entry = instPaperCounts.get(shortId) ?? {
          name: instName,
          country_code: cc,
          workIds: new Set<string>(),
          byTopicWorks: new Map<string, Set<string>>(),
          byMemberWorks: new Map<string, Set<string>>(),
          papers: [],
        };
        entry.workIds.add(workKey);
        for (const t of topics) {
          let ts = entry.byTopicWorks.get(t);
          if (!ts) {
            ts = new Set();
            entry.byTopicWorks.set(t, ts);
          }
          ts.add(workKey);
        }
        for (const m of matchedMembers) {
          let ms = entry.byMemberWorks.get(m);
          if (!ms) {
            ms = new Set();
            entry.byMemberWorks.set(m, ms);
          }
          ms.add(workKey);
        }
        if (entry.papers.length < 6 && !entry.papers.some((p) => p.title === title)) {
          entry.papers.push({ title, year, url, topics, members: matchedMembers });
        }
        instPaperCounts.set(shortId, entry);
      }
    }

    pubs.push({
      title,
      date,
      year,
      authors: plain,
      authors_marked: marked,
      journal: journal || "Journal article",
      doi,
      url,
      oa_url: oaUrl,
      cited_by: Number(w.cited_by_count ?? 0),
      topic: topics[0],
      topics,
      work_type: workType,
      work_type_label: workTypeLabel,
      members: matchedMembers,
      categories: [...topics, workTypeLabel],
    });
  }

  // Select collaborating institutions (include all up to 65 + ensure every country is represented)
  const allRanked = Array.from(instPaperCounts.entries()).sort(
    (a, b) => b[1].workIds.size - a[1].workIds.size,
  );
  const selectedIds = new Set<string>();
  for (const [id] of allRanked) {
    if (selectedIds.size >= 65) break;
    selectedIds.add(id);
  }
  const seenCountries = new Set<string>();
  for (const [id, info] of allRanked) {
    if (!info.country_code || seenCountries.has(info.country_code)) continue;
    seenCountries.add(info.country_code);
    selectedIds.add(id);
  }

  const candidateIds = Array.from(selectedIds);
  let collabs: CollaborationData | null = null;

  if (candidateIds.length > 0) {
    const geoMap = await fetchInstitutionGeos(
      candidateIds,
      apiKey,
      config.contact_email,
      userAgent,
    );

    // Home hub: Pittsburgh, PA, USA (Magee-Womens Research Institute · University of Pittsburgh)
    const originLat = 40.4406;
    const originLon = -79.9959;

    const hubs = new Map<
      string,
      {
        city: string;
        country: string;
        country_code: string;
        lat: number;
        lon: number;
        workIds: Set<string>;
        byTopicWorks: Map<string, Set<string>>;
        byMemberWorks: Map<string, Set<string>>;
        institutions: { name: string; papers: number }[];
        recentPapers: Map<string, CollaboratorPaper>;
      }
    >();

    for (const id of candidateIds) {
      const info = instPaperCounts.get(id);
      const geo = geoMap.get(id);
      if (!info || !geo) continue;

      // Skip institutions located right inside Pittsburgh (< ~8 km away)
      if (Math.abs(geo.lat - originLat) < 0.06 && Math.abs(geo.lon - originLon) < 0.08) continue;

      const cityLabel = geo.city || geo.name || info.name;
      const hubKey = `${normalizeText(cityLabel)}::${(geo.country_code || info.country_code).toUpperCase()}`;

      let hub = hubs.get(hubKey);
      if (!hub) {
        hub = {
          city: cityLabel,
          country: geo.country || info.country_code,
          country_code: (geo.country_code || info.country_code).toUpperCase(),
          lat: Number(geo.lat.toFixed(4)),
          lon: Number(geo.lon.toFixed(4)),
          workIds: new Set<string>(),
          byTopicWorks: new Map<string, Set<string>>(),
          byMemberWorks: new Map<string, Set<string>>(),
          institutions: [],
          recentPapers: new Map<string, CollaboratorPaper>(),
        };
        hubs.set(hubKey, hub);
      }

      for (const wk of info.workIds) hub.workIds.add(wk);
      for (const [t, set] of info.byTopicWorks.entries()) {
        let hs = hub.byTopicWorks.get(t);
        if (!hs) {
          hs = new Set();
          hub.byTopicWorks.set(t, hs);
        }
        for (const wk of set) hs.add(wk);
      }
      for (const [m, set] of info.byMemberWorks.entries()) {
        let hs = hub.byMemberWorks.get(m);
        if (!hs) {
          hs = new Set();
          hub.byMemberWorks.set(m, hs);
        }
        for (const wk of set) hs.add(wk);
      }
      hub.institutions.push({ name: geo.name || info.name, papers: info.workIds.size });
      for (const p of info.papers) {
        if (!hub.recentPapers.has(p.title)) hub.recentPapers.set(p.title, p);
      }
    }

    const partners: CollaboratorNode[] = Array.from(hubs.entries())
      .map(([hubKey, hub]) => {
        hub.institutions.sort((a, b) => b.papers - a.papers);
        const topPapers = Array.from(hub.recentPapers.values())
          .sort((a, b) => b.year - a.year)
          .slice(0, 6);
        const by_topic: Record<string, number> = {};
        for (const [t, set] of hub.byTopicWorks.entries()) by_topic[t] = set.size;
        const by_member: Record<string, number> = {};
        for (const [m, set] of hub.byMemberWorks.entries()) by_member[m] = set.size;
        return {
          id: hubKey,
          name: hub.institutions[0].name,
          institutions: hub.institutions.slice(0, 4),
          city: hub.city,
          country: hub.country,
          country_code: hub.country_code,
          lat: hub.lat,
          lon: hub.lon,
          papers: hub.workIds.size,
          by_topic,
          by_member,
          recent_papers: topPapers,
        };
      })
      .sort((a, b) => b.papers - a.papers);

    const continentsSet = new Set<string>();
    for (const cc of allCountries) {
      const cont = COUNTRY_TO_CONTINENT[cc.toUpperCase()];
      if (cont) continentsSet.add(cont);
    }
    const continents = Array.from(continentsSet).sort();

    const country_papers: Record<string, number> = {};
    for (const [cc, set] of countryWorks.entries()) country_papers[cc] = set.size;

    const country_papers_by_topic: Record<string, Record<string, number>> = {};
    for (const [t, cmap] of countryTopicWorks.entries()) {
      const rec: Record<string, number> = {};
      for (const [cc, set] of cmap.entries()) rec[cc] = set.size;
      country_papers_by_topic[t] = rec;
    }

    const country_papers_by_member: Record<string, Record<string, number>> = {};
    for (const [m, cmap] of countryMemberWorks.entries()) {
      const rec: Record<string, number> = {};
      for (const [cc, set] of cmap.entries()) rec[cc] = set.size;
      country_papers_by_member[m] = rec;
    }

    const available_topics = Array.from(countryTopicWorks.keys()).sort((a, b) => {
      const ia = PREFERRED_TOPIC_ORDER.indexOf(a);
      const ib = PREFERRED_TOPIC_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
    const available_members = profiles
      .map((m) => m.name)
      .filter((n) => countryMemberWorks.has(n));

    collabs = {
      updated: new Date().toISOString().slice(0, 10),
      from_year: config.from_year,
      origin: {
        name: "Magee-Womens Research Institute · University of Pittsburgh",
        short_name: "Pittsburgh",
        city: "Pittsburgh",
        country: "United States",
        country_code: "US",
        lat: originLat,
        lon: originLon,
      },
      total_institutions: instPaperCounts.size,
      total_countries: allCountries.size,
      total_continents: continents.length,
      continents,
      available_topics,
      available_members,
      country_papers,
      country_papers_by_topic,
      country_papers_by_member,
      partners,
    };
  }

  const profileMetrics = await fetchProfileMetricsFromOpenAlex(
    profiles,
    apiKey,
    config.contact_email,
    userAgent,
  );

  return { pubs, collabs, profileMetrics };
}

// ---------------------------------------------------------------------------
// Data source 2: ORCID Public API Fallback (Zero API Key Required)
// ---------------------------------------------------------------------------

async function fetchFromOrcidFallback(
  profiles: ResearcherProfile[],
  config: SyncConfig,
): Promise<Publication[]> {
  const byKey = new Map<string, Publication>();

  for (const member of profiles) {
    const orcid = normalizeOrcid(member.orcid);
    if (!orcid) continue;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    try {
      const resp = await fetch(`https://pub.orcid.org/v3.0/${orcid}/works`, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      const groups = Array.isArray(data.group) ? data.group : [];

      for (const grp of groups) {
        const summaries = Array.isArray(grp["work-summary"]) ? grp["work-summary"] : [];
        const s = summaries[0];
        if (!s) continue;

        const title = cleanTitle(String(s.title?.title?.value ?? ""));
        const rawType = String(s.type ?? "journal-article").toLowerCase();
        if (isNoiseWork(title, rawType)) continue;

        const pubDate = s["publication-date"] ?? {};
        const year = Number(pubDate.year?.value ?? 0);
        if (!year || year < config.from_year) continue;

        const month = String(pubDate.month?.value ?? "01").padStart(2, "0");
        const day = String(pubDate.day?.value ?? "01").padStart(2, "0");
        const date = `${year}-${month}-${day}`;

        const extIds = Array.isArray(grp["external-ids"]?.["external-id"])
          ? grp["external-ids"]["external-id"]
          : [];
        const doiObj = extIds.find(
          (id: Record<string, unknown>) => String(id["external-id-type"]).toLowerCase() === "doi",
        );
        const doi = normalizeDoi(doiObj?.["external-id-value"] ?? "");
        const journal = cleanJournal(String(s["journal-title"]?.value ?? "Journal article"));
        const url = doi ? `https://doi.org/${doi}` : String(s.url?.value ?? "");

        const workType = rawType.includes("preprint")
          ? "preprint"
          : rawType.includes("book-chapter")
            ? "book-chapter"
            : "article";
        const workTypeLabel = formatWorkTypeLabel(workType);

        const dedupeKey = doi || normalizeText(title);
        if (!byKey.has(dedupeKey)) {
          const topics = classifyTopics(title, journal);
          byKey.set(dedupeKey, {
            title,
            date,
            year,
            authors: member.name,
            authors_marked: `[[${member.name}]]`,
            journal,
            doi,
            url,
            oa_url: "",
            cited_by: 0,
            topic: topics[0],
            topics,
            work_type: workType,
            work_type_label: workTypeLabel,
            members: [member.name],
            categories: [...topics, workTypeLabel],
          });
        }
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return Array.from(byKey.values());
}

// ---------------------------------------------------------------------------
// Merge, deduplicate (prefer published journal article over preprint) & sort
// ---------------------------------------------------------------------------

function mergeAndDeduplicate(
  fetched: Publication[],
  manualRaw: Record<string, unknown>[],
  profiles: ResearcherProfile[],
  config: SyncConfig,
): Publication[] {
  const excludedDois = new Set(config.exclude_dois.map((d) => normalizeDoi(d)).filter(Boolean));
  const byTitle = new Map<string, Publication>();
  const byDoi = new Map<string, string>();

  const defaultMemberNames = profiles.map((p) => p.name);

  const manualPubs: Publication[] = manualRaw
    .map((m) => {
      const title = cleanTitle(String(m.title ?? ""));
      const year = Number(m.year ?? 0);
      const date = String(m.date ?? `${year}-01-01`);
      const doi = normalizeDoi(String(m.doi ?? ""));
      const journal = cleanJournal(String(m.journal ?? ""));
      const authors = String(m.authors ?? "");
      const members = Array.isArray(m.members) && m.members.length > 0
        ? (m.members as string[])
        : defaultMemberNames;
      const manualTopics = Array.isArray(m.topics)
        ? (m.topics as string[])
        : String(m.topic ?? "").trim()
          ? [String(m.topic).trim()]
          : classifyTopics(title, journal);
      const workType = String(m.work_type ?? "article");
      const workTypeLabel = formatWorkTypeLabel(workType);
      let authorsMarked = authors;
      for (const mem of profiles) {
        authorsMarked = authorsMarked.replaceAll(mem.name, `[[${mem.name}]]`);
      }
      return {
        title,
        date,
        year,
        authors,
        authors_marked: authorsMarked,
        journal,
        doi,
        url: String(m.url ?? (doi ? `https://doi.org/${doi}` : "")),
        oa_url: String(m.oa_url ?? ""),
        cited_by: Number(m.cited_by ?? 0),
        topic: manualTopics[0],
        topics: manualTopics,
        work_type: workType,
        work_type_label: workTypeLabel,
        members,
        categories: [...manualTopics, workTypeLabel],
      };
    })
    .filter((p) => p.title.length > 0 && p.year >= config.from_year);

  const scoreQuality = (p: Publication): number => {
    let score = 0;
    if (p.work_type !== "preprint") score += 10;
    if (p.doi) score += 4;
    if (p.journal && p.journal !== "Preprint" && p.journal !== "Journal article") score += 3;
    if (p.oa_url) score += 1;
    score += Math.min(p.members.length, 5);
    return score;
  };

  for (const pub of [...manualPubs, ...fetched]) {
    if (pub.doi && excludedDois.has(pub.doi)) continue;
    if (pub.doi && config.topic_overrides.has(pub.doi)) {
      const overrideTopics = config.topic_overrides.get(pub.doi)!;
      if (overrideTopics.length > 0) {
        pub.topics = overrideTopics;
        pub.topic = overrideTopics[0];
        pub.categories = [...overrideTopics, pub.work_type_label];
      }
    }

    const titleKey = normalizeText(pub.title);
    const existingKey = (pub.doi && byDoi.get(pub.doi)) || (byTitle.has(titleKey) ? titleKey : "");

    if (!existingKey) {
      byTitle.set(titleKey, pub);
      if (pub.doi) byDoi.set(pub.doi, titleKey);
    } else {
      const existing = byTitle.get(existingKey)!;
      const maxCitations = Math.max(pub.cited_by, existing.cited_by);
      if (scoreQuality(pub) > scoreQuality(existing)) {
        const mergedMembers = profiles
          .map((m) => m.name)
          .filter((n) => pub.members.includes(n) || existing.members.includes(n));
        pub.members = mergedMembers;
        pub.categories = [...pub.topics, pub.work_type_label];
        pub.cited_by = maxCitations;
        byTitle.set(existingKey, pub);
        if (pub.doi) byDoi.set(pub.doi, existingKey);
      } else {
        existing.cited_by = maxCitations;
      }
    }
  }

  return Array.from(byTitle.values()).sort((a, b) => {
    if (b.date !== a.date) return b.date.localeCompare(a.date);
    return b.cited_by - a.cited_by;
  });
}

function selectHighlights(pubs: Publication[], config: SyncConfig): Publication[] {
  const chosen: Publication[] = [];
  const used = new Set<string>();

  for (const rawDoi of config.pinned_highlight_dois) {
    const target = normalizeDoi(rawDoi);
    const match = pubs.find((p) => p.doi === target);
    if (match && !used.has(match.title)) {
      chosen.push(match);
      used.add(match.title);
    }
  }

  const candidates = [...pubs]
    .filter((p) => p.work_type !== "preprint")
    .sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return b.cited_by - a.cited_by;
    });

  for (const p of candidates) {
    if (chosen.length >= config.home_highlights_count) break;
    if (!used.has(p.title)) {
      chosen.push(p);
      used.add(p.title);
    }
  }

  return chosen.slice(0, config.home_highlights_count);
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

async function fileExists(path: string): Promise<boolean> {
  try {
    await Deno.stat(path);
    return true;
  } catch {
    return false;
  }
}

async function isCacheFresh(path: string): Promise<boolean> {
  try {
    const info = await Deno.stat(path);
    if (!info.mtime) return false;
    return Date.now() - info.mtime.getTime() < CACHE_TTL_MS;
  } catch {
    return false;
  }
}

async function getPrimaryProfileImage(): Promise<string> {
  try {
    const raw = await Deno.readTextFile(PROFILE_PATH);
    const m = raw.match(/^\s{2}image:\s*["']?([^"'\r\n]+)["']?/m);
    if (m && m[1].trim()) return m[1].trim();
  } catch {
    // ignore
  }
  return "images/odei-barrenada.svg";
}

async function syncProfileImageInVars(profileImage: string): Promise<void> {
  if (!(await fileExists(OUT_VARS_PATH))) return;
  try {
    const content = await Deno.readTextFile(OUT_VARS_PATH);
    const line = `profile_image: "${profileImage}"`;
    const next = /^profile_image:\s*.+$/m.test(content)
      ? content.replace(/^profile_image:\s*.+$/m, line)
      : content.trimEnd() + `\n${line}\n`;
    await Deno.writeTextFile(OUT_VARS_PATH, next);
  } catch {
    // ignore
  }
}

async function main() {
  const skip = Deno.env.get("SKIP_PUB_SYNC") === "1";
  const force = Deno.env.get("FORCE_PUB_SYNC") === "1";
  const isCi = Deno.env.get("CI") === "true" || Boolean(Deno.env.get("GITLAB_CI")) || Boolean(Deno.env.get("GITHUB_ACTIONS"));

  const hasCache = (await fileExists(OUT_PUBS_PATH)) && (await fileExists(OUT_HIGHLIGHTS_PATH));
  const cachedProfileMetrics = await loadCachedProfileMetrics();
  const profileImage = await getPrimaryProfileImage();

  if (skip && hasCache) {
    await writeRenderedProfileYaml(cachedProfileMetrics);
    await syncProfileImageInVars(profileImage);
    console.log("[sync-publications] SKIP_PUB_SYNC=1 — using cached publications.");
    return;
  }

  if (!isCi && !force && hasCache && cachedProfileMetrics && (await isCacheFresh(OUT_PUBS_PATH))) {
    await writeRenderedProfileYaml(cachedProfileMetrics);
    await syncProfileImageInVars(profileImage);
    console.log("[sync-publications] Local cache is <30 min old — skipping API call (set FORCE_PUB_SYNC=1 to refresh).");
    return;
  }

  const profileRaw = parseSimpleYamlListOfObjects(await Deno.readTextFile(PROFILE_PATH));
  const profiles: ResearcherProfile[] = profileRaw.map((row) => ({
    name: String(row.name ?? ""),
    display_name: String(row.display_name ?? row.name ?? ""),
    section: String(row.section ?? "researcher"),
    orcid: String(row.orcid ?? ""),
    aliases: Array.isArray(row.aliases) ? (row.aliases as string[]) : [],
  })).filter((m) => m.name.length > 0);

  const cfgRaw = parseSimpleYamlObject(await Deno.readTextFile(CONFIG_PATH));
  const rawOverrides = Array.isArray(cfgRaw.topic_overrides)
    ? (cfgRaw.topic_overrides as string[])
    : [];
  const topicOverrides = new Map<string, string[]>();
  for (const line of rawOverrides) {
    const parts = String(line).split("|");
    if (parts.length < 2) continue;
    const doiKey = normalizeDoi(parts[0]);
    const topicsList = parts
      .slice(1)
      .join("|")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (doiKey && topicsList.length > 0) {
      topicOverrides.set(doiKey, topicsList);
    }
  }

  const config: SyncConfig = {
    from_year: Number(cfgRaw.from_year ?? 2018),
    max_results: Number(cfgRaw.max_results ?? 250),
    contact_email: String(cfgRaw.contact_email ?? ""),
    home_highlights_count: Number(cfgRaw.home_highlights_count ?? 3),
    pinned_highlight_dois: Array.isArray(cfgRaw.pinned_highlight_dois)
      ? (cfgRaw.pinned_highlight_dois as string[])
      : [],
    exclude_dois: Array.isArray(cfgRaw.exclude_dois)
      ? (cfgRaw.exclude_dois as string[])
      : [],
    topic_overrides: topicOverrides,
  };

  const manualRaw = (await fileExists(MANUAL_PATH))
    ? parseSimpleYamlListOfObjects(await Deno.readTextFile(MANUAL_PATH))
    : [];

  let fetched: Publication[] = [];
  let collabs: CollaborationData | null = null;
  let profileMetrics: ProfileMetricsData | null = null;
  let sourceLabel = "OpenAlex";
  const isScheduledCi =
    Deno.env.get("CI_PIPELINE_SOURCE") === "schedule" ||
    Deno.env.get("GITHUB_EVENT_NAME") === "schedule";
  const strictSync = Deno.env.get("STRICT_SYNC") === "1" || isScheduledCi;
  const maxOpenAlexPasses = Number(Deno.env.get("SYNC_MAX_ATTEMPTS") ?? (isCi ? 2 : 1));
  const retryDelaySec = Number(Deno.env.get("SYNC_RETRY_DELAY_SECONDS") ?? (isCi ? 60 : 10));

  let openAlexErr: unknown = null;
  for (let pass = 1; pass <= Math.max(1, maxOpenAlexPasses); pass++) {
    try {
      console.log(
        `[sync-publications] Fetching publications since ${config.from_year} via OpenAlex (pass ${pass}/${Math.max(1, maxOpenAlexPasses)})...`,
      );
      const oaRes = await fetchFromOpenAlex(profiles, config);
      if (oaRes.pubs.length === 0) {
        throw new Error("OpenAlex returned 0 matching publications");
      }
      if (!oaRes.collabs || oaRes.collabs.partners.length === 0) {
        throw new Error("OpenAlex returned 0 mapped collaboration partners");
      }
      if (!oaRes.profileMetrics || oaRes.profileMetrics.career_citations <= 0) {
        throw new Error("OpenAlex returned invalid citation metrics");
      }
      fetched = oaRes.pubs;
      collabs = oaRes.collabs;
      profileMetrics = oaRes.profileMetrics;
      openAlexErr = null;
      break;
    } catch (err) {
      openAlexErr = err;
      if (pass < Math.max(1, maxOpenAlexPasses)) {
        console.warn(
          `[sync-publications] OpenAlex sync failed or incomplete (${String(err)}). Waiting ${retryDelaySec}s before retrying...`,
        );
        await sleep(retryDelaySec * 1000);
      }
    }
  }

  if (fetched.length === 0) {
    if (strictSync) {
      throw new Error(
        `OpenAlex sync failed after ${Math.max(1, maxOpenAlexPasses)} passes (${String(openAlexErr)}). Failing scheduled/strict build so CI retries and preserves the previous live site.`,
      );
    }
    if (hasCache) {
      await writeRenderedProfileYaml(cachedProfileMetrics);
      console.warn(
        `[sync-publications] OpenAlex unavailable after retries (${String(openAlexErr)}) — keeping existing OpenAlex cache intact.`,
      );
      return;
    }
    console.warn(`[sync-publications] OpenAlex unavailable (${String(openAlexErr)}) and no local cache exists. Trying ORCID Public API fallback...`);
    sourceLabel = "ORCID Public API";
    try {
      fetched = await fetchFromOrcidFallback(profiles, config);
    } catch (orcidErr) {
      console.warn(`[sync-publications] ORCID fallback also failed (${String(orcidErr)}).`);
    }
  }

  if (fetched.length === 0) {
    throw new Error("Could not fetch publications and no local cache exists.");
  }

  const merged = mergeAndDeduplicate(fetched, manualRaw, profiles, config);
  const highlights = selectHighlights(merged, config);
  const today = new Date().toISOString().slice(0, 10);
  const earliestYear = merged.reduce((min, p) => Math.min(min, p.year), merged[0]?.year ?? config.from_year);

  await Deno.writeTextFile(
    OUT_PUBS_PATH,
    serializePublicationsYaml(
      merged,
      `# AUTO-GENERATED by scripts/sync-publications.ts on ${today} from ${sourceLabel}\n# Edit data/profile.yml, data/publications_config.yml, or data/publications_manual.yml instead.`,
    ),
  );

  await Deno.writeTextFile(
    OUT_HIGHLIGHTS_PATH,
    serializePublicationsYaml(
      highlights,
      `# AUTO-GENERATED Home page highlights on ${today} from ${sourceLabel}`,
    ),
  );

  let collabInstCount = 0;
  let collabCountryCount = 0;
  let collabContinentCount = 0;
  if (collabs && collabs.partners.length > 0) {
    const jsonStr = JSON.stringify(collabs, null, 2);
    await Deno.writeTextFile(OUT_COLLABS_PATH, jsonStr + "\n");
    await Deno.writeTextFile(OUT_COLLABS_JS_PATH, `window.__COLLAB_DATA__ = ${JSON.stringify(collabs)};\n`);
    collabInstCount = collabs.total_institutions;
    collabCountryCount = collabs.total_countries;
    collabContinentCount = collabs.total_continents;
  } else if (await fileExists(OUT_COLLABS_PATH)) {
    try {
      const existingCollabs = JSON.parse(await Deno.readTextFile(OUT_COLLABS_PATH)) as CollaborationData;
      collabInstCount = existingCollabs.total_institutions ?? 0;
      collabCountryCount = existingCollabs.total_countries ?? 0;
      collabContinentCount = existingCollabs.total_continents ?? 0;
      if (!(await fileExists(OUT_COLLABS_JS_PATH))) {
        await Deno.writeTextFile(
          OUT_COLLABS_JS_PATH,
          `window.__COLLAB_DATA__ = ${JSON.stringify(existingCollabs)};\n`,
        );
      }
    } catch {
      // ignore invalid cache
    }
  }

  const effectiveMetrics = profileMetrics ?? cachedProfileMetrics;
  if (profileMetrics) {
    await Deno.writeTextFile(OUT_PROFILE_METRICS_PATH, JSON.stringify(profileMetrics, null, 2) + "\n");
  }
  await writeRenderedProfileYaml(effectiveMetrics);

  const totalCitations = merged.reduce((sum, p) => sum + (Number.isFinite(p.cited_by) ? p.cited_by : 0), 0);
  const careerCitations = effectiveMetrics?.career_citations ?? totalCitations;
  const hIndex = effectiveMetrics?.h_index ?? calculateHIndex(merged.map((p) => p.cited_by));
  const varsContent = [
    "# AUTO-GENERATED site metrics updated on every publication sync",
    `profile_image: "${profileImage}"`,
    `pub_count: "${merged.length}"`,
    `total_citations: "${totalCitations.toLocaleString("en-US")}"`,
    `career_citations: "${careerCitations.toLocaleString("en-US")}"`,
    `h_index: "${hIndex}"`,
    `from_year: "${earliestYear}"`,
    `collab_institutions: "${collabInstCount}"`,
    `collab_countries: "${collabCountryCount}"`,
    `collab_continents: "${collabContinentCount}"`,
    `last_synced: "${today}"`,
    `sync_source: "${sourceLabel}"`,
    "",
  ].join("\n");
  await Deno.writeTextFile(OUT_VARS_PATH, varsContent);

  console.log(
    `[sync-publications] Synced ${merged.length} publications (${careerCitations.toLocaleString("en-US")} citations, h-index ${hIndex}, ${highlights.length} highlights, ${collabs?.partners.length ?? 0} mapped hubs across ${collabCountryCount} countries and ${collabContinentCount} continents) from ${sourceLabel} on ${today}.`,
  );
}

await main();
