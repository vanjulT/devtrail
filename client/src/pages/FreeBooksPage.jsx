import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../api.js";
import ArxivSearch from "../components/ArxivSearch.jsx";

// Size groups for the filter (in KB)
const SIZES = [
  { id: "all", label: "Any size" },
  { id: "small", label: "Small (under 500 KB)", test: (kb) => kb < 500 },
  { id: "medium", label: "Medium (500 KB – 1.5 MB)", test: (kb) => kb >= 500 && kb <= 1536 },
  { id: "large", label: "Large (over 1.5 MB)", test: (kb) => kb > 1536 },
];

const SORTS = {
  smallest: { label: "Smallest first", compare: (a, b) => a.sizeKB - b.sizeKB },
  largest: { label: "Largest first", compare: (a, b) => b.sizeKB - a.sizeKB },
  shortest: { label: "Fewest pages", compare: (a, b) => a.pages - b.pages },
  title: { label: "Title A–Z", compare: (a, b) => a.title.localeCompare(b.title) },
};

function formatSize(kb) {
  return kb < 1024 ? `${kb} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

// "minutes" was measured for each book (Gemini's free tier embeds about 90 pieces a minute)
function prepareTime(minutes) {
  return minutes <= 1 ? "Ready in about 1 minute" : `Ready in about ${minutes} minutes`;
}

function tabClass(isActive) {
  return `rounded-full px-4 py-1.5 text-sm transition-all ${
    isActive ? "bg-brand/10 text-brand" : "text-muted hover:text-ink"
  }`;
}

const selectClass =
  "rounded-md border border-line bg-card px-3 py-2 text-sm outline-none focus-visible:border-brand/60 focus-visible:ring-2 focus-visible:ring-brand/30";

export default function FreeBooksPage() {
  const [tab, setTab] = useState("books"); // "books" or "arxiv"
  const [books, setBooks] = useState([]);
  const [myDocuments, setMyDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [searchText, setSearchText] = useState("");
  const [topic, setTopic] = useState("All");
  const [size, setSize] = useState("all");
  const [sort, setSort] = useState("smallest");

  const [addingId, setAddingId] = useState(null);
  const [errors, setErrors] = useState({}); // bookId → error message

  function loadEverything() {
    setLoading(true);
    setLoadError("");
    Promise.all([apiFetch("/api/library"), apiFetch("/api/documents")])
      .then(([library, mine]) => {
        setBooks(library.books);
        setMyDocuments(mine.documents);
      })
      .catch((err) => setLoadError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadEverything();
  }, []);

  const topics = useMemo(() => [...new Set(books.map((book) => book.topic))].sort(), [books]);

  const visibleBooks = useMemo(() => {
    const search = searchText.trim().toLowerCase();
    const sizeGroup = SIZES.find((group) => group.id === size);
    return books
      .filter((book) => topic === "All" || book.topic === topic)
      .filter((book) => !sizeGroup.test || sizeGroup.test(book.sizeKB))
      .filter(
        (book) =>
          book.title.toLowerCase().includes(search) ||
          book.description.toLowerCase().includes(search) ||
          book.topic.toLowerCase().includes(search)
      )
      .sort(SORTS[sort].compare);
  }, [books, searchText, topic, size, sort]);

  // The user's copy of a free book, if they already added it
  function findMyCopy(book) {
    return myDocuments.find((doc) => doc.originalName === `${book.id}.pdf` && doc.status !== "failed");
  }

  async function handleAdd(book) {
    setAddingId(book.id);
    setErrors((previous) => ({ ...previous, [book.id]: "" }));
    try {
      const data = await apiFetch(`/api/library/${book.id}`, { method: "POST" });
      setMyDocuments((previous) => [data.document, ...previous]);
    } catch (err) {
      setErrors((previous) => ({ ...previous, [book.id]: err.message }));
    } finally {
      setAddingId(null);
    }
  }

  function clearFilters() {
    setSearchText("");
    setTopic("All");
    setSize("all");
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Free books</h1>
          <p className="text-sm text-muted">
            Free, legal PDFs for developers. Add one and DevTrail prepares it for chat, flashcards and quizzes.
          </p>
          <div className="mt-4 flex gap-1" role="tablist" aria-label="Where to find PDFs">
            <button role="tab" aria-selected={tab === "books"} onClick={() => setTab("books")} className={tabClass(tab === "books")}>
              Book list{books.length > 0 && ` (${books.length})`}
            </button>
            <button role="tab" aria-selected={tab === "arxiv"} onClick={() => setTab("arxiv")} className={tabClass(tab === "arxiv")}>
              Search arXiv papers
            </button>
          </div>
        </div>
        <Link to="/library" className="rounded-md px-3 py-2 text-sm text-muted hover:bg-raised hover:text-ink">
          Back to your library
        </Link>
      </div>

      {tab === "arxiv" && (
        <ArxivSearch
          myDocuments={myDocuments}
          onAdded={(document) => setMyDocuments((previous) => [document, ...previous])}
          inputClass={selectClass}
        />
      )}

      {tab === "books" && (
        <>
          {/* Search and filters */}
          <div className="grid gap-3 rounded-md border border-line bg-card p-4 md:grid-cols-[1fr_auto_auto_auto] md:items-end">
            <label className="grid gap-1 text-sm">
              <span className="text-soft">Search</span>
              <input
                type="search"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="For example: python, http, threads"
                className={selectClass}
              />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="text-soft">Topic</span>
              <select value={topic} onChange={(event) => setTopic(event.target.value)} className={selectClass}>
                <option value="All">All topics</option>
                {topics.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="text-soft">Size</span>
              <select value={size} onChange={(event) => setSize(event.target.value)} className={selectClass}>
                {SIZES.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="text-soft">Sort</span>
              <select value={sort} onChange={(event) => setSort(event.target.value)} className={selectClass}>
                {Object.entries(SORTS).map(([id, option]) => (
                  <option key={id} value={id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {loading && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-48 animate-pulse rounded-md bg-raised" />
              ))}
            </div>
          )}

          {!loading && loadError && (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 p-6 text-center">
              <p className="text-danger">{loadError}</p>
              <button onClick={loadEverything} className="mt-3 rounded-md border border-red-400/50 px-4 py-2 text-sm hover:bg-red-500/20">
                Try again
              </button>
            </div>
          )}

          {!loading && !loadError && visibleBooks.length === 0 && (
            <div className="rounded-md border border-dashed border-line-strong p-10 text-center">
              <p className="text-lg">No books match</p>
              <p className="mt-2 text-muted">Try another word, topic or size.</p>
              <button onClick={clearFilters} className="mt-4 rounded-md bg-brand/10 px-4 py-2 text-sm font-medium text-accent hover:bg-brand/20">
                Clear the filters
              </button>
            </div>
          )}

          {!loading && !loadError && visibleBooks.length > 0 && (
            <>
              <p className="text-sm text-muted">
                {visibleBooks.length} {visibleBooks.length === 1 ? "book" : "books"}
              </p>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {visibleBooks.map((book) => {
                  const myCopy = findMyCopy(book);
                  const isAdding = addingId === book.id;

                  return (
                    <li key={book.id} className="flex flex-col justify-between gap-4 rounded-md border border-line bg-card p-4">
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-2 text-xs">
                          <span className="rounded-full bg-brand/10 px-2 py-0.5 font-medium text-accent">{book.topic}</span>
                          {book.language !== "English" && (
                            <span className="rounded-full bg-raised px-2 py-0.5 text-soft">{book.language}</span>
                          )}
                        </div>
                        <h2 className="font-semibold break-words">{book.title}</h2>
                        <p className="text-sm text-soft">{book.author}</p>
                        <p className="text-sm text-muted">{book.description}</p>
                        <p className="text-sm text-muted">
                          {formatSize(book.sizeKB)} · {book.pages} pages ·{" "}
                          <a href={book.url} target="_blank" rel="noreferrer" className="underline hover:text-ink">
                            {book.source}
                          </a>
                        </p>
                        {errors[book.id] && <p className="text-sm text-danger">{errors[book.id]}</p>}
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
                            onClick={() => handleAdd(book)}
                            disabled={addingId !== null}
                            className="w-full rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-hover disabled:opacity-60"
                          >
                            {isAdding ? "Adding…" : "Add to my library"}
                          </button>
                          <p className="flex items-center gap-2 text-xs text-muted">
                            {isAdding && (
                              <span className="h-3 w-3 animate-spin rounded-full border-2 border-warn border-t-transparent" />
                            )}
                            {isAdding ? "Downloading and preparing it. Keep this page open." : prepareTime(book.minutes)}
                          </p>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
