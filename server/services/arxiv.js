// Live search in arXiv, the free library of research papers (https://arxiv.org).
// Its API is free and needs no key, but asks for at most one request every 3 seconds,
// so we wait our turn and keep recent searches in memory for 10 minutes.
const API_URL = "https://export.arxiv.org/api/query";
const RESULTS_PER_PAGE = 20;
const GAP_MS = 3100;
const CACHE_MS = 10 * 60 * 1000;
const TIME_LIMIT_MS = 20_000;

// New ids look like 2005.11401, old ones like cs/0112017
export const ARXIV_ID = /^(\d{4}\.\d{4,5}|[a-z-]+(\.[A-Z]{2})?\/\d{7})$/;

const cache = new Map(); // address → { time, data }
let nextFreeSlot = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Waits until 3 seconds have passed since our last request to arXiv
async function askArxiv(params) {
  const address = `${API_URL}?${new URLSearchParams(params)}`;
  const saved = cache.get(address);
  if (saved && Date.now() - saved.time < CACHE_MS) return saved.data;

  const now = Date.now();
  const wait = Math.max(0, nextFreeSlot - now);
  nextFreeSlot = Math.max(now, nextFreeSlot) + GAP_MS;
  if (wait > 0) await sleep(wait);

  const response = await fetch(address, {
    signal: AbortSignal.timeout(TIME_LIMIT_MS),
    headers: { "User-Agent": "DevTrail study app" },
  });
  if (!response.ok) {
    throw new Error(`arXiv answered with status ${response.status}`);
  }
  const data = parseFeed(await response.text());
  cache.set(address, { time: Date.now(), data });
  return data;
}

// arXiv answers in XML (an Atom feed). These small helpers read the parts we need.
function decode(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (match, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function readTag(xml, name) {
  const match = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(xml);
  return match ? decode(match[1]) : "";
}

function parseFeed(xml) {
  const total = Number(readTag(xml, "opensearch:totalResults")) || 0;
  const entries = xml.split("<entry>").slice(1).map((part) => part.split("</entry>")[0]);

  const papers = entries
    .map((entry) => {
      // <id>http://arxiv.org/abs/2005.11401v4</id> → 2005.11401
      const id = (readTag(entry, "id").split("/abs/")[1] ?? "").replace(/v\d+$/, "");
      // Authors often write the length in the comment, for example "15 pages, 5 figures"
      const pagesMatch = /(\d+)\s*pages?\b/i.exec(readTag(entry, "arxiv:comment"));
      return {
        id,
        title: readTag(entry, "title"),
        summary: readTag(entry, "summary"),
        authors: [...entry.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((match) => decode(match[1])),
        published: readTag(entry, "published"),
        category: /<arxiv:primary_category[^>]*term="([^"]+)"/.exec(entry)?.[1] ?? "",
        pages: pagesMatch ? Number(pagesMatch[1]) : null,
        url: `https://arxiv.org/abs/${id}`,
      };
    })
    .filter((paper) => ARXIV_ID.test(paper.id)); // arXiv reports errors as a fake entry: skip it

  return { total, papers };
}

// Searches computer science papers (cs.*) that contain every word of the query
export async function searchArxiv({ query, sort = "relevance", start = 0 }) {
  const words = query
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8);
  if (words.length === 0) return { total: 0, papers: [] };

  return askArxiv({
    search_query: `(${words.map((word) => `all:${word}`).join(" AND ")}) AND cat:cs.*`,
    start: String(start),
    max_results: String(RESULTS_PER_PAGE),
    sortBy: sort === "newest" ? "submittedDate" : "relevance",
    sortOrder: "descending",
  });
}

// The details of one paper, or null if arXiv doesn't know it
export async function getArxivPaper(id) {
  const { papers } = await askArxiv({ id_list: id, max_results: "1" });
  return papers.find((paper) => paper.id === id) ?? null;
}

export const ARXIV_PAGE_SIZE = RESULTS_PER_PAGE;
