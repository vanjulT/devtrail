import express from "express";
import Document from "../models/Document.js";
import requireAuth from "../middleware/requireAuth.js";
import FREE_BOOKS from "../data/freeBooks.js";
import { ingestPdf, MAX_SIZE_MB } from "../services/ingest.js";
import { ARXIV_ID, ARXIV_PAGE_SIZE, getArxivPaper, searchArxiv } from "../services/arxiv.js";

const router = express.Router();
const MAX_BYTES = MAX_SIZE_MB * 1024 * 1024;
const DOWNLOAD_TIME_LIMIT_MS = 30_000;

// Downloads one PDF from its website and checks it really is a PDF under the size limit
async function downloadPdf(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(DOWNLOAD_TIME_LIMIT_MS),
    headers: { "User-Agent": "DevTrail study app" },
  });
  if (!response.ok) {
    throw new Error(`the website answered with status ${response.status}`);
  }

  const announcedSize = Number(response.headers.get("content-length") || 0);
  if (announcedSize > MAX_BYTES) {
    throw new Error(`the file is bigger than ${MAX_SIZE_MB} MB`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_BYTES) {
    throw new Error(`the file is bigger than ${MAX_SIZE_MB} MB`);
  }
  // Every PDF file starts with "%PDF-"
  if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw new Error("the link did not give a PDF file");
  }
  return buffer;
}

function reasonOf(error) {
  return error.name === "TimeoutError" ? "the website took too long to answer" : error.message;
}

// Shared by the book list and arXiv: skip duplicates, download, then prepare like an upload
async function addToLibrary(req, res, { url, title, originalName }) {
  const already = await Document.findOne({
    userId: req.userId,
    originalName,
    status: { $in: ["ready", "processing"] },
  });
  if (already) {
    return res.status(409).json({ message: "This PDF is already in your library.", document: already });
  }

  let buffer;
  try {
    buffer = await downloadPdf(url);
  } catch (error) {
    console.error(`Download of ${url} failed:`, error);
    return res.status(502).json({ message: `Could not download this PDF: ${reasonOf(error)}. Try again later.` });
  }

  try {
    const document = await ingestPdf({ userId: req.userId, buffer, title, originalName, sizeBytes: buffer.length });
    res.status(201).json({ document });
  } catch (error) {
    res.status(500).json({ message: `Could not process the PDF: ${error.message}`, document: error.document });
  }
}

router.use(requireAuth);

// GET /api/library: the free books anyone can add
router.get("/", (req, res) => {
  res.json({ books: FREE_BOOKS });
});

// GET /api/library/arxiv?q=rag&sort=relevance|newest&start=0: live search in arXiv
router.get("/arxiv", async (req, res) => {
  const query = String(req.query.q ?? "").trim().slice(0, 100);
  const sort = req.query.sort === "newest" ? "newest" : "relevance";
  const start = Math.min(Math.max(Number.parseInt(req.query.start, 10) || 0, 0), 980);

  if (query.length < 2) {
    return res.status(400).json({ message: "Type at least 2 letters to search." });
  }

  try {
    const { total, papers } = await searchArxiv({ query, sort, start });
    res.json({ total, papers, start, pageSize: ARXIV_PAGE_SIZE });
  } catch (error) {
    console.error("arXiv search failed:", error);
    res.status(502).json({ message: `arXiv search is not available right now (${reasonOf(error)}). Try again in a minute.` });
  }
});

// POST /api/library/arxiv/:paperId: add one arXiv paper (for example 2005.11401)
router.post("/arxiv/:paperId", async (req, res) => {
  const id = req.params.paperId;
  if (!ARXIV_ID.test(id)) {
    return res.status(400).json({ message: "This is not a valid arXiv id." });
  }

  let paper;
  try {
    paper = await getArxivPaper(id);
  } catch (error) {
    console.error("arXiv lookup failed:", error);
    return res.status(502).json({ message: `Could not reach arXiv (${reasonOf(error)}). Try again in a minute.` });
  }
  if (!paper) {
    return res.status(404).json({ message: "arXiv has no paper with this id." });
  }

  await addToLibrary(req, res, {
    url: `https://arxiv.org/pdf/${id}`,
    title: paper.title,
    originalName: `arxiv-${id.replace("/", "_")}.pdf`,
  });
});

// POST /api/library/:bookId: add one book from the list
router.post("/:bookId", async (req, res) => {
  const book = FREE_BOOKS.find((item) => item.id === req.params.bookId);
  if (!book) {
    return res.status(404).json({ message: "This book is not in the free library." });
  }
  await addToLibrary(req, res, { url: book.url, title: book.title, originalName: `${book.id}.pdf` });
});

export default router;
