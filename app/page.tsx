"use client";

import { useMemo, useState } from "react";
import { diffWordsWithSpace } from "diff";
import * as XLSX from "xlsx";
import { buildComparePairs, type ComparePair, type PairStatus } from "@/lib/smartMatch";

type ResultTabId = "compare" | "figma" | "web";

type PanelState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; texts: string[] }
  | { status: "error"; message: string };

const STATUS_LABEL: Record<PairStatus, string> = {
  pass: "통과",
  needs_edit: "수정 필요",
  web_only: "확인 필요",
  figma_only: "누락",
};

const STATUS_BADGE_CLASS: Record<PairStatus, string> = {
  pass: "bg-slate-200 text-slate-700",
  needs_edit: "bg-amber-200 text-amber-800",
  web_only: "bg-emerald-200 text-emerald-800",
  figma_only: "bg-red-200 text-red-800",
};

const STATUS_CARD_BG: Record<PairStatus, string> = {
  pass: "bg-slate-50/80 border-slate-200",
  needs_edit: "bg-amber-50/80 border-amber-200",
  web_only: "bg-emerald-50/80 border-emerald-200",
  figma_only: "bg-red-50/80 border-red-200",
};

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  function copy() {
    if (!text) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }
  return (
    <button
      type="button"
      onClick={copy}
      title={label}
      className="shrink-0 rounded p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600 transition"
      aria-label={label}
    >
      {copied ? (
        <span className="text-xs text-green-600">복사됨</span>
      ) : (
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h2m0 0h2a2 2 0 012 2v2m0 0h-2m2 0v-2m0 0V6" />
        </svg>
      )}
    </button>
  );
}

function TextCell({ text, placeholder, copyLabel }: { text: string | null; placeholder: string; copyLabel: string }) {
  const value = text ?? "";
  return (
    <div className="flex min-w-0 flex-1 items-start gap-2 rounded-lg border border-slate-200 bg-white p-3">
      <p className="min-h-[2rem] flex-1 text-sm text-slate-800 break-words whitespace-pre-wrap">
        {value || placeholder}
      </p>
      {value ? <CopyButton text={value} label={copyLabel} /> : null}
    </div>
  );
}

function DiffHighlightCell({
  text,
  diffParts,
  mode,
  placeholder,
  copyLabel,
}: {
  text: string | null;
  diffParts: { value: string; added?: boolean; removed?: boolean }[];
  mode: "figma" | "web";
  placeholder: string;
  copyLabel: string;
}) {
  const value = text ?? "";
  const isSpaceOnly = (v: string) => /^\s+$/.test(v);
  return (
    <div className="flex min-w-0 flex-1 items-start gap-2 rounded-lg border border-slate-200 bg-white p-3">
      <p className="min-h-[2rem] flex-1 text-sm text-slate-800 break-words font-mono whitespace-pre-wrap">
        {diffParts.length > 0
          ? diffParts.map((part, i) => {
              if (mode === "figma" && part.removed) {
                const spaceHighlight = isSpaceOnly(part.value) ? "bg-red-300 text-red-900" : "bg-red-100 text-red-700";
                return (
                  <span key={i} className={`rounded px-0.5 ${spaceHighlight}`}>
                    {part.value}
                  </span>
                );
              }
              if (mode === "web" && part.added) {
                const spaceHighlight = isSpaceOnly(part.value) ? "bg-emerald-300 text-emerald-900" : "bg-emerald-100 text-emerald-700 font-medium";
                return (
                  <span key={i} className={`rounded px-0.5 ${spaceHighlight}`}>
                    {part.value}
                  </span>
                );
              }
              if (!part.added && !part.removed) {
                return <span key={i}>{part.value}</span>;
              }
              return null;
            })
          : value || placeholder}
      </p>
      {value ? <CopyButton text={value} label={copyLabel} /> : null}
    </div>
  );
}

export default function Home() {
  const [figmaUrl, setFigmaUrl] = useState("");
  const [webUrl, setWebUrl] = useState("");
  const [figmaState, setFigmaState] = useState<PanelState>({ status: "idle" });
  const [webState, setWebState] = useState<PanelState>({ status: "idle" });
  const [hidePassed, setHidePassed] = useState(false);
  const [activeTab, setActiveTab] = useState<ResultTabId>("compare");
  const [excelOptions, setExcelOptions] = useState({ compare: true, figma: true, web: true });
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  async function handleCompare() {
    const hasFigma = figmaUrl.trim().length > 0;
    const hasWeb = webUrl.trim().length > 0;

    if (!hasFigma && !hasWeb) {
      setFigmaState({
        status: "error",
        message: "Figma URL 또는 웹페이지 URL 중 하나 이상을 입력해 주세요.",
      });
      setWebState({ status: "idle" });
      return;
    }

    if (hasFigma) setFigmaState({ status: "loading" });
    if (hasWeb) setWebState({ status: "loading" });
    if (!hasFigma) setFigmaState({ status: "idle" });
    if (!hasWeb) setWebState({ status: "idle" });

    const figmaPromise = hasFigma
      ? fetch("/api/figma", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: figmaUrl.trim() }),
        }).then(async (res) => {
          const data = await res.json();
          if (!res.ok) {
            setFigmaState({
              status: "error",
              message: data?.error ?? `요청 실패 (${res.status})`,
            });
            return;
          }
          setFigmaState({
            status: "success",
            texts: Array.isArray(data?.texts) ? data.texts : [],
          });
        })
      : Promise.resolve();

    const webPromise = hasWeb
      ? fetch("/api/web", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: webUrl.trim() }),
        }).then(async (res) => {
          const data = await res.json();
          if (!res.ok) {
            setWebState({
              status: "error",
              message: data?.error ?? `요청 실패 (${res.status})`,
            });
            return;
          }
          setWebState({
            status: "success",
            texts: Array.isArray(data?.texts) ? data.texts : [],
          });
        })
      : Promise.resolve();

    try {
      await Promise.all([figmaPromise, webPromise]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "네트워크 오류가 발생했습니다.";
      if (hasFigma) setFigmaState({ status: "error", message: msg });
      if (hasWeb) setWebState({ status: "error", message: msg });
    }
  }

  const isLoading = figmaState.status === "loading" || webState.status === "loading";

  const pairs = useMemo((): ComparePair[] => {
    if (figmaState.status !== "success" || webState.status !== "success") return [];
    return buildComparePairs(figmaState.texts, webState.texts);
  }, [figmaState, webState]);

  const visiblePairs = useMemo(() => {
    if (!hidePassed) return pairs;
    return pairs.filter((p) => p.status !== "pass");
  }, [pairs, hidePassed]);

  const hasAnyExcelOption = excelOptions.compare || excelOptions.figma || excelOptions.web;
  function handleExcelDownload() {
    if (!hasAnyExcelOption) {
      setToastMessage("다운로드할 항목을 선택해주세요");
      setTimeout(() => setToastMessage(null), 3000);
      return;
    }
    const wb = XLSX.utils.book_new();
    if (excelOptions.compare && pairs.length > 0) {
      const rows: (string | number)[][] = [
        ["상태", "Figma 텍스트", "Web 텍스트", "유사도(%)"],
        ...pairs.map((p) => [
          STATUS_LABEL[p.status],
          p.figmaText ?? "",
          p.webText ?? "",
          p.similarity != null ? Math.round(p.similarity * 100) : "",
        ]),
      ];
      const ws = XLSX.utils.aoa_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, "비교 결과");
    }
    if (excelOptions.figma && figmaState.status === "success" && figmaState.texts.length > 0) {
      const rows: (string | number)[][] = [["번호", "텍스트"], ...figmaState.texts.map((t, i) => [i + 1, t])];
      const ws = XLSX.utils.aoa_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, "Figma 텍스트");
    }
    if (excelOptions.web && webState.status === "success" && webState.texts.length > 0) {
      const rows: (string | number)[][] = [["번호", "텍스트"], ...webState.texts.map((t, i) => [i + 1, t])];
      const ws = XLSX.utils.aoa_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, "Web 텍스트");
    }
    if (wb.SheetNames.length === 0) {
      setToastMessage("선택한 항목에 내보낼 데이터가 없습니다.");
      setTimeout(() => setToastMessage(null), 3000);
      return;
    }
    XLSX.writeFile(wb, "text-qa-result.xlsx");
  }

  const showResults = figmaState.status === "success" && webState.status === "success";
  const hasError = figmaState.status === "error" || webState.status === "error";

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <header className="shrink-0 border-b border-slate-200 bg-white px-6 py-5 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
          Text QA Sync
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Figma 디자인과 퍼블리싱된 웹페이지의 텍스트를 한눈에 비교·검수하세요.
        </p>
      </header>

      <section className="shrink-0 border-b border-slate-200 bg-white px-6 py-6">
        <div className="mx-auto max-w-4xl">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="figma-url" className="mb-1.5 block text-sm font-medium text-slate-700">
                Figma 파일 URL
              </label>
              <input
                id="figma-url"
                type="url"
                placeholder="https://www.figma.com/file/..."
                value={figmaUrl}
                onChange={(e) => setFigmaUrl(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label htmlFor="web-url" className="mb-1.5 block text-sm font-medium text-slate-700">
                검수할 웹페이지 URL
              </label>
              <input
                id="web-url"
                type="url"
                placeholder="https://example.com/..."
                value={webUrl}
                onChange={(e) => setWebUrl(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={handleCompare}
              disabled={isLoading}
              className="rounded-lg bg-indigo-600 px-8 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:pointer-events-none disabled:opacity-60"
            >
              텍스트 비교하기
            </button>
          </div>
        </div>
      </section>

      {hasError && (
        <section className="shrink-0 border-b border-red-200 bg-red-50 px-6 py-3">
          <p className="text-sm text-red-700">
            {figmaState.status === "error" && figmaState.message}
            {figmaState.status === "error" && webState.status === "error" && " / "}
            {webState.status === "error" && webState.message}
          </p>
        </section>
      )}

      {isLoading && (
        <section className="flex flex-1 flex-col items-center justify-center gap-3 py-16">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" aria-hidden />
          <p className="text-sm text-slate-600">텍스트를 추출하고 비교하는 중...</p>
        </section>
      )}

      {showResults && !isLoading && (
        <section className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-1">
              {(["compare", "figma", "web"] as const).map((tabId) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setActiveTab(tabId)}
                  className={`rounded-t-lg px-4 py-2.5 text-sm font-medium transition ${
                    activeTab === tabId
                      ? "bg-slate-100 text-slate-900 border-b-2 border-indigo-500 -mb-[1px]"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-800"
                  }`}
                >
                  {tabId === "compare" ? "비교 결과" : tabId === "figma" ? "Figma 텍스트" : "Web 텍스트"}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-slate-400 text-sm mr-1">엑셀에 포함:</span>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={excelOptions.compare}
                  onChange={(e) => setExcelOptions((o) => ({ ...o, compare: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                비교 결과
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={excelOptions.figma}
                  onChange={(e) => setExcelOptions((o) => ({ ...o, figma: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Figma 텍스트
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={excelOptions.web}
                  onChange={(e) => setExcelOptions((o) => ({ ...o, web: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Web 텍스트
              </label>
              <button
                type="button"
                onClick={handleExcelDownload}
                disabled={!hasAnyExcelOption}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
              >
                엑셀 다운로드
              </button>
            </div>
          </div>
          {toastMessage && (
            <div className="shrink-0 bg-amber-100 text-amber-800 text-sm px-4 py-2 text-center" role="alert">
              {toastMessage}
            </div>
          )}
          <div className="flex-1 min-h-0 overflow-y-auto p-4">
            {activeTab === "compare" && (
              <>
                <div className="mb-4 flex flex-wrap items-center gap-4">
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={hidePassed}
                      onChange={(e) => setHidePassed(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    통과 항목 숨기기
                  </label>
                  <span className="text-sm text-slate-500">
                    총 {pairs.length}건 (통과 {pairs.filter((p) => p.status === "pass").length}, 수정 필요 {pairs.filter((p) => p.status === "needs_edit").length}, 확인 필요 {pairs.filter((p) => p.status === "web_only").length}, 누락 {pairs.filter((p) => p.status === "figma_only").length})
                  </span>
                </div>
                {visiblePairs.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/50 py-12 text-center text-slate-500 text-sm">
                    {hidePassed ? "숨겨진 통과 항목만 있습니다. 필터를 해제하면 모두 볼 수 있습니다." : "비교할 추출 결과가 없습니다."}
                  </div>
                ) : (
                  <ul className="mx-auto max-w-5xl space-y-4">
                    {visiblePairs.map((pair, i) => {
                      const showDiff =
                        (pair.status === "pass" || pair.status === "needs_edit") &&
                        pair.figmaText != null &&
                        pair.webText != null;
                      const diffParts = showDiff ? diffWordsWithSpace(pair.figmaText!, pair.webText!) : [];
                      return (
                        <li
                          key={i}
                          className={`rounded-xl border p-4 ${STATUS_CARD_BG[pair.status]}`}
                        >
                          <div className="mb-3 flex flex-wrap items-center gap-2">
                            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE_CLASS[pair.status]}`}>
                              {STATUS_LABEL[pair.status]}
                            </span>
                            {pair.similarity != null && (
                              <span className="text-xs text-slate-500">
                                유사도 {(pair.similarity * 100).toFixed(0)}%
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <p className="mb-1 text-xs font-medium text-slate-500">Figma</p>
                              {showDiff ? (
                                <DiffHighlightCell
                                  text={pair.figmaText}
                                  diffParts={diffParts}
                                  mode="figma"
                                  placeholder="(없음)"
                                  copyLabel="Figma 텍스트 복사"
                                />
                              ) : (
                                <TextCell text={pair.figmaText} placeholder="(없음)" copyLabel="Figma 텍스트 복사" />
                              )}
                            </div>
                            <div>
                              <p className="mb-1 text-xs font-medium text-slate-500">Web</p>
                              {showDiff ? (
                                <DiffHighlightCell
                                  text={pair.webText}
                                  diffParts={diffParts}
                                  mode="web"
                                  placeholder="(없음)"
                                  copyLabel="웹 텍스트 복사"
                                />
                              ) : (
                                <TextCell text={pair.webText} placeholder="(없음)" copyLabel="웹 텍스트 복사" />
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
            {activeTab === "figma" && figmaState.status === "success" && (
              <div className="mx-auto max-w-3xl">
                <p className="mb-4 rounded-lg bg-indigo-50 px-4 py-3 text-sm font-semibold text-indigo-800">
                  총 {figmaState.texts.length}개의 텍스트가 추출되었습니다
                </p>
                <ul className="space-y-2">
                  {figmaState.texts.map((text, i) => (
                    <li key={i} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-3">
                      <span className="shrink-0 text-xs font-medium text-slate-400 w-8">{i + 1}</span>
                      <p className="min-h-[2rem] flex-1 text-sm text-slate-800 break-words whitespace-pre-wrap">{text || "(빈 문자열)"}</p>
                      <CopyButton text={text} label="Figma 텍스트 복사" />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {activeTab === "web" && webState.status === "success" && (
              <div className="mx-auto max-w-3xl">
                <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
                  총 {webState.texts.length}개의 텍스트가 추출되었습니다
                </p>
                <ul className="space-y-2">
                  {webState.texts.map((text, i) => (
                    <li key={i} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-3">
                      <span className="shrink-0 text-xs font-medium text-slate-400 w-8">{i + 1}</span>
                      <p className="min-h-[2rem] flex-1 text-sm text-slate-800 break-words whitespace-pre-wrap">{text || "(빈 문자열)"}</p>
                      <CopyButton text={text} label="웹 텍스트 복사" />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}

      {!showResults && !isLoading && !hasError && (
        <section className="flex flex-1 items-center justify-center py-16">
          <p className="text-sm text-slate-400">
            Figma URL과 웹 URL을 입력한 뒤 &quot;텍스트 비교하기&quot;를 누르세요.
          </p>
        </section>
      )}
    </div>
  );
}
