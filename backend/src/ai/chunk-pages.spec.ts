import { chunkPages } from './chunk-pages.js';

describe('chunkPages', () => {
  it('빈 페이지는 건너뛰고, 각 페이지 앞에 [p.N] 표시를 붙인다', () => {
    const chunks = chunkPages([
      { pageNumber: 1, text: 'TCP 개요' },
      { pageNumber: 2, text: '   ' },
      { pageNumber: 3, text: '흐름 제어' },
    ]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].pages.map((p) => p.pageNumber)).toEqual([1, 3]);
    expect(chunks[0].content).toBe('[p.1]\nTCP 개요\n\n[p.3]\n흐름 제어');
  });

  it('글자 수 제한을 넘으면 다음 묶음으로 나눈다', () => {
    const page = (n: number) => ({ pageNumber: n, text: 'a'.repeat(40) });
    const chunks = chunkPages([page(1), page(2), page(3)], 100);
    expect(chunks.map((c) => c.pages.map((p) => p.pageNumber))).toEqual([
      [1, 2],
      [3],
    ]);
  });

  it('한 페이지가 제한보다 길면 잘라서 단독 묶음으로 만든다', () => {
    const chunks = chunkPages([{ pageNumber: 1, text: 'b'.repeat(250) }], 100);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].pages[0].text).toHaveLength(100);
  });

  it('글자가 하나도 없으면 빈 배열', () => {
    expect(chunkPages([{ pageNumber: 1, text: '' }])).toEqual([]);
  });
});
