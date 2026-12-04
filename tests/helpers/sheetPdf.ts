import type { PdfProblem, SheetForPdf, SheetLayout } from '../../src/app/sheetPdf';
import { PdfError, setSheetPdfApiForTests } from '../../src/app/sheetPdf';

// A stand-in for the server's PDF maker (plan section 21). Each call to `make` takes the next answer in `answers`
// (the last one repeats): an address, or a problem. It keeps every sheet it was sent. `layout`, when set, is what
// the server says it read back from each PDF (null by default, as for a PDF it could not read).
export function standInPdf(...answers: (string | PdfProblem)[]): { sent: SheetForPdf[]; layout: SheetLayout | null } {
  const sent: SheetForPdf[] = [];
  const result: { sent: SheetForPdf[]; layout: SheetLayout | null } = { sent, layout: null };
  const queue = answers.length > 0 ? [...answers] : ['/api/sheet-pdf/' + 'a'.repeat(32)];
  setSheetPdfApiForTests({
    async make(sheet) {
      sent.push(sheet);
      const answer = (queue.length > 1 ? queue.shift() : queue[0]) ?? 'failed';
      if (answer.startsWith('/api/')) return { url: answer, layout: result.layout };
      throw new PdfError(answer as PdfProblem);
    },
    async fetchPdf() {
      return new Blob(['%PDF-1.7'], { type: 'application/pdf' });
    },
  });
  return result;
}
