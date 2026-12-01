import express from "express";
import Document from "../models/Document.js";
import requireAuth from "../middleware/requireAuth.js";
import FREE_BOOKS from "../data/freeBooks.js";
import { ingestPdf, MAX_SIZE_MB } from "../services/ingest.js";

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

router.use(requireAuth);

// GET /api/library: the free books anyone can add
router.get("/", (req, res) => {
  res.json({ books: FREE_BOOKS });
});

// POST /api/library/:bookId: download one free book and add it to the user's library
router.post("/:bookId", async (req, res) => {
  const book = FREE_BOOKS.find((item) => item.id === req.params.bookId);
  if (!book) {
    return res.status(404).json({ message: "This book is not in the free library." });
  }

  const originalName = `${book.id}.pdf`;
  const already = await Document.findOne({
    userId: req.userId,
    originalName,
    status: { $in: ["ready", "processing"] },
  });
  if (already) {
    return res.status(409).json({ message: "This book is already in your library.", document: already });
  }

  let buffer;
  try {
    buffer = await downloadPdf(book.url);
  } catch (error) {
    console.error(`Download of ${book.url} failed:`, error);
    const reason = error.name === "TimeoutError" ? "the website took too long to answer" : error.message;
    return res.status(502).json({ message: `Could not download this book: ${reason}. Try again later.` });
  }

  try {
    const document = await ingestPdf({
      userId: req.userId,
      buffer,
      title: book.title,
      originalName,
      sizeBytes: buffer.length,
    });
    res.status(201).json({ document });
  } catch (error) {
    res.status(500).json({ message: `Could not process the PDF: ${error.message}`, document: error.document });
  }
});

export default router;
