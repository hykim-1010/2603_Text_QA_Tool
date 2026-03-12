import { NextRequest, NextResponse } from "next/server";
import * as cheerio from "cheerio";

const HIDDEN_SELECTOR =
  "script, style, noscript, iframe, object, embed, svg, template, [hidden]";

const EXCLUDE_FROM_CRAWL =
  "header, footer, nav, aside, " +
  "[role='banner'], [role='contentinfo'], [role='navigation'], " +
  ".header, .footer, #header, #footer, " +
  ".nav, .navbar, .navigation, .gnb, .lnb";

const VISUALLY_HIDDEN_SELECTOR =
  "[aria-hidden='true'], " +
  ".blind, .sr-only, .screen-reader-only, .visually-hidden, .visuallyhidden, " +
  ".a11y-hidden, .accessibility-hidden, .skip, .offscreen, .off-screen";

const BLOCK_LEAF_TAGS = new Set([
  "p", "li", "h1", "h2", "h3", "h4", "h5", "h6",
  "blockquote", "figcaption", "td", "th",
]);
const BLOCK_CONTAINER_TAGS = new Set([
  "div", "section", "article", "main", "aside", "ul", "ol", "table", "thead", "tbody", "tr",
]);

function normalizeChunk(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

type CheerioNode = { name?: string };

function getBlockText($: cheerio.CheerioAPI, el: CheerioNode): string {
  return normalizeChunk($(el as never).text());
}

function hasBlockChild($: cheerio.CheerioAPI, el: CheerioNode): boolean {
  const blockTags = new Set([...BLOCK_LEAF_TAGS, ...BLOCK_CONTAINER_TAGS]);
  let found = false;
  $(el as never).children().each((_, child) => {
    const name = (child as CheerioNode).name;
    if (name && blockTags.has(name)) found = true;
  });
  return found;
}

function collectChunks($: cheerio.CheerioAPI, node: CheerioNode, out: string[]): void {
  const tag = node.name;
  if (!tag) return;

  if (BLOCK_LEAF_TAGS.has(tag)) {
    const text = getBlockText($, node);
    if (text) out.push(text);
    return;
  }

  if (BLOCK_CONTAINER_TAGS.has(tag)) {
    if (hasBlockChild($, node)) {
      $(node as never).children().each((_, child) => collectChunks($, child as CheerioNode, out));
    } else {
      const $el = $(node as never);
      const $links = $el.find("a");
      if ($links.length > 0) {
        const $rest = $el.clone();
        $rest.find("a").remove();
        const restText = normalizeChunk($rest.text());
        if (restText) out.push(restText);
        $links.each((_, a) => {
          const t = getBlockText($, a as CheerioNode);
          if (t) out.push(t);
        });
      } else {
        const text = getBlockText($, node);
        if (text) out.push(text);
      }
    }
    return;
  }

  if (tag === "a") {
    const text = getBlockText($, node);
    if (text) out.push(text);
    return;
  }

  const $el = $(node as never);
  const hasElementChild = $el.children().length > 0;
  if (hasElementChild) {
    $el.children().each((_, child) => collectChunks($, child as CheerioNode, out));
  } else {
    const text = getBlockText($, node);
    if (text) out.push(text);
  }
}

function isValidHttpUrl(str: string): boolean {
  try {
    const u = new URL(str.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const url = typeof body?.url === "string" ? body.url : "";

    if (!url || !url.trim()) {
      return NextResponse.json(
        { error: "웹페이지 URL을 입력해 주세요." },
        { status: 400 }
      );
    }

    if (!isValidHttpUrl(url)) {
      return NextResponse.json(
        { error: "올바른 URL 형식이 아닙니다. (http:// 또는 https:// 로 시작해야 합니다.)" },
        { status: 400 }
      );
    }

    const res = await fetch(url.trim(), {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; TextQASync/1.0; +https://github.com/text-qa-sync)",
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      if (res.status === 404) {
        return NextResponse.json(
          { error: "페이지를 찾을 수 없습니다. (404)" },
          { status: 404 }
        );
      }
      if (res.status >= 500) {
        return NextResponse.json(
          { error: `서버 오류 (${res.status}). 잠시 후 다시 시도해 주세요.` },
          { status: 502 }
        );
      }
      return NextResponse.json(
        { error: `요청 실패 (${res.status})` },
        { status: 400 }
      );
    }

    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("text/html")) {
      return NextResponse.json(
        { error: "HTML 페이지가 아닙니다. 웹페이지 URL을 입력해 주세요." },
        { status: 400 }
      );
    }

    const html = await res.text();
    const $ = cheerio.load(html);

    const $body = $("body");
    if (!$body.length) {
      return NextResponse.json(
        { error: "HTML에 body 태그가 없습니다." },
        { status: 422 }
      );
    }

    $body.find(HIDDEN_SELECTOR).remove();
    $body.find(EXCLUDE_FROM_CRAWL).remove();
    $body.find(VISUALLY_HIDDEN_SELECTOR).remove();

    const chunks: string[] = [];
    const $main = $body.find("main");
    const $contentRoot = $main.length > 0 ? $main.first() : $body;
    $contentRoot.children().each((_, el) => {
      collectChunks($, el as CheerioNode, chunks);
    });

    const texts = chunks.filter(Boolean);

    return NextResponse.json({ texts });
  } catch (e) {
    if (e instanceof Error) {
      if (e.name === "AbortError" || e.message.includes("timeout")) {
        return NextResponse.json(
          { error: "요청 시간이 초과되었습니다. URL과 서버 상태를 확인해 주세요." },
          { status: 408 }
        );
      }
      if (e.message.includes("fetch") || e.message.includes("ECONNREFUSED") || e.message.includes("ENOTFOUND")) {
        return NextResponse.json(
          { error: "웹페이지에 연결할 수 없습니다. URL을 확인하거나, 해당 사이트가 접근을 차단했을 수 있습니다." },
          { status: 502 }
        );
      }
    }
    const message = e instanceof Error ? e.message : "알 수 없는 오류";
    return NextResponse.json(
      { error: `텍스트 추출 실패: ${message}` },
      { status: 500 }
    );
  }
}
