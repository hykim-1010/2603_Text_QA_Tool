import stringSimilarity from "string-similarity";

const SIMILARITY_NEEDS_EDIT = 0.8;

/**
 * 1:1 짝 찾기용 전처리 (유사도 계산용)
 * - 대소문자 소문자 통일, 줄바꿈·다중 공백을 단일 공백으로 압축
 */
function normalizeForPairing(s: string): string {
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * 통과(Pass) 여부 검사용 — Figma 원본만 정제
 * 줄바꿈과 그 주변 공백을 묶어서 딱 1개의 띄어쓰기로 치환.
 * (예: "뉴케어 \n 캔서플랜" → "뉴케어 캔서플랜")
 */
function normalizeFigmaForPass(s: string): string {
  return s.replace(/\s*[\n\r]+\s*/g, " ");
}

export type PairStatus = "pass" | "needs_edit" | "web_only" | "figma_only";

export interface ComparePair {
  figmaText: string | null;
  webText: string | null;
  status: PairStatus;
  similarity?: number;
}

/**
 * Figma 텍스트 배열과 Web 텍스트 배열을 1:1 매칭하고,
 * 통과 / 수정 필요 / 확인 필요(웹만) / 누락(피그마만) 상태로 분류한다.
 *
 * - 짝 찾기: normalizeForPairing으로 유사도 계산, 80% 이상이면 같은 짝.
 * - 상태: Figma는 normalizeFigmaForPass로 정제 후 Web 원문과 정확 일치(===)면 통과. Web 다중 공백/오타는 수정 필요.
 */
export function buildComparePairs(figmaTexts: string[], webTexts: string[]): ComparePair[] {
  const figmaForPairing = figmaTexts.map((t) => normalizeForPairing(t));
  const webForPairing = webTexts.map((t) => normalizeForPairing(t));

  const pairs: ComparePair[] = [];
  const figmaUsed = new Set<number>();
  const webUsed = new Set<number>();

  type Candidate = { figmaIdx: number; webIdx: number; similarity: number };
  const candidates: Candidate[] = [];

  for (let fi = 0; fi < figmaTexts.length; fi++) {
    if (!figmaForPairing[fi]) continue;
    let bestWebIdx = -1;
    let bestSim = -1;
    for (let wi = 0; wi < webTexts.length; wi++) {
      if (!webForPairing[wi]) continue;
      const sim = stringSimilarity.compareTwoStrings(figmaForPairing[fi], webForPairing[wi]);
      if (sim > bestSim) {
        bestSim = sim;
        bestWebIdx = wi;
      }
    }
    if (bestWebIdx >= 0) {
      candidates.push({ figmaIdx: fi, webIdx: bestWebIdx, similarity: bestSim });
    }
  }

  candidates.sort((a, b) => b.similarity - a.similarity);

  for (const c of candidates) {
    if (figmaUsed.has(c.figmaIdx) || webUsed.has(c.webIdx)) continue;
    if (c.similarity < SIMILARITY_NEEDS_EDIT) continue;
    figmaUsed.add(c.figmaIdx);
    webUsed.add(c.webIdx);
    const figmaOriginal = figmaTexts[c.figmaIdx];
    const webOriginal = webTexts[c.webIdx];
    const figmaForPass = normalizeFigmaForPass(figmaOriginal);
    const pass = figmaForPass === webOriginal;
    const status: PairStatus = pass ? "pass" : "needs_edit";
    pairs.push({
      figmaText: figmaOriginal,
      webText: webOriginal,
      status,
      similarity: c.similarity,
    });
  }

  for (let fi = 0; fi < figmaTexts.length; fi++) {
    if (figmaUsed.has(fi) || !figmaForPairing[fi]) continue;
    pairs.push({
      figmaText: figmaTexts[fi],
      webText: null,
      status: "figma_only",
    });
  }

  for (let wi = 0; wi < webTexts.length; wi++) {
    if (webUsed.has(wi) || !webForPairing[wi]) continue;
    pairs.push({
      figmaText: null,
      webText: webTexts[wi],
      status: "web_only",
    });
  }

  return pairs;
}
