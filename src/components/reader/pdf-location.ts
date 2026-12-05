/** A stable physical PDF page location, scoped to its document. */
export function formatPdfPageLocation(documentId: string, page: number): string {
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new RangeError('PDF page must be a positive safe integer');
  }
  return `pdf-page:${encodeURIComponent(documentId)}:${page}`;
}

export function parsePdfPageLocation(location: string, documentId: string): number | null {
  const prefix = `pdf-page:${encodeURIComponent(documentId)}:`;
  if (!location.startsWith(prefix)) return null;
  const suffix = location.slice(prefix.length);
  if (!/^[1-9]\d*$/.test(suffix)) return null;
  const page = Number(suffix);
  return Number.isSafeInteger(page) ? page : null;
}

/** Physical page ratio, expressed as a percentage; unknown totals start at 0. */
export function pdfPageProgress(page: number, pageCount: number | null | undefined): number {
  if (!Number.isSafeInteger(pageCount) || !pageCount || pageCount < 1 || !Number.isFinite(page)) {
    return 0;
  }
  return Math.min(100, Math.max(0, (page / pageCount) * 100));
}

type VerticalBounds = { top: number; bottom: number };

/** Distance to the first line of reading, rather than to the start of a possibly very tall block. */
export function pdfParagraphDistance(paragraph: VerticalBounds, viewport: VerticalBounds): number | null {
  if (Math.min(paragraph.bottom, viewport.bottom) <= Math.max(paragraph.top, viewport.top)) return null;
  const readingLine = Math.min(viewport.bottom, viewport.top + 24);
  return Math.max(0, paragraph.top - readingLine, readingLine - paragraph.bottom);
}
