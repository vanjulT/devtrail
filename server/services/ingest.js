import Document from "../models/Document.js";
import { readPdfPages, chunkPages } from "./pdf.js";
import { embedChunks } from "./embeddings.js";
import { saveChunks } from "./vectorStore.js";

export const MAX_SIZE_MB = 25;
const MAX_CHUNKS = 1500; // about 600 pages of text: protects the free AI limits and the 512 MB server

// Turns one PDF into a ready document: read its text, cut it into pieces, embed and save them.
// Used by both the upload button and the free books page.
// If something goes wrong, the document is saved as "failed" and the error carries it.
export async function ingestPdf({ userId, buffer, title, originalName, sizeBytes }) {
  const document = await Document.create({ userId, title, originalName, sizeBytes });

  try {
    const { totalPages, pages } = await readPdfPages(buffer);
    const chunks = chunkPages(pages);

    if (chunks.length === 0) {
      throw new Error("No readable text in this PDF: its pages are images (a scan or an export as pictures). Run it through OCR first (for example Adobe Scan or ocrmypdf), then upload the new PDF.");
    }
    if (chunks.length > MAX_CHUNKS) {
      throw new Error(
        `This PDF has too much text (${totalPages} pages). The limit is about 600 pages: split it into smaller PDFs and upload them one by one.`
      );
    }

    const embeddings = await embedChunks(chunks.map((chunk) => chunk.text));
    await saveChunks({ userId, documentId: document._id, title, chunks, embeddings });

    document.pageCount = totalPages;
    document.chunkCount = chunks.length;
    document.status = "ready";
    await document.save();
    return document;
  } catch (error) {
    console.error("PDF processing failed:", error);
    document.status = "failed";
    document.errorMessage = error.message;
    await document.save();
    error.document = document;
    throw error;
  }
}
