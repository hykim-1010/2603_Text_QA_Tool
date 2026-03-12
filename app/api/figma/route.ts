import { NextRequest, NextResponse } from "next/server";

const FIGMA_FILE_URL_REGEX =
  /(?:figma\.com)\/(?:file|design)\/([a-zA-Z0-9]+)/i;
const FIGMA_NODE_ID_REGEX = /[?&]node-id=([\d\-]+)/i;

function parseFigmaUrl(url: string): { fileKey: string; nodeId: string | null } | null {
  const trimmed = url.trim();
  const fileMatch = trimmed.match(FIGMA_FILE_URL_REGEX);
  if (!fileMatch) return null;

  const fileKey = fileMatch[1];
  const nodeMatch = trimmed.match(FIGMA_NODE_ID_REGEX);
  const nodeId = nodeMatch
    ? nodeMatch[1].replace(/-/g, ":")
    : null;

  return { fileKey, nodeId };
}

type FigmaNode = {
  id?: string;
  type?: string;
  characters?: string;
  visible?: boolean;
  children?: FigmaNode[];
};

function collectTextNodes(node: FigmaNode, out: string[], ancestorVisible = true): void {
  if (!node || typeof node !== "object") return;

  const nodeVisible = node.visible !== false;
  const nowVisible = ancestorVisible && nodeVisible;

  if (node.type === "TEXT" && typeof node.characters === "string" && nowVisible) {
    const text = node.characters.trim();
    if (text) out.push(text);
  }

  const children = node.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      collectTextNodes(child, out, nowVisible);
    }
  }
}

function findNodeById(node: FigmaNode, id: string): FigmaNode | null {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;

  const children = node.children;
  if (!Array.isArray(children)) return null;

  for (const child of children) {
    const found = findNodeById(child, id);
    if (found) return found;
  }
  return null;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const url = typeof body?.url === "string" ? body.url : "";

    if (!url) {
      return NextResponse.json(
        { error: "Figma URL을 입력해 주세요." },
        { status: 400 }
      );
    }

    const parsed = parseFigmaUrl(url);
    if (!parsed) {
      return NextResponse.json(
        { error: "올바른 Figma 파일 URL 형식이 아닙니다. (예: https://www.figma.com/file/... 또는 https://www.figma.com/design/...)" },
        { status: 400 }
      );
    }

    const token = process.env.FIGMA_ACCESS_TOKEN;
    if (!token) {
      return NextResponse.json(
        { error: "Figma API 토큰이 설정되지 않았습니다. (.env.local에 FIGMA_ACCESS_TOKEN을 설정해 주세요.)" },
        { status: 500 }
      );
    }

    const { fileKey, nodeId } = parsed;
    const apiUrl = `https://api.figma.com/v1/files/${encodeURIComponent(fileKey)}`;
    const res = await fetch(apiUrl, {
      headers: {
        "X-Figma-Token": token,
      },
    });

    if (!res.ok) {
      const errText = await res.text();
      if (res.status === 403) {
        return NextResponse.json(
          { error: "Figma 파일에 접근할 수 없습니다. 토큰 권한 또는 파일 공유를 확인해 주세요." },
          { status: 403 }
        );
      }
      if (res.status === 404) {
        return NextResponse.json(
          { error: "Figma 파일을 찾을 수 없습니다. URL과 파일 키를 확인해 주세요." },
          { status: 404 }
        );
      }
      return NextResponse.json(
        { error: `Figma API 오류 (${res.status}): ${errText.slice(0, 200)}` },
        { status: res.status >= 500 ? 502 : 400 }
      );
    }

    const data = (await res.json()) as { document?: FigmaNode };
    const document = data?.document;
    if (!document) {
      return NextResponse.json(
        { error: "Figma 응답에 document가 없습니다." },
        { status: 502 }
      );
    }

    let root: FigmaNode = document;
    if (nodeId) {
      const found = findNodeById(document, nodeId);
      if (!found) {
        return NextResponse.json(
          { error: "지정한 node-id에 해당하는 노드를 찾을 수 없습니다." },
          { status: 404 }
        );
      }
      root = found;
    }

    const texts: string[] = [];
    collectTextNodes(root, texts);

    return NextResponse.json({ texts });
  } catch (e) {
    const message = e instanceof Error ? e.message : "알 수 없는 오류";
    return NextResponse.json(
      { error: `텍스트 추출 실패: ${message}` },
      { status: 500 }
    );
  }
}
