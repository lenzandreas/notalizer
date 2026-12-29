/** Finds the score that our own PDFs carry. */
import type { PDFDocumentProxy } from 'pdfjs-dist'

/** The score our own exports carry with them. */
export async function attachment(doc: PDFDocumentProxy): Promise<string | undefined> {
  const list = await doc.getAttachments().catch(() => null)
  for (const [id, f] of list ?? []) {
    if (!/\.musicxml$/i.test(f.filename)) continue
    const content = await doc.getAttachmentContent(id).catch(() => null)
    if (content?.length) return new TextDecoder().decode(content)
  }
}
