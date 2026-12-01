import express from "express";
import multer from "multer";
import Document from "../models/Document.js";
import requireAuth from "../middleware/requireAuth.js";
import { deleteChunks } from "../services/vectorStore.js";
import { ingestPdf, MAX_SIZE_MB } from "../services/ingest.js";

const router = express.Router();

// Keep the file in memory (we only need its text), only PDFs, max 25 MB
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SIZE_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype !== "application/pdf") {
      return cb(new Error("Only PDF files are allowed."));
    }
    cb(null, true);
  },
});

// Runs multer and turns its errors into clear messages
function receivePdf(req, res, next) {
  upload.single("file")(req, res, (error) => {
    if (error?.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ message: `The file is too big. The limit is ${MAX_SIZE_MB} MB.` });
    }
    if (error) {
      return res.status(400).json({ message: error.message });
    }
    if (!req.file) {
      return res.status(400).json({ message: "Please choose a PDF file." });
    }
    next();
  });
}

// Every route below needs a logged-in user
router.use(requireAuth);

// GET /api/documents: the user's library
router.get("/", async (req, res) => {
  try {
    const documents = await Document.find({ userId: req.userId }).sort({ createdAt: -1 });
    res.json({ documents });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Could not load your library." });
  }
});

// POST /api/documents: upload one PDF
router.post("/", receivePdf, async (req, res) => {
  try {
    const document = await ingestPdf({
      userId: req.userId,
      buffer: req.file.buffer,
      title: req.file.originalname.replace(/\.pdf$/i, ""),
      originalName: req.file.originalname,
      sizeBytes: req.file.size,
    });
    res.status(201).json({ document });
  } catch (error) {
    res.status(500).json({ message: `Could not process the PDF: ${error.message}`, document: error.document });
  }
});

// DELETE /api/documents/:id: remove a PDF and its pieces
router.delete("/:id", async (req, res) => {
  try {
    // Search by id AND owner, so nobody can delete someone else's PDF
    const document = await Document.findOne({ _id: req.params.id, userId: req.userId });
    if (!document) {
      return res.status(404).json({ message: "Document not found." });
    }

    await deleteChunks({ userId: req.userId, documentId: document._id, chunkCount: document.chunkCount });
    await document.deleteOne();
    res.json({ message: "Document deleted." });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Could not delete the document." });
  }
});

export default router;