import { fileURLToPath } from 'node:url';
import { extractText, getDocumentProxy } from 'unpdf';
import type { PageText } from '../ai/chunk-pages.js';

export class PdfReadError extends Error {}

export const MAX_PAGES = 150;

// 한글 PDF 중에는 글꼴을 내장하지 않고 CID 글꼴(CMap)을 쓰는 파일이 많다.
// CMap 파일 위치를 알려주지 않으면 글자가 전부 빈 문자열로 추출된다.
const CMAP_URL = fileURLToPath(
  new URL('./cmaps/', import.meta.resolve('pdfjs-dist/package.json')),
);

/** PDF에서 페이지별 텍스트를 꺼낸다. */
export async function readPdfPages(data: Uint8Array): Promise<PageText[]> {
  let pdf;
  try {
    pdf = await getDocumentProxy(data, { cMapUrl: CMAP_URL, cMapPacked: true });
  } catch {
    throw new PdfReadError(
      'PDF 파일을 열 수 없습니다. 손상되었거나 암호가 걸린 파일인지 확인해 주세요.',
    );
  }

  if (pdf.numPages > MAX_PAGES) {
    throw new PdfReadError(
      `PDF는 ${MAX_PAGES}쪽까지 올릴 수 있습니다 (현재 ${pdf.numPages}쪽).`,
    );
  }

  const { text } = await extractText(pdf, { mergePages: false });
  const pages = text.map((t, i) => ({
    pageNumber: i + 1,
    text: t.replace(/\s+\n/g, '\n').trim(),
  }));

  if (pages.every((p) => p.text.length === 0)) {
    // 스캔한 이미지 PDF는 글자 정보가 없다.
    throw new PdfReadError(
      'PDF에서 글자를 찾지 못했습니다. 스캔한 이미지 PDF는 아직 지원하지 않습니다.',
    );
  }
  return pages;
}
