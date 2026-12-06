import { readFileSync } from 'node:fs';
import { PdfReadError, readPdfPages } from './pdf-text.js';

const fixture = (name: string) =>
  new Uint8Array(
    readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url)),
  );

describe('readPdfPages', () => {
  it('글꼴을 내장하지 않은 한글 PDF에서도 페이지별 텍스트를 꺼낸다', async () => {
    const pages = await readPdfPages(fixture('tcp-lecture.pdf'));
    expect(pages).toHaveLength(3);
    expect(pages[0]).toMatchObject({ pageNumber: 1 });
    expect(pages[0].text).toContain('3-way handshake');
    expect(pages[1].text).toContain('흐름 제어');
  });

  it('PDF가 아닌 데이터는 PdfReadError', async () => {
    await expect(
      readPdfPages(new TextEncoder().encode('hello')),
    ).rejects.toBeInstanceOf(PdfReadError);
  });
});
