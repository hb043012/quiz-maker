export interface PageText {
  pageNumber: number;
  text: string;
}

export interface PageChunk {
  pages: PageText[];
  /** AI에 보낼 본문. 각 페이지 앞에 [p.N] 표시를 붙여 출처 페이지를 알 수 있게 한다. */
  content: string;
}

/**
 * 긴 강의자료를 한 번에 AI에 보내면 비용이 크고 응답 품질도 떨어지므로,
 * 연속된 페이지를 maxChars 이하 묶음으로 나눈다.
 * - 글자가 없는 페이지(그림만 있는 슬라이드 등)는 건너뛴다.
 * - 한 페이지가 maxChars보다 길면 그 페이지만 잘라서 한 묶음으로 만든다.
 */
export function chunkPages(pages: PageText[], maxChars = 12_000): PageChunk[] {
  const chunks: PageChunk[] = [];
  let current: PageText[] = [];
  let currentLength = 0;

  const flush = () => {
    if (current.length === 0) return;
    chunks.push({
      pages: current,
      content: current
        .map((p) => `[p.${p.pageNumber}]\n${p.text}`)
        .join('\n\n'),
    });
    current = [];
    currentLength = 0;
  };

  for (const page of pages) {
    const text = page.text.trim();
    if (text.length === 0) continue;

    const clipped = text.length > maxChars ? text.slice(0, maxChars) : text;
    if (currentLength + clipped.length > maxChars) flush();

    current.push({ pageNumber: page.pageNumber, text: clipped });
    currentLength += clipped.length;
  }
  flush();

  return chunks;
}
