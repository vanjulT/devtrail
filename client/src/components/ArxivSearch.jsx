import { useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../api.js";

// arXiv only tells us the length when the authors wrote it ("15 pages, 5 figures")
const LENGTHS = [
  { id: "all", label: "Any length" },
  { id: "short", label: "Short (up to 15 pages)", test: (pages) => pages <= 15 },
  { id: "medium", label: "Medium (16 – 40 pages)", test: (pages) => pages > 15 && pages <= 40 },
  { id: "long", label: "Long (over 40 pages)", test: (pages) => pages > 40 },
];

const EXAMPLES = ["retrieval augmented generation", "code generation", "web accessibility", "react hooks"];

// A paper page gives about 5 pieces, and Gemini's free tier embeds about 90 pieces a minute
function prepareTime(pages) {
  if (!pages) return "Usually ready in 1 to 3 minutes";
  const minutes = Math.ceil((pages * 5) / 90);
  return minutes <= 1 ? "Ready in about 1 minute" : `Ready in about ${minutes} minutes`;
}

function formatAuthors(authors) {
  return authors.length > 3 ? `${authors.slice(0, 3).join(", ")} et al.` : authors.join(", ");
}

function formatDate(date) {
  return new Date(date).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
}

const originalNameOf = (paperId) => `arxiv-${paperId.replace("/", "_")}.pdf`;

export default function ArxivSearch({ myDocuments, onAdded, inputClass }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("relevance");
  const [length, setLength] = useState("all");

  const [results, setResults] = useState(null); // null = no search yet
  const [lastSearch, setLastSearch] = useState(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  const [addingId, setAddingId] = useState(null);
  const [errors, setErrors] = useState({});
  const [openSummary, setOpenSummary] = useState(null);

  async function runSearch(search, append = false) {
    setSearching(true);
    setSearchError("");
    try {
      const params = new URLSearchParams({ q: search.query, sort: search.sort, start: String(search.start) });
      const data = await apiFetch(`/api/library/arxiv?${params}`);
      setResults((previous) => ({
        total: data.total,
        pageSize: data.pageSize,
        papers: append && previous ? [...previous.papers, ...data.papers] : data.papers,
      }));
      setLastSearch(search);
    } catch (err) {
      setSearchError(err.message);
    } finally {
      setSearching(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (query.trim().length < 2) {
      setSearchError("Type at least 2 letters to search.");
      return;
    }
    runSearch({ query: query.trim(), sort, start: 0 });
  }

  function searchExample(text) {
    setQuery(text);
    runSearch({ query: text, sort, start: 0 });
  }

  function loadMore() {
    runSearch({ ...lastSearch, start: results.papers.length }, true);
  }

  async function handleAdd(paper) {
    setAddingId(paper.id);
    setErrors((previous) => ({ ...previous, [paper.id]: "" }));
    try {
      const data = await apiFetch(`/api/library/arxiv/${encodeURIComponent(paper.id)}`, { method: "POST" });
      onAdded(data.document);
    } catch (err) {
      setErrors((previous) => ({ ...previous, [paper.id]: err.message }));
    } finally {
      setAddingId(null);
    }
  }

  const lengthGroup = LENGTHS.find((group) => group.id === length);
  const papers = results?.papers ?? [];
  const visiblePapers = lengthGroup.test
    ? papers.filter((paper) => paper.pages !== null && lengthGroup.test(paper.pages))
    : papers;
  const withoutLength = papers.filter((paper) => paper.pages === null).length;
  const canLoadMore = results && papers.length < results.total;

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="grid gap-3 rounded-md border border-line bg-card p-4 md:grid-cols-[1fr_auto_auto_auto] md:items-end"
      >
        <label className="grid gap-1 text-sm">
          <span className="text-soft">Search computer science papers on arXiv</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="For example: retrieval augmented generation"
            className={inputClass}
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-soft">Sort</span>
          <select value={sort} onChange={(event) => setSort(event.target.value)} className={inputClass}>
            <option value="relevance">Best match</option>
            <option value="newest">Newest first</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-soft">Length</span>
          <select value={length} onChange={(event) => setLength(event.target.value)} className={inputClass}>
            {LENGTHS.map((group) => (
              <option key={group.id} value={group.id}>
                {group.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          disabled={searching}
          className="rounded-md bg-brand px-5 py-2 text-sm font-semibold text-on-brand hover:bg-brand-hover disabled:opacity-60"
        >
          {searching && !results ? "Searching…" : "Search"}
        </button>
      </form>

      {searchError && (
        <p className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-danger">{searchError}</p>
      )}

      {/* Before the first search: a few ideas to click */}
      {results === null && !searching && (
        <div className="rounded-md border border-dashed border-line-strong p-8 text-center">
          <p className="text-lg">Over 2 million free papers</p>
          <p className="mt-2 text-muted">arXiv is a free library of research papers. Try one of these:</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {EXAMPLES.map((text) => (
              <button
                key={text}
                onClick={() => searchExample(text)}
                className="rounded-full bg-brand/10 px-3 py-1.5 text-sm text-accent hover:bg-brand/20"
              >
                {text}
              </button>
            ))}
          </div>
        </div>
      )}

      {searching && results === null && (
        <div className="grid gap-4 sm:grid-cols-2">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-48 animate-pulse rounded-md bg-raised" />
          ))}
        </div>
      )}

      {results && (
        <>
          <p className="text-sm text-muted">
            {results.total.toLocaleString("en-GB")} papers found · showing {visiblePapers.length}
            {length !== "all" && withoutLength > 0 && (
              <> · {withoutLength} without a page count are hidden by the length filter</>
            )}
          </p>

          {visiblePapers.length === 0 && (
            <div className="rounded-md border border-dashed border-line-strong p-8 text-center">
              <p className="text-lg">No papers to show</p>
              <p className="mt-2 text-muted">Try other words, or set the length to "Any length".</p>
            </div>
          )}

          <ul className="grid gap-4 sm:grid-cols-2">
            {visiblePapers.map((paper) => {
              const myCopy = myDocuments.find(
                (doc) => doc.originalName === originalNameOf(paper.id) && doc.status !== "failed"
              );
              const isAdding = addingId === paper.id;
              const isOpen = openSummary === paper.id;

              return (
                <li key={paper.id} className="flex flex-col justify-between gap-4 rounded-md border border-line bg-card p-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="rounded-full bg-brand/10 px-2 py-0.5 font-medium text-accent">{paper.category}</span>
                      <span className="rounded-full bg-raised px-2 py-0.5 text-soft">
                        {paper.pages ? `${paper.pages} pages` : "Length not given"}
                      </span>
                    </div>
                    <h2 className="font-semibold break-words">{paper.title}</h2>
                    <p className="text-sm text-soft">
                      {formatAuthors(paper.authors)} · {formatDate(paper.published)}
                    </p>
                    <p className={`text-sm text-muted ${isOpen ? "" : "line-clamp-3"}`}>{paper.summary}</p>
                    <div className="flex flex-wrap gap-3 text-sm">
                      <button onClick={() => setOpenSummary(isOpen ? null : paper.id)} className="text-accent hover:underline">
                        {isOpen ? "Show less" : "Read the summary"}
                      </button>
                      <a href={paper.url} target="_blank" rel="noreferrer" className="text-muted underline hover:text-ink">
                        Open on arXiv
                      </a>
                    </div>
                    {errors[paper.id] && <p className="text-sm text-danger">{errors[paper.id]}</p>}
                  </div>

                  {myCopy ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm text-success">In your library</span>
                      {myCopy.status === "ready" && (
                        <Link
                          to={`/chat?doc=${myCopy._id}`}
                          className="rounded-md bg-brand/10 px-3 py-1.5 text-sm font-medium text-accent hover:bg-brand/20"
                        >
                          Chat with this PDF
                        </Link>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <button
                        onClick={() => handleAdd(paper)}
                        disabled={addingId !== null}
                        className="w-full rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-hover disabled:opacity-60"
                      >
                        {isAdding ? "Adding…" : "Add to my library"}
                      </button>
                      <p className="flex items-center gap-2 text-xs text-muted">
                        {isAdding && (
                          <span className="h-3 w-3 animate-spin rounded-full border-2 border-warn border-t-transparent" />
                        )}
                        {isAdding ? "Downloading and preparing it. Keep this page open." : prepareTime(paper.pages)}
                      </p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {canLoadMore && (
            <div className="text-center">
              <button
                onClick={loadMore}
                disabled={searching}
                className="rounded-md border border-line-strong px-5 py-2 text-sm font-semibold hover:border-brand/50 hover:bg-brand/5 disabled:opacity-60"
              >
                {searching ? "Loading…" : "Show 20 more"}
              </button>
            </div>
          )}
        </>
      )}

      <p className="text-xs text-muted">
        Search results come from the{" "}
        <a href="https://info.arxiv.org/help/api/index.html" target="_blank" rel="noreferrer" className="underline">
          arXiv API
        </a>
        . Thank you to arXiv for use of its open access interoperability.
      </p>
    </div>
  );
}
