import type { PdfProblem, SheetForPdf } from '../../src/app/sheetPdf';
import { PdfError, setSheetPdfApiForTests } from '../../src/app/sheetPdf';

// A stand-in for the server's PDF maker (plan section 21). Each call to `make` takes the next answer in `answers`
// (the last one repeats): an address, or a problem. It keeps every sheet it was sent.
export function standInPdf(...answers: (string | PdfProblem)[]): { sent: SheetForPdf[] } {
  const sent: SheetForPdf[] = [];
  const queue = answers.length > 0 ? [...answers] : ['/api/sheet-pdf/' + 'a'.repeat(32)];
  setSheetPdfApiForTests({
    async make(sheet) {
      sent.push(sheet);
      const answer = (queue.length > 1 ? queue.shift() : queue[0]) ?? 'failed';
      if (answer.startsWith('/api/')) return answer;
      throw new PdfError(answer as PdfProblem);
    },
    async fetchPdf() {
      return new Blob(['%PDF-1.7'], { type: 'application/pdf' });
    },
  });
  return { sent };
}
