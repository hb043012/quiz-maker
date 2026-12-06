import { fileURLToPath } from 'node:url';
import {
  extractText,
  getDocumentProxy,
  getResolvedPDFJS,
  renderPageAsImage,
} from 'unpdf';
import type { PageText } from '../ai/chunk-pages.js';

export class PdfReadError extends Error {}

export const MAX_PAGES = 150;
/** 그림으로 Claude에 보낼 수 있는 최대 페이지 수 (이미지는 토큰 비용이 크다) */
export const MAX_IMAGE_PAGES = 8;

// 한글 PDF 중에는 글꼴을 내장하지 않고 CID 글꼴(CMap)을 쓰는 파일이 많다.
// CMap 파일 위치를 알려주지 않으면 글자가 전부 빈 문자열로 추출된다.
const CMAP_URL = fileURLToPath(
  new URL('./cmaps/', import.meta.resolve('pdfjs-dist/package.json')),
);

/**
 * "그림 페이지" 판단 기준.
 * 슬라이드 PDF에는 학교 로고 같은 작은 그림이 모든 페이지에 들어 있으므로,
 * 글자가 거의 없고(공백 제외 60자 미만) 큰 그림(25만 픽셀 이상)이 있는 페이지만 고른다.
 * 예: 기출문제를 캡처해서 붙인 슬라이드
 */
const IMAGE_PAGE_MAX_CHARS = 60;
const IMAGE_PAGE_MIN_PIXELS = 250_000;
const RENDER_WIDTH = 1200;

/**
 * PDF에서 페이지별 텍스트를 꺼내고, 글자 대신 그림으로 된 페이지는 PNG로 렌더링한다.
 */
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
  const pages: PageText[] = text.map((t, i) => ({
    pageNumber: i + 1,
    text: t.replace(/\s+\n/g, '\n').trim(),
  }));

  const { OPS } = await getResolvedPDFJS();
  let imagePages = 0;
  for (const page of pages) {
    if (imagePages >= MAX_IMAGE_PAGES) break;
    if (page.text.replace(/\s/g, '').length >= IMAGE_PAGE_MAX_CHARS) continue;

    const pdfPage = await pdf.getPage(page.pageNumber);
    const ops = await pdfPage.getOperatorList();
    const hasLargeImage = ops.fnArray.some((fn, i) => {
      if (fn !== OPS.paintImageXObject && fn !== OPS.paintInlineImageXObject) {
        return false;
      }
      const [, width, height] = ops.argsArray[i] as [unknown, number, number];
      return width * height >= IMAGE_PAGE_MIN_PIXELS;
    });
    if (!hasLargeImage) continue;

    const scale = RENDER_WIDTH / pdfPage.getViewport({ scale: 1 }).width;
    page.image = await renderPageAsImage(pdf, page.pageNumber, {
      canvasImport: () => import('@napi-rs/canvas'),
      scale,
    });
    imagePages += 1;
  }

  if (pages.every((p) => p.text.length === 0 && !p.image)) {
    // 스캔한 이미지 PDF는 글자 정보가 없다.
    throw new PdfReadError(
      'PDF에서 글자를 찾지 못했습니다. 스캔한 이미지 PDF는 아직 지원하지 않습니다.',
    );
  }
  return pages;
}
