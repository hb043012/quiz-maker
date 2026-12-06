import { readFileSync } from 'node:fs';
import { PdfReadError, readPdfPages } from './pdf-text.js';

const fixture = (name: string) =>
  new Uint8Array(
    readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url)),
  );

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

describe('readPdfPages', () => {
  it('글꼴을 내장하지 않은 한글 PDF에서도 페이지별 텍스트를 꺼낸다', async () => {
    const pages = await readPdfPages(fixture('tcp-lecture.pdf'));
    expect(pages).toHaveLength(3);
    expect(pages[0]).toMatchObject({ pageNumber: 1 });
    expect(pages[0].text).toContain('3-way handshake');
    expect(pages[1].text).toContain('흐름 제어');
    expect(pages.some((p) => p.image)).toBe(false);
  });

  it('글자가 거의 없고 큰 그림이 있는 페이지만 PNG로 렌더링한다 (작은 로고는 무시)', async () => {
    const pages = await readPdfPages(fixture('image-pages.pdf'));
    expect(pages.map((p) => Boolean(p.image))).toEqual([false, true, false]);
    expect(Array.from(pages[1].image!.subarray(0, 4))).toEqual(PNG_SIGNATURE);
    expect(pages[1].text).toContain('기출문제');
  });

  it('PDF가 아닌 데이터는 PdfReadError', async () => {
    await expect(
      readPdfPages(new TextEncoder().encode('hello')),
    ).rejects.toBeInstanceOf(PdfReadError);
  });
});
