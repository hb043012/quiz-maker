export interface PageText {
  pageNumber: number;
  text: string;
  /** 글자 대신 그림으로 된 페이지를 렌더링한 PNG (예: 기출문제 캡처 슬라이드) */
  image?: Uint8Array;
}

export interface PageChunk {
  pages: PageText[];
  /** AI에 보낼 본문. 각 페이지 앞에 [p.N] 표시를 붙여 출처 페이지를 알 수 있게 한다. */
  content: string;
  /** 본문과 함께 이미지로 보낼 페이지들 */
  images: { pageNumber: number; png: Uint8Array }[];
}

/** 이미지 한 장을 글자 수로 환산한 무게. 이미지가 많은 묶음이 너무 커지지 않게 한다. */
export const IMAGE_WEIGHT = 3_000;
export const MAX_IMAGES_PER_CHUNK = 4;

/**
 * 긴 강의자료를 한 번에 AI에 보내면 비용이 크고 응답 품질도 떨어지므로,
 * 연속된 페이지를 maxChars 이하 묶음으로 나눈다.
 * - 글자도 그림도 없는 페이지는 건너뛴다.
 * - 한 페이지가 maxChars보다 길면 그 페이지만 잘라서 한 묶음으로 만든다.
 * - 그림 페이지는 IMAGE_WEIGHT만큼 차지하고, 한 묶음에 최대 MAX_IMAGES_PER_CHUNK장까지 넣는다.
 */
export function chunkPages(pages: PageText[], maxChars = 12_000): PageChunk[] {
  const chunks: PageChunk[] = [];
  let current: PageText[] = [];
  let currentWeight = 0;
  let currentImages = 0;

  const flush = () => {
    if (current.length === 0) return;
    chunks.push({
      pages: current,
      content: current
        .map((p) => {
          const label = p.image
            ? `[p.${p.pageNumber}] (그림 페이지: 함께 보낸 이미지에 내용이 있음)`
            : `[p.${p.pageNumber}]`;
          return p.text ? `${label}\n${p.text}` : label;
        })
        .join('\n\n'),
      images: current
        .filter((p) => p.image)
        .map((p) => ({ pageNumber: p.pageNumber, png: p.image! })),
    });
    current = [];
    currentWeight = 0;
    currentImages = 0;
  };

  for (const page of pages) {
    const text = page.text.trim();
    if (text.length === 0 && !page.image) continue;

    const clipped = text.length > maxChars ? text.slice(0, maxChars) : text;
    const weight = clipped.length + (page.image ? IMAGE_WEIGHT : 0);
    const tooManyImages = page.image && currentImages >= MAX_IMAGES_PER_CHUNK;
    if (currentWeight + weight > maxChars || tooManyImages) flush();

    current.push({
      pageNumber: page.pageNumber,
      text: clipped,
      image: page.image,
    });
    currentWeight += weight;
    if (page.image) currentImages += 1;
  }
  flush();

  return chunks;
}
