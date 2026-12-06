import {
  chunkPages,
  IMAGE_WEIGHT,
  MAX_IMAGES_PER_CHUNK,
} from './chunk-pages.js';

const png = new Uint8Array([1, 2, 3]);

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
    expect(chunks[0].images).toEqual([]);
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

  it('글자가 없어도 그림 페이지는 포함하고, 이미지로 따로 넘긴다', () => {
    const chunks = chunkPages([
      { pageNumber: 1, text: '본문' },
      { pageNumber: 2, text: '기출문제', image: png },
      { pageNumber: 3, text: '', image: png },
    ]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].images.map((i) => i.pageNumber)).toEqual([2, 3]);
    expect(chunks[0].content).toContain('[p.2] (그림 페이지');
    expect(chunks[0].content).toContain('기출문제');
  });

  it('그림 페이지는 무게를 차지하고, 한 묶음에 넣을 수 있는 이미지 수가 정해져 있다', () => {
    const many = Array.from({ length: MAX_IMAGES_PER_CHUNK + 1 }, (_, i) => ({
      pageNumber: i + 1,
      text: '',
      image: png,
    }));
    const chunks = chunkPages(many, IMAGE_WEIGHT * 100);
    expect(chunks.map((c) => c.images.length)).toEqual([
      MAX_IMAGES_PER_CHUNK,
      1,
    ]);

    const heavy = chunkPages(
      [
        { pageNumber: 1, text: 'a'.repeat(50) },
        { pageNumber: 2, text: '', image: png },
      ],
      IMAGE_WEIGHT,
    );
    expect(heavy).toHaveLength(2);
  });
});
