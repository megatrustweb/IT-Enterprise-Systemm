"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Loader2,
  PhoneCall,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { dispositionLabel } from "@/lib/gateway-calls";

type Row = {
  started_at: string;
  src: string | null;
  dst: string | null;
  direction: "inbound" | "outbound";
  port: string | null;
  duration: number;
  billsec: number;
  disposition: string | null;
  device: string;
  extension: string | null;
  /** Every extension an inbound call was offered to, comma separated. */
  rang: string | null;
  /** True only when a PERSON answered. The device's own disposition says
   *  ANSWERED when the IVR picked up, so it cannot carry this. */
  answered: boolean | null;
};

/**
 * The extensions worth a one-click filter. 120 and 10001000 take almost all of
 * the answered inbound traffic between them, and looking at "just those two" is
 * the question that gets asked, so it is a button rather than something to type
 * twice.
 *
 * It is also where the page STARTS. Opening on all 792 rows meant the first
 * thing anyone did was click the same chip, and the rows from other extensions
 * on screen in the meantime read as if the filter had failed. The chip still
 * toggles off for the rare case where the whole line is the question.
 */
const QUICK_EXTENSIONS = ["120", "10001000"];

const PAGE = 200;

export default function GatewayCallLogPage() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [direction, setDirection] = useState("");
  const [result, setResult] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [extension, setExtension] = useState(QUICK_EXTENSIONS.join(","));
  const [exporting, setExporting] = useState(false);

  const query = useCallback(
    (limit: number, offset: number) => {
      const p = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      if (search.trim()) p.set("search", search.trim());
      if (direction) p.set("direction", direction);
      if (result) p.set("result", result);
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      if (extension) p.set("extension", extension);
      return "/api/calls/gateway?" + p.toString();
    },
    [search, direction, result, from, to, extension],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch(query(PAGE, page * PAGE), { cache: "no-store" });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || "failed");
      setRows(j.rows || []);
      setTotal(j.total || 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "load failed");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [query, page]);

  useEffect(() => {
    void load();
  }, [load]);

  // Any filter change restarts from the first page: staying on page 7 of a
  // result set that no longer has seven pages shows an empty table, which reads
  // as "the filter found nothing".
  useEffect(() => {
    setPage(0);
  }, [search, direction, result, from, to, extension]);

  const anyFilter = Boolean(search || direction || result || from || to || extension);

  function clearAll() {
    setSearch("");
    setDirection("");
    setResult("");
    setFrom("");
    setTo("");
    // Back to the two extensions, not to every row on the line. "Clear" here
    // means "undo what I searched for", and the page's answer has always been
    // those two; emptying this would quietly widen the list instead.
    setExtension(QUICK_EXTENSIONS.join(","));
  }

  /**
   * Export what the filters describe, not what is on screen. Someone who
   * filtered to a month and got 200 of its 900 rows would not notice the rest
   * was missing.
   */
  async function exportCsv() {
    setExporting(true);
    try {
      const r = await fetch(query(2000, 0), { cache: "no-store" });
      const j = await r.json();
      const all: Row[] = j.rows || [];
      const head = [
        t("التاريخ والوقت", "Date and time"),
        t("الرقم", "Number"),
        t("الاتجاه", "Direction"),
        t("الخط", "Line"),
        t("التحويلة", "Extension"),
        t("المدة (ث)", "Duration (s)"),
        t("مدة الكلام (ث)", "Talk time (s)"),
        t("النتيجة", "Result"),
      ];
      const body = all.map((x) => [
        localStamp(x.started_at, isAr),
        farEnd(x),
        x.direction === "inbound" ? t("وارد", "Inbound") : t("صادر", "Outbound"),
        x.port || "",
        // Who it belongs to, and — when nobody took it — who let it ring. The
        // export is what gets argued over in a meeting, so a missed call must
        // carry its name there too, not just on screen.
        x.extension || (x.rang ? x.rang + " " + t("لم يُرد", "no answer") : ""),
        String(x.duration),
        String(x.billsec),
        dispositionLabel(x.disposition, isAr),
      ]);
      const csv = [head, ...body]
        .map((line) => line.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(","))
        .join("\r\n");
      // The BOM is what makes Excel read the Arabic as Arabic instead of mojibake.
      const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "gateway-calls-" + new Date().toISOString().slice(0, 10) + ".csv";
      a.click();
      URL.revokeObjectURL(a.href);
    } finally {
      setExporting(false);
    }
  }

  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div className="mx-auto w-full max-w-7xl p-4 sm:p-6" dir={isAr ? "rtl" : "ltr"}>
      <header className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
          <PhoneCall className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-black text-slate-900">
            {t("سجل مكالمات الخطوط الأرضية", "Landline call log")}
          </h1>
          <p className="text-xs font-semibold text-slate-500">
            {t(
              "كل مكالمة صادرة وواردة على الجيتواى — مباشرة من الجهاز",
              "Every inbound and outbound call on the gateway, straight from the device",
            )}
          </p>
        </div>
        <button
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
        >
          <RefreshCw className={"h-3.5 w-3.5 " + (loading ? "animate-spin" : "")} />
          {t("تحديث", "Refresh")}
        </button>
        <button
          onClick={() => void exportCsv()}
          disabled={exporting || !total}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-40"
        >
          {exporting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          {t("تصدير Excel", "Export Excel")}
        </button>
      </header>

      <div className="mb-4 grid gap-2 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("ابحث برقم...", "Search by number...")}
            dir="ltr"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 ps-9 pe-3 text-sm font-semibold outline-none focus:border-violet-300"
          />
        </label>
        <select value={direction} onChange={(e) => setDirection(e.target.value)} className={selectCls}>
          <option value="">{t("كل الاتجاهات", "All directions")}</option>
          <option value="inbound">{t("وارد", "Inbound")}</option>
          <option value="outbound">{t("صادر", "Outbound")}</option>
        </select>
        <select value={result} onChange={(e) => setResult(e.target.value)} className={selectCls}>
          <option value="">{t("كل النتائج", "All results")}</option>
          <option value="ANSWERED">{t("تم الرد", "Answered")}</option>
          <option value="NO ANSWER">{t("لم يرد", "No answer")}</option>
          <option value="BUSY">{t("مشغول", "Busy")}</option>
        </select>
        <input
          value={extension}
          onChange={(e) => setExtension(e.target.value.replace(/[^\d,]/g, ""))}
          placeholder={t("تحويلة (أو أكتر بفاصلة)", "Extension (or several, comma separated)")}
          dir="ltr"
          className={selectCls}
        />
        <div className="flex gap-2">
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className={selectCls}
            title={t("من تاريخ", "From")}
          />
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={selectCls}
            title={t("إلى تاريخ", "To")}
          />
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500">
        <button
          onClick={() =>
            setExtension(
              extension === QUICK_EXTENSIONS.join(",") ? "" : QUICK_EXTENSIONS.join(","),
            )
          }
          className={
            "rounded-full px-2.5 py-1 text-[11px] font-bold transition " +
            (extension === QUICK_EXTENSIONS.join(",")
              ? "bg-violet-600 text-white"
              : "bg-violet-50 text-violet-700 hover:bg-violet-100")
          }
        >
          {t("120 و 10001000 فقط", "Only 120 and 10001000")}
        </button>
        <span>
          {t("الإجمالى:", "Total:")}{" "}
          <span className="text-slate-900">{total.toLocaleString()}</span>
        </span>
        {anyFilter && (
          <button
            onClick={clearAll}
            className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-200"
          >
            <X className="h-3 w-3" />
            {t("مسح الفلاتر", "Clear filters")}
          </button>
        )}
      </div>

      {error && (
        <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">{error}</p>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-slate-50 text-[11px] font-black uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2.5 text-start">{t("التاريخ والوقت", "Date and time")}</th>
              <th className="px-3 py-2.5 text-start">{t("الرقم", "Number")}</th>
              <th className="px-3 py-2.5 text-start">{t("الاتجاه", "Direction")}</th>
              <th className="px-3 py-2.5 text-start">{t("الخط", "Line")}</th>
              <th className="px-3 py-2.5 text-start">{t("التحويلة", "Extension")}</th>
              <th className="px-3 py-2.5 text-start">{t("المدة", "Duration")}</th>
              <th className="px-3 py-2.5 text-start">{t("النتيجة", "Result")}</th>
            </tr>
          </thead>
          <tbody>
            {loading && !rows.length ? (
              <tr>
                <td colSpan={7} className="px-3 py-10 text-center text-slate-400">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                </td>
              </tr>
            ) : !rows.length ? (
              <tr>
                <td colSpan={7} className="px-3 py-10 text-center text-sm font-semibold text-slate-400">
                  {anyFilter
                    ? t("لا توجد مكالمات بهذه الفلاتر", "No calls match these filters")
                    : t("لا توجد مكالمات بعد", "No calls yet")}
                </td>
              </tr>
            ) : (
              rows.map((x, i) => (
                <tr key={x.started_at + "-" + i} className="border-t border-slate-100 hover:bg-slate-50">
                  <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-slate-600">
                    {localStamp(x.started_at, isAr)}
                  </td>
                  <td className="px-3 py-2.5 font-mono font-bold text-slate-900" dir="ltr">
                    {farEnd(x) || "—"}
                  </td>
                  <td className="px-3 py-2.5">
                    {x.direction === "inbound" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                        <ArrowDownLeft className="h-3 w-3" />
                        {t("وارد", "Inbound")}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700">
                        <ArrowUpRight className="h-3 w-3" />
                        {t("صادر", "Outbound")}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-slate-500">{x.port || "—"}</td>
                  <td className="px-3 py-2.5">
                    {x.extension ? (
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                        {x.extension}
                      </span>
                    ) : x.rang ? (
                      // It rang these people and none of them picked up. Shown
                      // in amber rather than left blank: an empty cell reads as
                      // "we don't know", and this is the opposite — we know
                      // exactly who let it ring.
                      <span
                        className="rounded-md bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-700"
                        title={t("رنّ ولم يُرد", "Rang, not answered")}
                      >
                        {x.rang}
                        <span className="ms-1 font-sans">{t("لم يُرد", "no answer")}</span>
                      </span>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-slate-600">
                    {humanDuration(x.billsec || x.duration, isAr)}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={
                        "rounded-full px-2 py-0.5 text-[11px] font-bold " +
                        (x.disposition === "ANSWERED"
                          ? "bg-emerald-50 text-emerald-700"
                          : x.disposition === "BUSY"
                            ? "bg-amber-50 text-amber-700"
                            : "bg-slate-100 text-slate-600")
                      }
                    >
                      {dispositionLabel(x.disposition, isAr)}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="mt-3 flex items-center justify-center gap-2 text-xs font-bold">
          <button
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-600 disabled:opacity-30"
          >
            {t("السابق", "Previous")}
          </button>
          <span className="text-slate-500">
            {page + 1} / {pages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(pages - 1, p + 1))}
            disabled={page >= pages - 1}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-600 disabled:opacity-30"
          >
            {t("التالى", "Next")}
          </button>
        </div>
      )}
    </div>
  );
}

const selectCls =
  "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700 outline-none focus:border-violet-300";

/** The other party's number: the far end, whichever side of the call it sat on. */
function farEnd(x: Row): string {
  return (x.direction === "inbound" ? x.src : x.dst) || "";
}

function localStamp(iso: string, isAr: boolean): string {
  try {
    return new Date(iso).toLocaleString(isAr ? "ar-EG" : "en-GB", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

function humanDuration(seconds: number, isAr: boolean): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return isAr ? s + " ث" : s + "s";
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return isAr ? m + " د " + rest + " ث" : m + "m " + rest + "s";
}
