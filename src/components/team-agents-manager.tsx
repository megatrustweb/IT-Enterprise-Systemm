"use client";

/*
 * The manager's Agents page (MegaChat redesign), src/components/team-agents-manager.tsx.
 *
 * It talks only to /api/call-center/team/** (the shared contract in lib/team-agents-types.ts), to
 * the existing GET /api/call-center/next-extension and, for the manager's own password, to the
 * existing POST /api/account/password. Who may change whom, and who can receive customers, is
 * decided and enforced on the server: this screen shows what the server allows (TeamAgent.caps),
 * explains what it refuses, and never sends a field the manager did not change.
 *
 * Scope (the owner, 2026-11-19: "هى بتدير كلو"): every team — call center, moderation, support
 * and the monitoring accounts. Each team keeps its own way of getting customers: call center and
 * moderation through the per-line lists (the chips), support automatically (the least-loaded
 * support agent, so support rows have no chips), and the monitors and the test/Odoo-only accounts
 * not at all (password and suspend only).
 *
 * Theming, as in campaign-dashboard-redesign.tsx: only the plain neutral (white/slate) and violet
 * classes are used for chrome; inside `.mc-redesign` (globals.css) they become the warm cream/amber
 * (light) or ink/amber (dark) palette. That block remaps STATIC classes only, so hover and focus
 * switch on a ring whose colour comes from the static, remapped `ring-violet-300`, never a hover
 * background. Semantic colours (emerald/rose/amber/orange/sky) appear only as tints, dots and
 * icons, with neutral text on top, so everything stays readable in both themes.
 *
 * Dialogs and toasts are rendered into <body> (see Layer): every page sits inside
 * `.app-3d-scene`, whose `perspective` makes it the containing block of `position: fixed`, so a
 * fixed overlay inside the page would be placed against the whole (scrolled) page on phones
 * instead of the screen. The layer copies the page's `.mc-redesign` theme and direction.
 */

import { Fragment, createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ComponentType, KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  ArrowUpDown,
  Check,
  CircleAlert,
  CircleCheck,
  CirclePause,
  CirclePlay,
  Copy,
  EllipsisVertical,
  Eye,
  EyeOff,
  Flame,
  Info,
  KeyRound,
  LoaderCircle,
  Lock,
  MessageCircle,
  Pencil,
  RefreshCw,
  Search,
  ShieldAlert,
  TriangleAlert,
  UserPlus,
  Users,
  WandSparkles,
  X,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import type {
  ActivatePlan,
  ActivateRequest,
  ActivateResponse,
  AgentCaps,
  AgentRole,
  AgentStats,
  AgentStatus,
  CreateAgentRequest,
  CreateAgentResponse,
  LineInfo,
  PageOption,
  PrimaryBrand,
  SetLineRequest,
  SetLineResponse,
  SetPasswordRequest,
  SetPasswordResponse,
  SuspendMode,
  SuspendPlan,
  SuspendRequest,
  SuspendResponse,
  TeamAgent,
  TeamKey,
  TeamListResponse,
  UpdateAgentRequest,
  UpdateAgentResponse,
  WriteWarnings,
} from "@/lib/team-agents-types";

/* ------------------------------- types ---------------------------------- */
type Translate = (ar: string, en: string) => string;
type IconType = ComponentType<{ className?: string }>;
type ApiFailure = {
  status: number;
  error: string;
  messageAr?: string;
  messageEn?: string;
  /** The parsed error body (e.g. `moved` and `batchId` after a half-finished suspension). */
  body?: Record<string, unknown>;
};
type ApiResult<T> = { ok: true; data: T } | { ok: false; failure: ApiFailure };
type ToastTone = "ok" | "err" | "info" | "warn";
type Toast = { id: number; tone: ToastTone; title: string; detail: string[] };
type PushToast = (tone: ToastTone, title: string, detail?: string | string[]) => void;
type SortKey = "name" | "owned" | "new7d";
type SortState = { key: SortKey; dir: "asc" | "desc" };
type StatusFilter = "all" | "active" | "paused";
type TeamFilter = "all" | TeamKey;
type BrandFilter = "all" | "none" | PrimaryBrand;
/** The teams an agent can be created in or moved to here (monitors stay with the owner's own tools). */
type EditableTeam = CreateAgentRequest["team"];
type DialogState =
  | { kind: "create" }
  | { kind: "edit"; username: string }
  | { kind: "password"; username: string }
  | { kind: "suspend"; username: string; moveOnly: boolean }
  | { kind: "activate"; username: string }
  | { kind: "pickPaused" }
  | null;
type MenuState = { username: string; left: number; top?: number; bottom?: number } | null;
type MenuItem = { key: string; label: string; icon: IconType; tone?: "danger" | "good"; run: () => void };
type SuspendDone = Extract<SuspendResponse, { dryRun: false }>;
type ActivateDone = Extract<ActivateResponse, { dryRun: false }>;
type NextExtensionResponse = { ok: true; extension: string | null };
type OwnPasswordResponse = { ok: true; message?: string };
type MoveCandidate = { username: string; displayName: string; team: TeamKey; brand: PrimaryBrand | null; owned: number };
/** A form field a server error can be about (ApiError.field, mapped to this screen's fields). */
type FieldKey = "email" | "ext" | "pw" | "name" | "pages" | "team" | "role" | "brand" | "lines" | "recipients" | "target";
/**
 * A server error shown under the field it is about, for as long as that field still holds the
 * value that was sent. `blocking`: a definite refusal (4xx), so the same value is not sent again;
 * a 5xx (e.g. the PBX could not be checked) can simply be retried.
 */
type ServerFieldError = { field: FieldKey; value: string; text: string; blocking: boolean };

/* ----------------------------- constants -------------------------------- */
const API = {
  list: "/api/call-center/team",
  agents: "/api/call-center/team/agents",
  lines: "/api/call-center/team/lines",
  suspend: "/api/call-center/team/suspend",
  activate: "/api/call-center/team/activate",
  password: "/api/call-center/team/password",
  nextExtension: "/api/call-center/next-extension",
  ownPassword: "/api/account/password",
} as const;

/** The team tabs, in this order. */
const TEAM_ORDER: readonly TeamKey[] = ["call_center", "moderation", "birdie_support", "campaign_monitor"];
/** Teams a manager can create an agent in, or move one to, from this page. */
const EDITABLE_TEAMS: readonly EditableTeam[] = ["call_center", "moderation", "birdie_support"];
/** Teams whose agents get leads from the per-line lists (routing picks call center and moderation only). */
const LINE_TEAMS: readonly TeamKey[] = ["call_center", "moderation"];

const BRANDS: readonly PrimaryBrand[] = ["birdie", "melsya", "sanad"];
const BRAND_TEXT: Record<string, { ar: string; en: string; dot: string }> = {
  birdie: { ar: "بيردي", en: "Birdie", dot: "#0ea5e9" },
  melsya: { ar: "ميلسيا", en: "Melysa", dot: "#d946ef" },
  sanad: { ar: "سند", en: "Sanad", dot: "#14b8a6" },
};
const ROLE_TEXT: Record<string, { ar: string; en: string }> = {
  agent: { ar: "إيجنت", en: "Agent" },
  supervisor: { ar: "سوبرفايزر", en: "Supervisor" },
  manager: { ar: "مدير", en: "Manager" },
};
const TEAM_TEXT: Record<string, { ar: string; en: string }> = {
  call_center: { ar: "الكول سنتر", en: "Call center" },
  moderation: { ar: "الموديريشن", en: "Moderation" },
  birdie_support: { ar: "الدعم", en: "Support" },
  campaign_monitor: { ar: "المتابعة", en: "Monitoring" },
};
const SPECIAL_TEXT: Record<NonNullable<TeamAgent["special"]>, { ar: string; en: string; cls: string }> = {
  test: { ar: "حساب تجربة", en: "Test account", cls: "bg-sky-500/15 text-slate-700" },
  odoo_only: { ar: "أودو بس", en: "Odoo only", cls: "bg-amber-500/15 text-slate-700" },
  monitor: { ar: "متابعة", en: "Monitor", cls: "bg-slate-100 text-slate-500" },
  self: { ar: "حسابك", en: "You", cls: "bg-violet-100 text-violet-700" },
};

const P_AGENT_DESK = "/dashboard/agent-desk";
const P_KSA = "/dashboard/call-center-ksa";
const P_EGY = "/dashboard/call-center-egy";
const P_INBOX = "/dashboard/crm/omnichannel-inbox";
const P_MODERATION = "/dashboard/moderation";
const P_SUPPORT = "/dashboard/birdie-support";

const PREVIEW_AR = "معاينة محلية: الحفظ والإرسال مقفولين هنا";
const PREVIEW_EN = "Local preview: saving and sending are disabled here";

const SUPPORT_ROUTING_AR = "الدعم بيتوزع تلقائي على فريق الدعم";
const SUPPORT_ROUTING_EN = "Support customers are shared out automatically across the support team";
/** What the supervisor role really opens (the inbox, the history and the Cloud-number routes treat it like a manager). */
const SUPERVISOR_UNLOCKS_AR =
  "خلي بالك: السوبرفايزر بيشوف محادثات كل العملاء وتاريخهم زي المدير، وبيقدر يضيف ويمسح أرقام واتساب كلاود، وبيفضل يستقبل ليدز زي الإيجنت.";
const SUPERVISOR_UNLOCKS_EN =
  "Heads-up: a supervisor sees every customer's conversations and history like a manager, can add and delete WhatsApp Cloud numbers, and still gets leads like an agent.";
const SUPERVISOR_OWNER_ONLY_AR = "السوبرفايزر بيعمله صاحب السيستم بس، لأنه بيشوف محادثات كل العملاء زي المدير.";
const SUPERVISOR_OWNER_ONLY_EN = "Only the system owner can make someone a supervisor: a supervisor sees every customer's conversations like a manager.";

/** The company Gmail a manager (not the owner) must use; the agent's email is also their Odoo sign-in. Same rule as the server. */
const COMPANY_EMAIL = /^megatrust[._-]?\d+@gmail\.com$/;
/** Usernames the server never gives a new agent (IT and manager logins, test and Odoo-only accounts, the shell's fixed accounts). The server decides; this only warns early. */
const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  "m_2030",
  "m_2031",
  "m_3002",
  "m_518",
  "m_7001",
  "m_7002",
  "m_7003",
  "m_10001001",
  "m_4085",
  "m_5000",
  "m_4058",
  "m_748",
  "m_44077",
]);
/**
 * Accounts whose softphone extension the app's shell itself sets on every load (dashboard-shell.tsx
 * SIP_EXTENSION_BY_USERNAME): a new extension saved here would never reach their desktop softphone.
 */
const SHELL_FIXED_EXTENSION: ReadonlySet<string> = new Set(["m_2030", "m_2031", "m_3002", "m_5000", "m_4058", "m_748", "m_518", "m_4085", "m_281"]);
/**
 * Accounts whose pages the shell itself fixes, with redirects (m5000AllowedPaths,
 * callCenterEgyAllowedPaths, the CRM-manager list): page changes saved here would not take effect.
 */
const SHELL_FIXED_PAGES: ReadonlySet<string> = new Set(["m_5000", "m_4058", "m_748", "m_518", "dr.nessren", "m_7003", "reem.youssif"]);

/** This browser's memory of renames whose customer copies are still behind (the server asked for the same name again). */
const NAME_REPAIR_KEY = "team_agents_name_repairs";
const NAME_REPAIR_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** WriteWarnings.warningCodes entry of the server's "save again with the same name" advice. */
const RENAME_REFRESH_CODE = "rename_refresh_failed";

/** Where a call that answered 401 (signed out elsewhere, or not signed in) sends the browser, and after how long. */
const SIGNED_OUT_URL = "/login?error=session_revoked";
const SIGNED_OUT_DELAY_MS = 1500;

/** 12 characters by default, none that read alike (no I/l/1, O/o/0). */
const PASSWORD_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const MIN_PASSWORD = 8;
/** The manager's own new password: the account route accepts 6, a manager account gets at least 8. */
const OWN_PASSWORD_MIN = 8;

/** Bilingual text for well-known error codes, used when the server sent no message in the page's language. */
const CODE_TEXT: Record<string, [string, string]> = {
  own_password_required: [
    "غيّر الباسورد بتاعك الأول من الشريط اللي فوق، وبعدها تقدر تحفظ.",
    "Change your own password first (the banner at the top); then you can save.",
  ],
  bad_origin: [
    "الطلب اترفض لأنه مش جاي من صفحة السيستم نفسها. افتح الصفحة من السيستم وجرّب تاني.",
    "The request was refused because it didn't come from the system's own page. Open the page from the system and try again.",
  ],
  last_active_member: [
    "ده آخر إيجنت شغال على الخط ده — لو اتشال الليدز الجديدة مش هتروح لحد. ضيف حد شغال الأول.",
    "This is the last active agent on that line — without them its new leads go to nobody. Add an active agent first.",
  ],
  email_in_use: ["الإيميل ده متسجل لحساب تاني.", "This email already belongs to another account."],
  agent_exists: ["فيه إيجنت بالاسم ده بالفعل.", "An agent with this username already exists."],
  session_revoked: ["اتطلّعت من الحساب. سجّل دخول تاني.", "You were signed out. Please sign in again."],
  account_suspended: ["الحساب ده موقوف.", "This account is suspended."],
  partial: [
    "العملية وقفت في النص. دوس «كمّل الباقي» وهتكمّل من مكان ما وقفت.",
    "The run stopped part-way. Press “Finish the rest” to continue where it stopped.",
  ],
};

const FOCUS_RING = "ring-violet-300 focus-visible:outline-none focus-visible:ring-2";
const HOVER_RING = "hover:ring-1";
/** Gives native inputs, checkboxes and select popups their dark UI on the dark palette. */
const DARK_NATIVE = "[[data-mc-theme=dark]_&]:[color-scheme:dark]";
const FIELD_BASE = `h-10 rounded-xl border bg-slate-50 px-3 text-sm font-semibold text-slate-800 outline-none ring-violet-300 transition focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${DARK_NATIVE}`;
const INPUT_BASE = `w-full ${FIELD_BASE}`;
const INPUT_CLS = `${INPUT_BASE} border-slate-200`;
/** A field with an error. The rose border replaces the neutral one, whose !important remap would win over it. */
const INPUT_BAD = `${INPUT_BASE} border-rose-500`;
/** A filter select as wide as its options (w-full would win over w-auto in the generated CSS). */
const SELECT_COMPACT = `w-auto max-w-full ${FIELD_BASE} border-slate-200`;
const BTN = `inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
const BTN_PRIMARY = `${BTN} bg-violet-600 text-white shadow-sm hover:opacity-90`;
const BTN_SECONDARY = `${BTN} border border-slate-200 bg-white text-slate-700 ${HOVER_RING}`;
const BTN_DANGER = `${BTN} bg-rose-600 text-white shadow-sm hover:opacity-90`;
const BTN_SMALL = `inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING} ${HOVER_RING}`;
const BTN_ICON = `inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING} ${HOVER_RING}`;
const BTN_TEXT = `rounded-lg px-2 py-1 text-[11px] font-black text-violet-700 transition ${FOCUS_RING} ${HOVER_RING}`;
const CHECK_CLS = `h-4 w-4 shrink-0 cursor-pointer disabled:cursor-not-allowed ${DARK_NATIVE}`;
const CHECK_STYLE = { accentColor: "var(--mc-amber-fill, #7c3aed)" };
const NEUTRAL_BADGE = "bg-slate-100 text-slate-500";
const ACCENT_BADGE = "bg-violet-100 text-violet-700";

/* ------------------------------ helpers --------------------------------- */
/** Whole number, Latin digits, thousands separators. */
function fmtInt(n: number | null | undefined): string {
  return (Number(n) || 0).toLocaleString("en-US");
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Arabic counted noun: 1 / 2 (dual) / 3–10 (plural) / 11+ (singular), as people say it. */
function arCount(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${fmtInt(n)} ${many}`;
}
const customersAr = (n: number) => arCount(n, "عميل واحد", "عميلين", "عملاء", "عميل");
const agentsAr = (n: number) => arCount(n, "إيجنت واحد", "إيجنتين", "إيجنتس", "إيجنت");
const devicesAr = (n: number) => arCount(n, "جهاز واحد", "جهازين", "أجهزة", "جهاز");
const minutesAr = (n: number) => arCount(n, "دقيقة", "دقيقتين", "دقايق", "دقيقة");
function enCount(n: number, word: string): string {
  return `${fmtInt(n)} ${word}${n === 1 ? "" : "s"}`;
}

/** Case- and spelling-insensitive search text (أ/إ/آ, ى/ي, ة/ه, diacritics). */
function normalizeSearch(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .trim();
}

/**
 * The same username the server derives from the email (lib/agent-username.ts), for the live
 * preview only. Re-implemented here on purpose: that module also exports server-only values that
 * must never be bundled into the browser.
 */
function deriveUsername(email: string): string {
  const value = String(email || "");
  const match = value.match(/megatrust[\W_]*(\d+)/i);
  if (match?.[1]) return `m_${match[1]}`;
  const localPart = value.split("@")[0] || "";
  const digits = localPart.match(/\d+/)?.[0];
  return digits ? `m_${digits}` : "";
}

function isEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function isEditableTeam(team: string): team is EditableTeam {
  return team === "call_center" || team === "moderation" || team === "birdie_support";
}

function teamHasLines(team: string): boolean {
  return LINE_TEAMS.includes(team as TeamKey);
}

/** A random password from PASSWORD_CHARS with at least one digit, one lower and one upper case letter. */
function generatePassword(length = 12): string {
  const n = PASSWORD_CHARS.length;
  const limit = Math.floor(0x100000000 / n) * n; // rejection sampling keeps every character equally likely
  const buf = new Uint32Array(1);
  let out = "";
  // About 1 draw in 6 lacks a digit; 100 draws all failing is out of reach in practice.
  for (let attempt = 0; attempt < 100; attempt++) {
    out = "";
    while (out.length < length) {
      crypto.getRandomValues(buf);
      if (buf[0] < limit) out += PASSWORD_CHARS[buf[0] % n];
    }
    if (/\d/.test(out) && /[a-z]/.test(out) && /[A-Z]/.test(out)) break;
  }
  return out;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size !== sb.size) return false;
  for (const x of sa) if (!sb.has(x)) return false;
  return true;
}

function addOnce(list: readonly string[], item: string): string[] {
  return list.includes(item) ? [...list] : [...list, item];
}

/** The checked pages in catalogue order (the first one is where the agent lands), then any others kept as they were. */
function orderPaths(selected: readonly string[], catalogue: readonly PageOption[], original: readonly string[]): string[] {
  const chosen = new Set(selected);
  const known = new Set(catalogue.map((p) => p.path));
  const ordered = catalogue.filter((p) => chosen.has(p.path)).map((p) => p.path);
  const others = [...original, ...selected].filter((p, i, all) => chosen.has(p) && !known.has(p) && all.indexOf(p) === i);
  return [...ordered, ...others];
}

/** The pages a team/brand starts with (the spec's presets), limited to the server's catalogue. */
function presetPaths(team: TeamKey, brand: PrimaryBrand | null, pages: readonly PageOption[]): string[] {
  const want =
    team === "moderation"
      ? [P_MODERATION]
      : team === "birdie_support"
        ? [P_SUPPORT]
        : team === "call_center"
          ? brand === "sanad"
            ? [P_AGENT_DESK, P_EGY, P_INBOX]
            : brand
              ? [P_AGENT_DESK, P_KSA, P_INBOX]
              : [P_AGENT_DESK, P_INBOX]
          : [P_INBOX];
  const known = new Set(pages.map((p) => p.path));
  return want.filter((p) => known.has(p));
}

/**
 * The lines a new agent starts on: only the lines that already carry an active agent of the same
 * team and brand, so a new agent starts where their own teammates work. A new Melsya call-center
 * agent therefore does not start on moderation's Mismon and Iboria lines, and a team without lines
 * (support) starts on none.
 */
function defaultLinesFor(team: TeamKey, brand: PrimaryBrand | null, lines: readonly LineInfo[], agents: readonly TeamAgent[]): string[] {
  if (!brand || !teamHasLines(team)) return [];
  const peers = agents.filter((a) => a.status === "active" && !a.special && a.role !== "manager" && a.team === team && a.brand === brand);
  return lines.filter((l) => l.editable && peers.some((a) => a.lines.includes(l.key))).map((l) => l.key);
}

/** The brand most active agents of a team have (call center → Birdie, moderation → Melysa today). */
function usualBrand(team: TeamKey, agents: readonly TeamAgent[]): PrimaryBrand {
  let best: PrimaryBrand = "birdie";
  let most = 0;
  for (const b of BRANDS) {
    const n = agents.filter((a) => a.team === team && a.status === "active" && !a.special && a.brand === b).length;
    if (n > most) {
      best = b;
      most = n;
    }
  }
  return best;
}

/** "susp-20261119143005-m_281" → the UTC moment that suspension ran. */
function batchDate(batchId: string | null | undefined): Date | null {
  const m = /^susp-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})-/.exec(String(batchId || ""));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function brandName(brand: PrimaryBrand | null | undefined, t: Translate): string {
  if (!brand) return t("من غير براند", "No brand");
  const b = BRAND_TEXT[brand];
  return b ? t(b.ar, b.en) : brand;
}

function teamName(team: string | null | undefined, t: Translate): string {
  const x = team ? TEAM_TEXT[team] : null;
  return x ? t(x.ar, x.en) : String(team || "");
}

function roleName(role: string, t: Translate): string {
  const x = ROLE_TEXT[role];
  return x ? t(x.ar, x.en) : role;
}

function lineLabel(line: LineInfo, isAr: boolean): string {
  return (isAr ? line.labelAr || line.labelEn : line.labelEn || line.labelAr) || line.key;
}

function lineNote(line: LineInfo, isAr: boolean): string {
  return (isAr ? line.noteAr || line.noteEn : line.noteEn || line.noteAr) || "";
}

function capsReason(agent: TeamAgent, isAr: boolean): string {
  return (isAr ? agent.caps.reasonAr || agent.caps.reasonEn : agent.caps.reasonEn || agent.caps.reasonAr) || "";
}

/** The non-fatal notes a successful write carried, in the page's language (falling back to the other one). */
function warningsOf(w: WriteWarnings | null | undefined, isAr: boolean): string[] {
  const clean = (list: unknown) => (Array.isArray(list) ? list.filter((s): s is string => typeof s === "string" && s.trim().length > 0) : []);
  const ar = clean(w?.warningsAr);
  const en = clean(w?.warningsEn);
  return isAr ? (ar.length ? ar : en) : en.length ? en : ar;
}

/**
 * The server's advice after a rename whose customer copies (the inbox badge) were not all updated:
 * "احفظ تاني بنفس الاسم" / "save again with the same name". Recognised by its stable code
 * (warningCodes); only an older server, which sends no codes, is matched by the wording.
 */
function asksSameNameSave(w: WriteWarnings | null | undefined): boolean {
  const codes: unknown = w?.warningCodes;
  if (Array.isArray(codes)) return codes.includes(RENAME_REFRESH_CODE);
  const all = [...(Array.isArray(w?.warningsAr) ? w.warningsAr : []), ...(Array.isArray(w?.warningsEn) ? w.warningsEn : [])];
  return all.some((s) => typeof s === "string" && (s.includes("بنفس الاسم") || /same name/i.test(s)));
}

/** username → when the server asked for the same name again; entries older than a week are dropped. Never throws. */
function readNameRepairs(): Record<string, number> {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(NAME_REPAIR_KEY) || "{}");
    const out: Record<string, number> = {};
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const [u, at] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof at === "number" && Date.now() - at < NAME_REPAIR_TTL_MS) out[u] = at;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeNameRepairs(map: Record<string, number>): void {
  try {
    if (Object.keys(map).length) window.localStorage.setItem(NAME_REPAIR_KEY, JSON.stringify(map));
    else window.localStorage.removeItem(NAME_REPAIR_KEY);
  } catch {
    /* storage unavailable: the reminder lasts for this visit only */
  }
}

/** Why the team of this account can't be changed here (special accounts, monitors and managers), or null. */
function teamLockReason(agent: TeamAgent, t: Translate): string | null {
  if (agent.team === "campaign_monitor" || agent.special === "monitor") {
    return t("حساب متابعة — فريقه بيتغير من أدوات صاحب السيستم بس", "A monitor account — its team is changed only with the owner's own tools");
  }
  if (agent.special === "test" || agent.special === "odoo_only") return t("حساب خاص — فريقه مش بيتغير من هنا", "A special account — its team isn't changed here");
  if (agent.role === "manager") return t("فريق المدير مش بيتغير من هنا", "A manager's team isn't changed here");
  return null;
}

/** The request fields the server names in ApiError.field, as this screen's form fields. */
const SERVER_FIELDS: Record<string, FieldKey> = {
  email: "email",
  username: "email",
  sipExtension: "ext",
  password: "pw",
  displayName: "name",
  fullName: "name",
  allowedPaths: "pages",
  team: "team",
  role: "role",
  brand: "brand",
  lines: "lines",
  line: "lines",
  recipients: "recipients",
  target: "target",
};
/** Answers about the session, the page or the request as a whole: never about one field. */
const NOT_A_FIELD = new Set([
  "own_password_required",
  "bad_origin",
  "preview",
  "session_revoked",
  "unauthorized",
  "account_suspended",
  "forbidden",
  "not_allowed",
  "partial",
  "timeout",
  "network",
]);

/** Which form field a server error is about, so the field can be marked: the answer's `field` first, else (older answers) the code. */
function fieldOf(f: ApiFailure): FieldKey | null {
  const field = typeof f.body?.field === "string" ? f.body.field : "";
  if (field) return SERVER_FIELDS[field] ?? null;
  const e = String(f.error || "");
  if (!e || NOT_A_FIELD.has(e)) return null;
  if (/extension|sip|pbx/.test(e)) return "ext";
  if (/email|username|login|agent_exists|odoo/.test(e)) return "email";
  if (/password/.test(e)) return "pw";
  if (/recipient|receiver/.test(e)) return "recipients";
  if (/target/.test(e)) return "target";
  if (/line/.test(e)) return "lines";
  if (/page/.test(e)) return "pages";
  if (/team|book_not_empty|monitor/.test(e)) return "team";
  if (/supervisor|manager|role/.test(e)) return "role";
  if (/brand/.test(e)) return "brand";
  if (/name/.test(e)) return "name";
  return null;
}

/** A server error as a field mark, or null when the form has no such field (then it is shown with the form's other errors). */
function toFieldError(f: ApiFailure, field: FieldKey | null, value: string | null, t: Translate): ServerFieldError | null {
  if (!field || value === null) return null;
  return { field, value, text: failureText(f, t, true), blocking: f.status >= 400 && f.status < 500 };
}

/** Moves focus to a field the server marked (or the first control inside a marked group), in view. */
function focusField(id: string): void {
  requestAnimationFrame(() => {
    const el = document.getElementById(id);
    if (!el) return;
    const target =
      el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement
        ? el
        : el.querySelector<HTMLElement>("input:not([disabled]), select:not([disabled]), button:not([disabled])");
    (target ?? el).focus();
    (target ?? el).scrollIntoView({ block: "nearest" });
  });
}

/** The PBX result of a create, as a sentence (the server's codes are never shown raw). */
function pbxSentence(
  pbx: CreateAgentResponse["pbx"] | undefined,
  askedExt: string | null,
  savedExt: string | null,
  t: Translate,
): { tone: "ok" | "info" | "warn"; text: string } {
  const ext = savedExt || pbx?.extension || askedExt || "";
  if (!pbx || !pbx.attempted) {
    if (savedExt) {
      return {
        tone: "info",
        text: t(`التحويلة ${savedExt} اتسجلت له، بس ماتعملتش على السنترال من هنا.`, `Extension ${savedExt} is saved for them but wasn't created on the PBX from here.`),
      };
    }
    if (askedExt) {
      return {
        tone: "warn",
        text: t(`التحويلة ${askedExt} ماتسجلتش له. اختار رقم من «تعديل الصلاحيات».`, `Extension ${askedExt} wasn't saved for them. Pick one in Edit access.`),
      };
    }
    return { tone: "info", text: t("من غير تحويلة.", "No extension.") };
  }
  if (pbx.created) return { tone: "ok", text: t(`اتعملت التحويلة ${ext} على السنترال.`, `Extension ${ext} was created on the PBX.`) };
  const saved = savedExt ? t(`التحويلة ${savedExt} اتسجلت له، بس `, `Extension ${savedExt} is saved for them, but `) : "";
  switch (pbx.error) {
    case "exists":
      return savedExt
        ? {
            tone: "info",
            text: t(`التحويلة ${savedExt} موجودة على السنترال من قبل، واتسجلت له.`, `Extension ${savedExt} already exists on the PBX and is saved for them.`),
          }
        : {
            tone: "warn",
            text: t(
              `التحويلة ${askedExt || pbx.extension || ""} موجودة على السنترال من قبل، فماتسجلتش له. اختار رقم تاني من «تعديل الصلاحيات».`,
              `Extension ${askedExt || pbx.extension || ""} already exists on the PBX, so it wasn't saved for them. Pick another number in Edit access.`,
            ),
          };
    case "disabled":
      return {
        tone: "warn",
        text: `${saved}${t("إنشاء التحويلات من هنا مقفول على السيرفر — اعملها مع IT.", "creating extensions from here is turned off on the server — ask IT.")}`,
      };
    case "no_extension":
      return { tone: "warn", text: t("ماوصلش رقم تحويلة للسنترال، فماتعملتش.", "No extension number reached the PBX, so none was created.") };
    case "bad_response":
      return {
        tone: "warn",
        text: `${saved}${t(`السنترال رد برد مش مفهوم — اتأكد من التحويلة ${ext} مع IT.`, `the PBX gave an unclear answer — check extension ${ext} with IT.`)}`,
      };
    case "timeout":
      return {
        tone: "warn",
        text: `${saved}${t(`السنترال ماردّش في الوقت — اتأكد من التحويلة ${ext} مع IT.`, `the PBX didn't answer in time — check extension ${ext} with IT.`)}`,
      };
    case "ssh_failed":
      return {
        tone: "warn",
        text: `${saved}${t(`ماقدرناش نوصل للسنترال، فالتحويلة ${ext} ماتعملتش عليه — اعملها مع IT.`, `we couldn't reach the PBX, so extension ${ext} wasn't created there — ask IT.`)}`,
      };
    default:
      return {
        tone: "warn",
        text: `${saved}${t(`التحويلة ${ext} ماتعملتش على السنترال — اتأكد منها مع IT.`, `extension ${ext} wasn't created on the PBX — check it with IT.`)}`,
      };
  }
}

/** First letter for the avatar, skipping the Arabic article (السيد → س). */
function initialOf(name: string): string {
  const s = String(name || "").trim();
  const body = s.startsWith("ال") && s.length > 2 ? s.slice(2) : s;
  return (body.charAt(0) || "?").toUpperCase();
}

/** Re-applies the line toggles still waiting for the server, so a refresh never flips a chip back mid-request. */
function withPending(agent: TeamAgent, pending: Record<string, boolean>): TeamAgent {
  let lines = agent.lines;
  for (const [key, on] of Object.entries(pending)) {
    const sep = key.indexOf("|");
    if (key.slice(0, sep) !== agent.username) continue;
    const line = key.slice(sep + 1);
    lines = on ? addOnce(lines, line) : lines.filter((k) => k !== line);
  }
  return lines === agent.lines ? agent : { ...agent, lines };
}

/** Fills anything a malformed answer left out, so one bad row cannot break the page. */
function normalizeAgent(a: TeamAgent): TeamAgent {
  const s: Partial<AgentStats> = a?.stats ?? {};
  const c: Partial<AgentCaps> = a?.caps ?? {};
  return {
    ...a,
    username: String(a.username || "").toLowerCase(),
    displayName: String(a.displayName || a.username || ""),
    lines: Array.isArray(a.lines) ? a.lines.map(String) : [],
    allowedPaths: Array.isArray(a.allowedPaths) ? a.allowedPaths.map(String) : [],
    stats: { owned: num(s.owned), hot: num(s.hot), onLoan: num(s.onLoan), new7d: num(s.new7d), unreadCustomers: num(s.unreadCustomers) },
    caps: {
      lines: c.lines === true,
      access: c.access === true,
      suspend: c.suspend === true,
      password: c.password === true,
      reasonAr: c.reasonAr,
      reasonEn: c.reasonEn,
    },
    // Only a real boolean counts: its absence on every row means an older server (see hasRestoreFlags).
    openRestore: typeof a?.openRestore === "boolean" ? a.openRestore : undefined,
  };
}

/** True when the server marks each agent's open suspension batch (TeamAgent.openRestore); an older server sends no such field. */
function hasRestoreFlags(agents: readonly TeamAgent[]): boolean {
  return agents.some((a) => typeof a.openRestore === "boolean");
}

function normalizeList(d: TeamListResponse, pending: Record<string, boolean>): TeamListResponse {
  const agents = (Array.isArray(d.agents) ? d.agents : []).map((a) => withPending(normalizeAgent(a), pending));
  const totals: Partial<TeamListResponse["totals"]> = d.totals && typeof d.totals === "object" ? d.totals : {};
  const paused = agents.filter((a) => a.status === "paused");
  const withPaused = Number(totals.customersWithPaused);
  return {
    ...d,
    actor: {
      username: String(d.actor?.username || ""),
      displayName: String(d.actor?.displayName || d.actor?.username || ""),
      isOwner: d.actor?.isOwner === true,
      mustChangeOwnPassword: d.actor?.mustChangeOwnPassword === true,
    },
    lines: Array.isArray(d.lines) ? d.lines : [],
    pages: Array.isArray(d.pages) ? d.pages : [],
    agents,
    totals: {
      agents: agents.length,
      active: agents.length - paused.length,
      paused: paused.length,
      // Owned customers whose owner is paused, over every team (the server counts it; a missing value falls back to the rows).
      customersWithPaused: Number.isFinite(withPaused) ? num(withPaused) : paused.reduce((sum, a) => sum + a.stats.owned, 0),
    },
  };
}

function sortAgents(rows: TeamAgent[], { key, dir }: SortState, isAr: boolean): TeamAgent[] {
  const mul = dir === "asc" ? 1 : -1;
  const locale = isAr ? "ar" : "en";
  const byName = (a: TeamAgent, b: TeamAgent) =>
    a.displayName.localeCompare(b.displayName, locale, { sensitivity: "base" }) || a.username.localeCompare(b.username);
  return [...rows].sort((a, b) => {
    if (key === "name") return mul * byName(a, b);
    const va = key === "owned" ? a.stats.owned : a.stats.new7d;
    const vb = key === "owned" ? b.stats.owned : b.stats.new7d;
    return mul * (va - vb) || byName(a, b);
  });
}

/* --------------------------------- api ------------------------------------ */
/**
 * Who hears that a call answered 401: the session is over (signed out everywhere by a password or
 * access change, or not signed in any more). The page says so once and goes to the sign-in page.
 */
const sessionEndListeners = new Set<(f: ApiFailure) => void>();

/** Every write sends JSON from this same page (the server refuses anything else as bad_origin). */
async function callApi<T>(url: string, init: { method: "GET" | "POST" | "PATCH"; body?: unknown }, timeoutMs: number): Promise<ApiResult<T>> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: init.method,
      headers: init.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      credentials: "same-origin",
      signal: ctrl.signal,
    });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    const obj = json && typeof json === "object" ? (json as Record<string, unknown>) : null;
    if (res.ok && obj && obj.ok === true) return { ok: true, data: obj as T };
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
    const failure: ApiFailure = {
      status: res.status,
      error: str(obj?.error) || (res.ok ? "bad_response" : `http_${res.status}`),
      // Older answers (the middleware's sign-out and suspension, /api/account/password) carry
      // their Arabic text as `message`.
      messageAr: str(obj?.messageAr) || str(obj?.message),
      messageEn: str(obj?.messageEn),
      body: obj ?? undefined,
    };
    if (res.status === 401) {
      for (const listener of Array.from(sessionEndListeners)) {
        try {
          listener(failure);
        } catch {
          /* a listener's problem never changes this answer */
        }
      }
    }
    return { ok: false, failure };
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === "AbortError";
    return { ok: false, failure: { status: 0, error: aborted ? "timeout" : "network" } };
  } finally {
    clearTimeout(timer);
  }
}

function isPreviewFailure(f: ApiFailure): boolean {
  return f.error === "preview" || f.body?.preview === true;
}

/** The session is over: the page already says so once and goes to the sign-in page, so no toast of its own. */
function isSignedOut(f: ApiFailure): boolean {
  return f.status === 401;
}

/** True when a write may have gone through although no clear answer came back (the list should be reloaded). */
function isUncertain(f: ApiFailure): boolean {
  return f.status === 0 || f.status >= 500;
}

/** True when nothing explains the failure (a timeout, no connection, a proxy's non-JSON 5xx): only a reload can tell what happened. */
function isOpaque(f: ApiFailure): boolean {
  return f.status === 0 || f.error === "bad_response" || /^http_\d+$/.test(f.error);
}

/** A clear sentence for any failure: the server's own message first. `write` = the request may have changed something. */
function failureText(f: ApiFailure, t: Translate, write = false): string {
  const known = CODE_TEXT[f.error];
  if (f.messageAr || f.messageEn) {
    const ar = f.messageAr || f.messageEn || "";
    const en = f.messageEn || known?.[1] || f.messageAr || "";
    return t(ar, en);
  }
  if (isPreviewFailure(f)) return t(PREVIEW_AR, PREVIEW_EN);
  if (known) return t(known[0], known[1]);
  if (f.error === "timeout")
    return write
      ? t(
          "السيرفر اتأخر في الرد، والطلب ممكن يكون لسه شغال. حدّث القايمة بعد دقيقة وشوف النتيجة قبل ما تعيده.",
          "The server took too long; the request may still be running. Refresh in a minute and check before trying again.",
        )
      : t("السيرفر اتأخر في الرد. جرّب تاني.", "The server took too long to answer. Try again.");
  if (f.status === 0) return t("مفيش اتصال بالسيرفر. اتأكد من النت وجرّب تاني.", "Couldn't reach the server. Check the connection and try again.");
  if (f.status === 401) return t("الجلسة خلصت. سجّل دخول تاني.", "Your session has ended. Please sign in again.");
  if (f.status === 403) return t("مش مسموحلك تعمل ده.", "You're not allowed to do this.");
  if (f.status === 404) return t("مش لاقيين الإيجنت ده. حدّث القايمة.", "That agent wasn't found. Refresh the list.");
  if (f.status === 409) return t("فيه تعارض مع بيانات موجودة. حدّث القايمة وجرّب تاني.", "This conflicts with existing data. Refresh the list and try again.");
  if (f.status === 400 || f.status === 422) return t("فيه بيانات مش مظبوطة. راجعها وجرّب تاني.", "Something isn't valid. Check it and try again.");
  if (f.status >= 500) return t("حصلت مشكلة في السيرفر. جرّب تاني بعد شوية.", "Something went wrong on the server. Try again shortly.");
  return t("حصلت مشكلة. جرّب تاني.", "Something went wrong. Try again.");
}

/** Answers of the existing POST /api/account/password, in both languages. */
function ownPasswordFailure(f: ApiFailure, t: Translate): string {
  switch (f.error) {
    case "wrong_current":
      return t("الباسورد الحالي غلط.", "Your current password is wrong.");
    case "same_as_current":
      return t("الباسورد الجديد لازم يكون مختلف عن الحالي.", "The new password must be different from the current one.");
    case "too_short":
      return t("الباسورد الجديد قصير.", "The new password is too short.");
    case "missing":
      return t("اكتب الباسورد الحالي والجديد.", "Enter your current and new passwords.");
    case "failed":
      return t("ماقدرناش نغيّر الباسورد. جرّب تاني.", "Couldn't change the password. Try again.");
    case "unauthorized":
      return t("الجلسة خلصت. سجّل دخول تاني.", "Your session has ended. Please sign in again.");
    case "too_many_attempts": {
      const mins = Math.max(1, Math.ceil(num(f.body?.retryAfter) / 60));
      return t(`محاولات غلط كتير. استنى ${minutesAr(mins)} وجرّب تاني.`, `Too many wrong attempts. Wait ${enCount(mins, "minute")} and try again.`);
    }
  }
  if (isUncertain(f) && f.status !== 0) return t("حصلت مشكلة في السيرفر وماتغيّرش الباسورد. جرّب تاني بعد شوية.", "Something went wrong on the server. Try again shortly.");
  return failureText(f, t, true);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

/* -------------------------------- layer ----------------------------------- */
/** The page's `.mc-redesign` theme (light/dark, or null outside the redesign) and direction, for the layer. */
type LayerHost = { theme: string | null; dir: "rtl" | "ltr" };
const LayerContext = createContext<LayerHost | null>(null);

/**
 * Renders fixed overlays (dialogs, toasts) straight into <body>. Inside the page they would be
 * placed against `.app-3d-scene` (its `perspective` makes it the containing block of fixed
 * elements), i.e. against the whole scrolled page on a phone instead of the screen. The wrapper
 * has no box of its own (display: contents) and only carries the theme and direction, so the
 * remapped colours and the reading order stay the same as on the page.
 */
function Layer({ children }: { children: ReactNode }) {
  const host = useContext(LayerContext);
  if (!host || typeof document === "undefined") return null;
  return createPortal(
    <div className={host.theme ? "mc-redesign" : undefined} data-mc-theme={host.theme ?? undefined} dir={host.dir} style={{ display: "contents" }}>
      {children}
    </div>,
    document.body,
  );
}

/** Follows the theme of the nearest `.mc-redesign[data-mc-theme]` around `ref` (it changes when the page's light/dark toggle is used). */
function useHostTheme(ref: RefObject<HTMLElement>): { mounted: boolean; theme: string | null } {
  const [state, setState] = useState<{ mounted: boolean; theme: string | null }>({ mounted: false, theme: null });
  useEffect(() => {
    const host = ref.current?.closest<HTMLElement>(".mc-redesign[data-mc-theme]") ?? null;
    const read = () => setState({ mounted: true, theme: host?.getAttribute("data-mc-theme") || null });
    read();
    if (!host) return;
    const watch = new MutationObserver(read);
    watch.observe(host, { attributes: true, attributeFilter: ["data-mc-theme"] });
    return () => watch.disconnect();
  }, [ref]);
  return state;
}

/* -------------------------------- hooks ----------------------------------- */
function focusablesIn(root: HTMLElement): HTMLElement[] {
  const sel =
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(root.querySelectorAll<HTMLElement>(sel)).filter((el) => el.getClientRects().length > 0);
}

/** Focus moves into the dialog, Tab stays inside it, Escape closes it, and focus goes back where it came from. */
function useDialogBehavior(panelRef: RefObject<HTMLDivElement>, onClose: () => void, canClose: boolean, returnFocusTo: HTMLElement | null) {
  const closeRef = useRef(onClose);
  const canCloseRef = useRef(canClose);
  closeRef.current = onClose;
  canCloseRef.current = canClose;
  useEffect(() => {
    const back = returnFocusTo ?? (document.activeElement as HTMLElement | null);
    const raf = requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel || panel.contains(document.activeElement)) return;
      const first = panel.querySelector<HTMLElement>("[data-autofocus]") ?? panel;
      first.focus();
    });
    const onKey = (e: KeyboardEvent) => {
      const panel = panelRef.current;
      if (!panel) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (canCloseRef.current) closeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusablesIn(panel);
      if (!items.length) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel || !panel.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey, true);
      if (back && typeof back.focus === "function" && document.contains(back)) back.focus();
    };
    // Runs once per dialog: the dialog's lifetime is the mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** Moves focus to `ref` whenever `key` changes after the first render (a dialog's step or result), so keyboard users keep their place. */
function useFocusOnStep(ref: RefObject<HTMLElement>, key: unknown) {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (key) ref.current?.focus();
  }, [key, ref]);
}

/* --------------------------- small components ----------------------------- */
function Avatar({ name, muted = false }: { name: string; muted?: boolean }) {
  return (
    <span
      aria-hidden
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-black ${muted ? "bg-slate-100 text-slate-400" : ""}`}
      style={muted ? undefined : { background: "var(--mc-amber-soft, rgba(124,58,237,0.12))", color: "var(--mc-amber, #6d28d9)" }}
    >
      {initialOf(name)}
    </span>
  );
}

function Badge({ cls, children, title }: { cls: string; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-black ${cls}`}>
      {children}
    </span>
  );
}

function StatusPill({ status, t }: { status: AgentStatus; t: Translate }) {
  const active = status === "active";
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-black text-slate-700 ${
        active ? "bg-emerald-500/15" : "bg-rose-500/15"
      }`}
    >
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${active ? "bg-emerald-500" : "bg-rose-500"}`} />
      {active ? t("شغّال", "Active") : t("موقوف", "Suspended")}
    </span>
  );
}

function BrandTag({ brand, t, small = false }: { brand: PrimaryBrand | null; t: Translate; small?: boolean }) {
  const b = brand ? BRAND_TEXT[brand] : null;
  if (!b) return <span className={`${small ? "text-[11px]" : "text-xs"} font-semibold text-slate-500`}>{brand || t("من غير براند", "No brand")}</span>;
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap font-bold text-slate-700 ${small ? "text-[11px]" : "text-xs"}`}>
      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: b.dot }} />
      {t(b.ar, b.en)}
    </span>
  );
}

function Note({ tone, children }: { tone: "info" | "warn" | "error" | "ok"; children: ReactNode }) {
  const look: Record<typeof tone, { box: string; Icon: IconType; icon: string }> = {
    info: { box: "border-slate-200 bg-slate-50", Icon: Info, icon: "text-slate-400" },
    warn: { box: "border-amber-500/30 bg-amber-500/10", Icon: TriangleAlert, icon: "text-amber-600" },
    error: { box: "border-rose-500/30 bg-rose-500/10", Icon: CircleAlert, icon: "text-rose-600" },
    ok: { box: "border-emerald-500/30 bg-emerald-500/10", Icon: CircleCheck, icon: "text-emerald-600" },
  };
  const { box, Icon, icon } = look[tone];
  return (
    <div role={tone === "error" ? "alert" : undefined} className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold leading-5 text-slate-700 ${box}`}>
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${icon}`} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function FieldLabel({ htmlFor, children }: { htmlFor?: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="block text-xs font-black text-slate-600">
      {children}
    </label>
  );
}

function FieldMessage({ id, error, hint }: { id?: string; error?: string | null; hint?: ReactNode }) {
  if (error)
    return (
      <p id={id} className="flex items-start gap-1.5 text-[11px] font-bold leading-5 text-slate-700">
        <CircleAlert aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
        {error}
      </p>
    );
  if (hint)
    return (
      <p id={id} className="text-[11px] font-semibold leading-5 text-slate-400">
        {hint}
      </p>
    );
  return null;
}

/** A value the manager can see but not change here (e.g. the role, for a non-owner). */
function ReadonlyValue({ id, title, children }: { id?: string; title?: string; children: ReactNode }) {
  return (
    <p id={id} title={title} className="flex h-10 items-center gap-1.5 rounded-xl border border-dashed border-slate-200 px-3 text-sm font-bold text-slate-600">
      <Lock aria-hidden className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      {children}
    </p>
  );
}

function Segmented<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: V;
  options: { value: V; label: string; count?: number; dot?: string }[];
  onChange: (v: V) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex h-10 max-w-full items-center gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={`inline-flex h-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition ${FOCUS_RING} ${
              on ? "bg-violet-600 text-white shadow-sm" : `text-slate-600 ${HOVER_RING}`
            }`}
          >
            {o.dot && <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: o.dot }} />}
            {o.label}
            {o.count !== undefined && <span className={`tabular-nums ${on ? "" : "text-slate-500"}`}>{fmtInt(o.count)}</span>}
          </button>
        );
      })}
    </div>
  );
}

function SortTh({
  k,
  label,
  sort,
  onSort,
  align = "center",
}: {
  k: SortKey;
  label: string;
  sort: SortState;
  onSort: (k: SortKey) => void;
  align?: "start" | "center";
}) {
  const active = sort.key === k;
  const Arrow = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
      className={`px-3 py-2 ${align === "start" ? "text-start" : "text-center"}`}
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 font-black transition ${FOCUS_RING} ${HOVER_RING} ${active ? "text-violet-700" : ""}`}
      >
        {label}
        <Arrow aria-hidden className={`h-3 w-3 shrink-0 ${active ? "" : "opacity-40"}`} />
      </button>
    </th>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setDone(false), 2000);
    return () => clearTimeout(id);
  }, [done]);
  return (
    <button type="button" onClick={async () => setDone(await copyText(text))} aria-label={label} title={label} className={BTN_ICON}>
      {done ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
    </button>
  );
}

function CredentialRow({ label, value, copyLabel }: { label: string; value: string; copyLabel: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-black text-slate-500">{label}</p>
        <p dir="ltr" className="select-all truncate text-start font-mono text-sm font-bold text-slate-900">
          {value}
        </p>
      </div>
      <CopyButton text={value} label={copyLabel} />
    </div>
  );
}

function DialogIcon({ icon: Icon, tone = "accent" }: { icon: IconType; tone?: "accent" | "danger" | "good" }) {
  const cls = tone === "danger" ? "bg-rose-500/15 text-rose-600" : tone === "good" ? "bg-emerald-500/15 text-emerald-600" : "bg-violet-100 text-violet-700";
  return (
    <span aria-hidden className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${cls}`}>
      <Icon className="h-4.5 w-4.5" />
    </span>
  );
}

function Modal({
  t,
  title,
  subtitle,
  icon,
  onClose,
  canClose = true,
  size = "md",
  drawer = false,
  footer,
  children,
  returnFocusTo,
}: {
  t: Translate;
  title: string;
  subtitle?: ReactNode;
  icon?: ReactNode;
  onClose: () => void;
  canClose?: boolean;
  size?: "md" | "lg";
  drawer?: boolean;
  footer?: ReactNode;
  children: ReactNode;
  returnFocusTo: HTMLElement | null;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialogBehavior(panelRef, onClose, canClose, returnFocusTo);
  const panel = drawer
    ? "flex h-full w-full max-w-xl flex-col border-s border-slate-200 bg-white shadow-2xl outline-none"
    : `flex max-h-[92vh] w-full flex-col rounded-t-3xl border border-slate-200 bg-white shadow-2xl outline-none sm:rounded-3xl ${size === "lg" ? "sm:max-w-2xl" : "sm:max-w-lg"}`;
  return (
    <Layer>
      <div
        className={`fixed inset-0 z-[400] flex bg-black/40 ${drawer ? "justify-end" : "items-end justify-center sm:items-center sm:p-4"}`}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && canClose) onClose();
        }}
      >
        <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={panel}>
          <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
            {icon}
            <div className="min-w-0 flex-1">
              <h3 id={titleId} className="text-base font-black leading-6 text-slate-900">
                {title}
              </h3>
              {subtitle && <div className="mt-0.5 text-xs font-semibold text-slate-500">{subtitle}</div>}
            </div>
            <button type="button" onClick={onClose} disabled={!canClose} aria-label={t("قفل", "Close")} title={t("قفل", "Close")} className={BTN_ICON}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
          {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</div>}
        </div>
      </div>
    </Layer>
  );
}

function OptionCard({
  name,
  value,
  current,
  onSelect,
  title,
  desc,
  autoFocus = false,
  children,
}: {
  name: string;
  value: SuspendMode;
  current: SuspendMode;
  onSelect: (v: SuspendMode) => void;
  title: string;
  desc: string;
  autoFocus?: boolean;
  children?: ReactNode;
}) {
  const on = current === value;
  return (
    <div className={`rounded-2xl border transition ${on ? "border-violet-300 bg-violet-50" : `border-slate-200 bg-white ring-violet-300 ${HOVER_RING}`}`}>
      <label className="flex cursor-pointer items-start gap-3 p-3">
        <input
          type="radio"
          name={name}
          value={value}
          checked={on}
          onChange={() => onSelect(value)}
          data-autofocus={autoFocus ? "" : undefined}
          className={`mt-0.5 ${CHECK_CLS}`}
          style={CHECK_STYLE}
        />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-black text-slate-800">{title}</span>
          <span className="mt-0.5 block text-xs font-semibold leading-5 text-slate-500">{desc}</span>
        </span>
      </label>
      {on && children ? <div className="border-t border-slate-200 px-3 pb-3 pt-2.5">{children}</div> : null}
    </div>
  );
}

/** One chip per editable line: filled = the agent receives that line's new leads. */
function LineChips({
  agent,
  lines,
  pending,
  isAr,
  t,
  lockReason,
  onToggle,
}: {
  agent: TeamAgent;
  lines: LineInfo[];
  pending: Record<string, boolean>;
  isAr: boolean;
  t: Translate;
  /** Set while the manager may not save anything (their own password must be changed first). */
  lockReason: string | null;
  onToggle: (agent: TeamAgent, line: LineInfo) => void;
}) {
  const reason = capsReason(agent, isAr);
  if (!lines.length) return <span className="text-xs text-slate-400">—</span>;
  if (!agent.caps.lines && agent.lines.length === 0) {
    return (
      <span className="inline-flex max-w-[260px] items-center gap-1.5 text-[11px] font-semibold text-slate-500" title={reason || undefined}>
        <Lock aria-hidden className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{reason || t("مش بيستقبل ليدز", "Receives no leads")}</span>
      </span>
    );
  }
  const shown = agent.caps.lines ? lines : lines.filter((l) => agent.lines.includes(l.key));
  /**
   * Still on a line's list although their team can't hold lines (e.g. moved to support and one
   * line could not be updated then): the manager can take them off it, never put them on.
   */
  const leftovers = !agent.caps.lines && agent.caps.access;
  return (
    <div className="flex max-w-[300px] flex-wrap gap-1">
      {shown.map((l) => {
        const key = `${agent.username}|${l.key}`;
        const busy = key in pending;
        const on = agent.lines.includes(l.key);
        const label = lineLabel(l, isAr);
        const note = lineNote(l, isAr);
        const leftover = leftovers && on;
        const locked = (!agent.caps.lines && !leftover) || Boolean(lockReason);
        const title =
          !agent.caps.lines && !leftover
            ? reason || t("مش مسموح تغيّر خطوطه", "You can't change their lines")
            : lockReason
              ? `${label} — ${lockReason}`
              : leftover
                ? `${label} — ${t(
                    "لسه على قايمة الخط ده من قبل ما فريقه يتغير، والتوزيع مش بيختاره منها. دوس عشان تشيله.",
                    "Still on this line's list from before their team changed; routing doesn't pick them from it. Click to remove.",
                  )}`
                : `${on ? t("بيستقبل ليدز", "Receives leads") : t("مش بيستقبل ليدز", "Doesn't receive leads")} · ${label}${note ? ` — ${note}` : ""}. ${
                    on ? t("دوس عشان تشيله", "Click to remove") : t("دوس عشان تضيفه", "Click to add")
                  }`;
        return (
          <button
            key={l.key}
            type="button"
            aria-pressed={on}
            aria-disabled={locked || busy || undefined}
            aria-busy={busy || undefined}
            title={title}
            onClick={() => {
              if (!locked && !busy) onToggle(agent, l);
            }}
            className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[11px] font-bold transition ${FOCUS_RING} ${
              leftover ? "border border-dashed border-slate-200 bg-white text-slate-600" : on ? "bg-violet-600 text-white" : "border border-slate-200 bg-white text-slate-500"
            } ${locked ? "cursor-not-allowed opacity-50" : busy ? "cursor-wait" : HOVER_RING}`}
          >
            {busy ? (
              <LoaderCircle aria-hidden className="h-3 w-3 animate-spin" />
            ) : leftover ? (
              <X aria-hidden className="h-3 w-3" />
            ) : on ? (
              <Check aria-hidden className="h-3 w-3" />
            ) : null}
            {label}
          </button>
        );
      })}
    </div>
  );
}

function CustomersCell({ agent, t, compact = false }: { agent: TeamAgent; t: Translate; compact?: boolean }) {
  const { owned, hot, unreadCustomers, onLoan } = agent.stats;
  return (
    <div className={`flex flex-col gap-0.5 ${compact ? "items-start" : "items-center"}`}>
      <div className="flex items-center gap-2.5">
        <span className="text-sm font-black tabular-nums text-slate-800" title={t("العملاء اللي باسمه", "Customers in their name")}>
          {fmtInt(owned)}
        </span>
        <span className="inline-flex items-center gap-0.5 text-xs font-bold tabular-nums text-slate-500" title={t("منهم هوت", "Hot leads")}>
          <Flame aria-hidden className="h-3.5 w-3.5 text-orange-500" />
          <span className="sr-only">{t("هوت", "hot")}</span>
          {fmtInt(hot)}
        </span>
        <span
          className="inline-flex items-center gap-0.5 text-xs font-bold tabular-nums text-slate-500"
          title={t("عملاء عندهم رسايل مش مقروءة", "Customers with unread messages")}
        >
          <MessageCircle aria-hidden className="h-3.5 w-3.5 text-sky-500" />
          <span className="sr-only">{t("مش مقروء", "unread")}</span>
          {fmtInt(unreadCustomers)}
        </span>
      </div>
      {onLoan > 0 && (
        <span className="text-[10px] font-bold text-slate-500" title={t("عملاءه اللي مع الدعم الفني دلوقتي", "Their customers now with support")}>
          {t(`${fmtInt(onLoan)} مع الدعم`, `${fmtInt(onLoan)} with support`)}
        </span>
      )}
      {agent.status === "paused" && owned > 0 && (
        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500">
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-rose-500" />
          {t("محدش بيرد عليهم", "Nobody is answering")}
        </span>
      )}
    </div>
  );
}

function AgentIdentity({ agent, t }: { agent: TeamAgent; t: Translate }) {
  const special = agent.special ? SPECIAL_TEXT[agent.special] : null;
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar name={agent.displayName} muted={agent.status === "paused"} />
      <div className="min-w-0 max-w-[240px]">
        <p className="truncate text-sm font-bold text-slate-800" title={agent.displayName}>
          {agent.displayName}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
          <span dir="ltr" className="text-[11px] font-semibold text-slate-500">
            {agent.username}
          </span>
          <Badge cls={NEUTRAL_BADGE}>{teamName(agent.team, t)}</Badge>
          <Badge cls={agent.role === "agent" ? NEUTRAL_BADGE : ACCENT_BADGE}>{roleName(agent.role, t)}</Badge>
          {special && <Badge cls={special.cls}>{t(special.ar, special.en)}</Badge>}
        </div>
      </div>
    </div>
  );
}

function PasswordInput({
  id,
  msgId,
  label,
  value,
  onChange,
  show,
  autoComplete,
  error,
  inputRef,
  onEnter,
}: {
  id: string;
  msgId: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  autoComplete: string;
  error: string | null;
  inputRef?: RefObject<HTMLInputElement>;
  onEnter: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <input
        ref={inputRef}
        id={id}
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onEnter();
        }}
        autoComplete={autoComplete}
        spellCheck={false}
        dir="ltr"
        aria-invalid={error ? true : undefined}
        aria-describedby={msgId}
        className={`${error ? INPUT_BAD : INPUT_CLS} text-start font-mono`}
      />
      <FieldMessage id={msgId} error={error} />
    </div>
  );
}

/**
 * The manager's own login still opens with a plaintext password (perhaps the shared default), so
 * the server refuses every write until it is changed. This changes it in place through the
 * existing POST /api/account/password { current, next } — the same route as the account page.
 */
function OwnPasswordBanner({
  t,
  inputRef,
  onChanged,
  pushToast,
}: {
  t: Translate;
  inputRef: RefObject<HTMLInputElement>;
  onChanged: () => void;
  pushToast: PushToast;
}) {
  const titleId = useId();
  const ids = { current: useId(), next: useId(), confirm: useId(), currentMsg: useId(), nextMsg: useId(), confirmMsg: useId() };
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);

  const currentErr = current ? null : t("اكتب الباسورد الحالي.", "Enter your current password.");
  const nextErr =
    next.length < OWN_PASSWORD_MIN
      ? t(`الباسورد الجديد لازم يكون ${OWN_PASSWORD_MIN} حروف على الأقل.`, `The new password needs at least ${OWN_PASSWORD_MIN} characters.`)
      : next.trim() !== next
        ? t("الباسورد مايبدأش ولا يخلصش بمسافة.", "The password can't start or end with a space.")
        : current && next === current
          ? t("الباسورد الجديد لازم يكون مختلف عن الحالي.", "The new password must be different from the current one.")
          : null;
  const confirmErr = confirm !== next ? t("التأكيد مش زي الباسورد الجديد.", "The confirmation doesn't match the new password.") : null;

  const submit = async () => {
    setTried(true);
    if (busy || currentErr || nextErr || confirmErr) return;
    setBusy(true);
    setFailure(null);
    const res = await callApi<OwnPasswordResponse>(API.ownPassword, { method: "POST", body: { current, next } }, 30000);
    setBusy(false);
    if (res.ok === true) {
      setCurrent("");
      setNext("");
      setConfirm("");
      setTried(false);
      pushToast("ok", t("اتغير الباسورد بتاعك", "Your password was changed"), t("ادخل بيه بعد كده من أي جهاز.", "Use it from now on, on every device."));
      onChanged();
      return;
    }
    setFailure(res.failure);
    if (isPreviewFailure(res.failure)) pushToast("err", t(PREVIEW_AR, PREVIEW_EN));
  };

  return (
    <section aria-labelledby={titleId} className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
      <div className="flex items-start gap-3">
        <ShieldAlert aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="text-sm font-black leading-6 text-slate-900">
            {t("غيّر الباسورد بتاعك الأول", "Change your own password first")}
          </h3>
          <p className="mt-0.5 text-xs font-semibold leading-5 text-slate-700">
            {t(
              "حسابك لسه بيفتح بباسورد قديم مش متأمّن (ممكن يكون الباسورد المشترك)، فأي حد يعرفه يقدر يدخل بحسابك ويغيّر باسوردات الإيجنتس. علشان كده الحفظ في الصفحة دي مقفول لحد ما تغيّره. الباسورد الجديد بيتحفظ متشفّر ومحدش يقدر يشوفه.",
              "Your account still opens with an old, unprotected password (possibly the shared one), so anyone who knows it could sign in as you and change agents' passwords. That's why saving on this page is locked until you change it. The new password is stored encrypted; nobody can see it.",
            )}
          </p>
        </div>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <PasswordInput
          id={ids.current}
          msgId={ids.currentMsg}
          label={t("الباسورد الحالي", "Current password")}
          value={current}
          onChange={setCurrent}
          show={show}
          autoComplete="current-password"
          error={tried ? currentErr : null}
          inputRef={inputRef}
          onEnter={() => void submit()}
        />
        <PasswordInput
          id={ids.next}
          msgId={ids.nextMsg}
          label={t("الباسورد الجديد", "New password")}
          value={next}
          onChange={setNext}
          show={show}
          autoComplete="new-password"
          error={tried ? nextErr : null}
          onEnter={() => void submit()}
        />
        <PasswordInput
          id={ids.confirm}
          msgId={ids.confirmMsg}
          label={t("تأكيد الباسورد الجديد", "Confirm the new password")}
          value={confirm}
          onChange={setConfirm}
          show={show}
          autoComplete="new-password"
          error={tried ? confirmErr : null}
          onEnter={() => void submit()}
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void submit()} disabled={busy} className={BTN_PRIMARY}>
          {busy ? <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" /> : <KeyRound aria-hidden className="h-4 w-4" />}
          {busy ? t("بنغيّر…", "Changing…") : t("غيّر الباسورد", "Change password")}
        </button>
        <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show} className={BTN_SECONDARY}>
          {show ? <EyeOff aria-hidden className="h-4 w-4" /> : <Eye aria-hidden className="h-4 w-4" />}
          {show ? t("إخفاء الباسوردات", "Hide passwords") : t("إظهار الباسوردات", "Show passwords")}
        </button>
        <span className="text-[11px] font-semibold text-slate-500">
          {t(`${OWN_PASSWORD_MIN} حروف على الأقل، ومختلف عن الحالي.`, `At least ${OWN_PASSWORD_MIN} characters, different from the current one.`)}
        </span>
      </div>
      {failure && (
        <div className="mt-3">
          <Note tone="error">{ownPasswordFailure(failure, t)}</Note>
        </div>
      )}
    </section>
  );
}

/* ------------------------------- dialogs ---------------------------------- */
function SuspendDialog({
  agent,
  moveOnly,
  agents,
  t,
  isAr,
  returnFocusTo,
  onClose,
  onDone,
  onFailure,
  onUncertain,
}: {
  agent: TeamAgent;
  moveOnly: boolean;
  agents: TeamAgent[];
  t: Translate;
  isAr: boolean;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
  onDone: (res: SuspendDone, moveOnly: boolean) => void;
  onFailure: (f: ApiFailure) => void;
  onUncertain: () => void;
}) {
  const name = agent.displayName;
  const { owned, hot, onLoan } = agent.stats;
  const hasBook = owned > 0 || onLoan > 0;
  const radioName = useId();
  const moveId = useId();
  const moveMsgId = useId();
  const listId = useId();
  const listMsgId = useId();
  const [mode, setMode] = useState<SuspendMode>(hasBook ? "spread" : "keep");
  const [base, setBase] = useState<SuspendPlan | null>(null);
  const [baseLoading, setBaseLoading] = useState(hasBook);
  const [baseFailure, setBaseFailure] = useState<ApiFailure | null>(null);
  const [baseTry, setBaseTry] = useState(0);
  const [defaults, setDefaults] = useState<string[]>([]);
  const [checked, setChecked] = useState<string[]>([]);
  const [moveTarget, setMoveTarget] = useState("");
  const [review, setReview] = useState<{ plan: SuspendPlan; body: SuspendRequest } | null>(null);
  const [busy, setBusy] = useState<"" | "review" | "confirm">("");
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [partial, setPartial] = useState<{ moved: number; batchId: string | null } | null>(null);
  const [tried, setTried] = useState(false);
  /** The server refused who receives (ApiError.field recipients/target); `who` = the agent it names, when it names one. */
  const [fieldErr, setFieldErr] = useState<(ServerFieldError & { who: string | null }) | null>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  const chooseRef = useRef<HTMLDivElement>(null);
  const stepRef = useRef<"choose" | "review">("choose");
  /** Set when a refused run sends the dialog back to the choice: focus then goes to the marked field. */
  const focusMarkRef = useRef<{ field: FieldKey; who: string | null } | null>(null);

  /** Focus on what the server refused: the receiver it names (else the first one in the list), or the target select. */
  const focusMarked = (field: FieldKey, who: string | null) =>
    requestAnimationFrame(() => {
      const list = document.getElementById(listId);
      const el =
        field === "target"
          ? document.getElementById(moveId)
          : ((who && list ? list.querySelector<HTMLElement>(`input[data-receiver="${CSS.escape(who)}"]`) : null) ?? list?.querySelector<HTMLElement>('input[type="checkbox"]'));
      el?.focus();
    });

  // Each step change puts focus on the new step: the summary (never straight on the red button), or back on the chosen option
  // (on the marked field when the server refused who receives).
  useEffect(() => {
    const step = review ? "review" : "choose";
    if (step === stepRef.current) return;
    stepRef.current = step;
    if (step === "review") {
      reviewRef.current?.focus();
      return;
    }
    const mark = focusMarkRef.current;
    focusMarkRef.current = null;
    if (mark) focusMarked(mark.field, mark.who);
    else chooseRef.current?.querySelector<HTMLElement>('input[type="radio"]:checked, button:not([disabled])')?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [review]);

  // The default spread plan names who may receive (eligible) and who would by default (perRecipient:
  // the active agents of the same team, and of the same brand when the agent has one).
  useEffect(() => {
    if (!hasBook) return;
    let alive = true;
    setBaseLoading(true);
    setBaseFailure(null);
    const body: SuspendRequest = { username: agent.username, mode: "spread", dryRun: true, ...(moveOnly ? { moveOnly: true } : {}) };
    void callApi<SuspendResponse>(API.suspend, { method: "POST", body }, 60000).then((res) => {
      if (!alive) return;
      setBaseLoading(false);
      if (res.ok === false) {
        setBaseFailure(res.failure);
        onFailure(res.failure);
        return;
      }
      const plan = res.data.plan;
      const allowed = new Set((plan?.eligible ?? []).map((e) => e.username));
      const picked = (plan?.perRecipient ?? []).map((r) => r.username).filter((u) => allowed.has(u));
      setBase(plan ?? null);
      setDefaults(picked);
      setChecked(picked);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseTry]);

  const nameLocale = isAr ? "ar" : "en";
  /** Same team first, then same brand: that is who "the team" is for this agent. */
  const rank = useCallback(
    (team: TeamKey, brand: PrimaryBrand | null) => (team === agent.team ? 2 : 0) + (!agent.brand || brand === agent.brand ? 1 : 0),
    [agent.team, agent.brand],
  );
  const eligible = useMemo(
    () =>
      [...(base?.eligible ?? [])].sort(
        (a, b) => rank(b.team, b.brand) - rank(a.team, a.brand) || a.currentOwned - b.currentOwned || a.displayName.localeCompare(b.displayName, nameLocale),
      ),
    [base, rank, nameLocale],
  );
  const teamMates = useMemo(() => eligible.filter((e) => e.team === agent.team).map((e) => e.username), [eligible, agent.team]);
  // The server's own pool when it has answered; otherwise the same rule from the list (active, not a
  // manager, not a special account, a team that can hold customers).
  const moveCandidates = useMemo<MoveCandidate[]>(() => {
    if (base) return eligible.map((e) => ({ username: e.username, displayName: e.displayName, team: e.team, brand: e.brand, owned: e.currentOwned }));
    return agents
      .filter((a) => a.username !== agent.username && a.status === "active" && a.role !== "manager" && !a.special && isEditableTeam(a.team))
      .map((a) => ({ username: a.username, displayName: a.displayName, team: a.team, brand: a.brand, owned: a.stats.owned }))
      .sort((a, b) => rank(b.team, b.brand) - rank(a.team, a.brand) || a.displayName.localeCompare(b.displayName, nameLocale));
  }, [base, eligible, agents, agent.username, rank, nameLocale]);
  const moveChoice = moveCandidates.find((c) => c.username === moveTarget) ?? null;
  const moveOther =
    moveChoice && (moveChoice.team !== agent.team || (agent.brand && moveChoice.brand !== agent.brand))
      ? moveChoice.team !== agent.team
        ? t(`${moveChoice.displayName} من فريق ${teamName(moveChoice.team, t)} — العملاء هيروحوله برضه.`, `${moveChoice.displayName} is on the ${teamName(moveChoice.team, t)} team — the customers still go to them.`)
        : t(`${moveChoice.displayName} شغال على ${brandName(moveChoice.brand, t)} — العملاء هيروحوله برضه.`, `${moveChoice.displayName} works ${brandName(moveChoice.brand, t)} — the customers still go to them.`)
      : null;

  const chooseError =
    mode === "spread" && hasBook && base && checked.length === 0
      ? t("علّم على إيجنت واحد على الأقل.", "Check at least one agent.")
      : mode === "move" && !moveTarget
        ? t("اختار الإيجنت اللي هياخدهم.", "Choose who takes them.")
        : null;
  // Moving needs customers; an already suspended agent whose book emptied meanwhile has nothing to move.
  const nothingToMove = moveOnly && !hasBook;
  const canReview = !busy && !nothingToMove && !(mode === "spread" && hasBook && !base);
  // A refusal of who receives stays marked while the same choice is on screen.
  const checkedKey = useMemo(() => [...checked].sort().join(","), [checked]);
  const recipientsErr = fieldErr && fieldErr.field === "recipients" && mode === "spread" && fieldErr.value === checkedKey ? fieldErr : null;
  const targetErr = fieldErr && fieldErr.field === "target" && mode === "move" && fieldErr.value === moveTarget ? fieldErr : null;

  /** Marks the receivers or the target when the server's refusal names that field; null when it names neither. */
  const markField = (f: ApiFailure, sent: SuspendRequest): { field: FieldKey; who: string | null } | null => {
    const field = fieldOf(f);
    if (!((field === "recipients" && sent.mode === "spread") || (field === "target" && sent.mode === "move"))) return null;
    const value = field === "recipients" ? [...(sent.recipients ?? [])].sort().join(",") : String(sent.target || "");
    const named = field === "recipients" ? f.body?.recipient : f.body?.target;
    const who = typeof named === "string" && named ? named.toLowerCase() : null;
    setFieldErr({ field, value, text: failureText(f, t, true), blocking: true, who });
    return { field, who };
  };

  const doReview = async () => {
    setTried(true);
    if (chooseError || !canReview) return;
    const body: SuspendRequest = {
      username: agent.username,
      mode,
      dryRun: true,
      ...(mode === "spread" ? { recipients: checked } : {}),
      ...(mode === "move" ? { target: moveTarget } : {}),
      ...(moveOnly ? { moveOnly: true } : {}),
    };
    setBusy("review");
    setFailure(null);
    setFieldErr(null);
    const res = await callApi<SuspendResponse>(API.suspend, { method: "POST", body }, 60000);
    setBusy("");
    if (res.ok === false) {
      setFailure(res.failure);
      onFailure(res.failure);
      const mark = markField(res.failure, body);
      if (mark) focusMarked(mark.field, mark.who);
      return;
    }
    setPartial(null);
    setReview({ plan: res.data.plan, body });
  };

  const doConfirm = async () => {
    if (!review) return;
    const body: SuspendRequest = { ...review.body, dryRun: false };
    setBusy("confirm");
    setFailure(null);
    setFieldErr(null);
    const res = await callApi<SuspendResponse>(API.suspend, { method: "POST", body }, 180000);
    if (res.ok === true && res.data.dryRun === false) {
      onDone(res.data, moveOnly);
      return;
    }
    setBusy("");
    // Whatever went wrong, the account may already be paused or half moved: the table must show the truth.
    onUncertain();
    if (res.ok === true) {
      setFailure({ status: 200, error: "bad_response" });
      return;
    }
    const f = res.failure;
    const moved = num(f.body?.moved);
    const batchId = typeof f.body?.batchId === "string" && f.body.batchId ? f.body.batchId : null;
    if (f.error === "partial" || moved > 0 || batchId) setPartial({ moved, batchId });
    else {
      // Refused before anything moved because of who receives (e.g. a receiver was suspended
      // meanwhile): back to the choice, with that field marked.
      const mark = markField(f, review.body);
      if (mark) {
        focusMarkRef.current = mark;
        setReview(null);
      }
    }
    setFailure(f);
    onFailure(f);
  };

  const plan = review?.plan ?? null;
  const title = moveOnly ? t(`نقل عملاء ${name}`, `Move ${name}'s customers`) : t(`إيقاف حساب ${name}`, `Suspend ${name}`);
  const book =
    owned > 0 || onLoan > 0
      ? t(
          `معاه ${customersAr(owned)}${hot ? ` · ${fmtInt(hot)} هوت` : ""}${onLoan ? ` · ${fmtInt(onLoan)} مع الدعم` : ""}`,
          `Has ${enCount(owned, "customer")}${hot ? ` · ${fmtInt(hot)} hot` : ""}${onLoan ? ` · ${fmtInt(onLoan)} with support` : ""}`,
        )
      : t("مفيش عملاء باسمه", "No customers in their name");
  const subtitle = (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <span dir="ltr">{agent.username}</span>
      <span aria-hidden>·</span>
      <span>{teamName(agent.team, t)}</span>
      <span aria-hidden>·</span>
      <span>{book}</span>
    </span>
  );

  const targetName = (u: string | undefined) => agents.find((a) => a.username === u)?.displayName || u || "";
  const bookLine = (p: SuspendPlan): string => {
    const n = p.perRecipient.length;
    if (p.total === 0) return t("مفيش عملاء باسمه.", "No customers are in their name.");
    if (p.mode === "spread")
      return t(
        `${customersAr(p.total)} ${p.total === 1 ? "هيتنقل" : "هيتوزعوا"} على ${agentsAr(n)}.`,
        `${enCount(p.total, "customer")} will be spread over ${enCount(n, "agent")}.`,
      );
    if (p.mode === "move") {
      const to = p.perRecipient[0]?.displayName || targetName(review?.body.target);
      return t(
        `${customersAr(p.total)} ${p.total === 1 ? "هيتنقل" : "هيتنقلوا كلهم"} لـ ${to}.`,
        `${p.total === 1 ? "1 customer moves" : `All ${enCount(p.total, "customer")} move`} to ${to}.`,
      );
    }
    return t(`${customersAr(p.total)} ${p.total === 1 ? "هيفضل" : "هيفضلوا"} باسمه.`, `${enCount(p.total, "customer")} stay in their name.`);
  };
  const warnings = plan ? ((isAr ? plan.warningsAr : plan.warningsEn)?.length ? (isAr ? plan.warningsAr : plan.warningsEn) : plan.warningsAr || plan.warningsEn || []) : [];
  const noReceivers = Boolean(plan && plan.mode !== "keep" && (plan.total > 0 || plan.onLoan > 0) && plan.perRecipient.length === 0);
  const teamOf = (u: string) => eligible.find((e) => e.username === u)?.team;

  const footer = !plan ? (
    <>
      <button type="button" onClick={onClose} disabled={Boolean(busy)} className={BTN_SECONDARY}>
        {t("إلغاء", "Cancel")}
      </button>
      <button type="button" onClick={() => void doReview()} disabled={!canReview} className={BTN_PRIMARY}>
        {busy === "review" && <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" />}
        {t("مراجعة", "Review")}
      </button>
    </>
  ) : (
    <>
      <button
        type="button"
        onClick={() => {
          setReview(null);
          setFailure(null);
          setPartial(null);
        }}
        disabled={busy === "confirm"}
        className={BTN_SECONDARY}
      >
        {t("رجوع", "Back")}
      </button>
      <button type="button" onClick={() => void doConfirm()} disabled={Boolean(busy) || noReceivers} className={BTN_DANGER} data-autofocus="">
        {busy === "confirm" ? (
          <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" />
        ) : moveOnly ? (
          <ArrowRightLeft aria-hidden className="h-4 w-4" />
        ) : (
          <CirclePause aria-hidden className="h-4 w-4" />
        )}
        {busy === "confirm"
          ? t("بننفّذ…", "Working…")
          : partial
            ? t("كمّل الباقي", "Finish the rest")
            : moveOnly
              ? t("تأكيد النقل", "Confirm move")
              : t("تأكيد الإيقاف", "Confirm suspension")}
      </button>
    </>
  );

  return (
    <Modal
      t={t}
      title={title}
      subtitle={subtitle}
      icon={<DialogIcon icon={moveOnly ? ArrowRightLeft : CirclePause} tone="danger" />}
      onClose={onClose}
      canClose={busy !== "confirm"}
      size="lg"
      footer={footer}
      returnFocusTo={returnFocusTo}
    >
      {!plan ? (
        <div ref={chooseRef} className="space-y-4">
          <p className="text-sm font-semibold leading-6 text-slate-600">
            {nothingToMove
              ? t("الحساب موقوف بالفعل.", "The account is already suspended.")
              : moveOnly
                ? t(
                    "الحساب موقوف بالفعل، والعملاء دول مستنيين حد يرد عليهم. اختار هيروحوا لمين:",
                    "The account is already suspended and these customers are waiting for a reply. Choose who takes them:",
                  )
                : hasBook
                  ? t(
                      "الإيقاف بيقفل الحساب على طول (أي جلسة مفتوحة بتتقفل في خلال دقيقة)، ومش هيوصله عملاء جداد. اختار هنعمل إيه في عملاءه:",
                      "Suspending locks the account at once (open sessions close within a minute) and no new customers reach them. Choose what happens to their customers:",
                    )
                  : t(
                      "الإيقاف بيقفل الحساب على طول (أي جلسة مفتوحة بتتقفل في خلال دقيقة)، ومش هيوصله عملاء جداد.",
                      "Suspending locks the account at once (open sessions close within a minute) and no new customers reach them.",
                    )}
          </p>
          {nothingToMove ? (
            <Note tone="info">{t("مفيش عملاء باسمه دلوقتي، فمفيش حاجة تتنقل.", "No customers are in their name now, so there is nothing to move.")}</Note>
          ) : !hasBook ? (
            <Note tone="info">{t("مفيش عملاء باسمه، فهيتقفل الحساب بس.", "No customers are in their name, so only the account is locked.")}</Note>
          ) : (
            // min-w-0: a fieldset is as wide as its widest row by default (min-inline-size: min-content),
            // which pushed each receiver's book and the quick buttons off a phone screen.
            <fieldset className="min-w-0 space-y-2">
              <legend className="sr-only">{t("هنعمل إيه في عملاءه؟", "What happens to their customers?")}</legend>
              <OptionCard
                name={radioName}
                value="spread"
                current={mode}
                onSelect={setMode}
                autoFocus
                title={t("وزّعهم على التيم بالتساوي", "Spread them evenly over the team")}
                desc={t(
                  "كل إيجنت معلّم عليه ياخد عدد قريب من التاني، والهوت بيتقسم بالتساوي، واللي معاه عملاء أقل بياخد الأول.",
                  "Each checked agent gets about the same number, hot leads are split evenly, and smaller books go first.",
                )}
              >
                {baseLoading ? (
                  <p className="flex items-center gap-2 py-2 text-xs font-bold text-slate-500">
                    <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" />
                    {t("بنجيب الإيجنتس اللي ممكن يستلموا…", "Finding who can take them…")}
                  </p>
                ) : baseFailure ? (
                  <div className="space-y-2">
                    <Note tone="error">
                      {t("ماقدرناش نجيب الإيجنتس المتاحين.", "Couldn't load the available agents.")} {failureText(baseFailure, t)}
                    </Note>
                    <button type="button" onClick={() => setBaseTry((n) => n + 1)} className={BTN_SMALL}>
                      <RefreshCw aria-hidden className="h-3.5 w-3.5" />
                      {t("جرّب تاني", "Try again")}
                    </button>
                  </div>
                ) : eligible.length === 0 ? (
                  <Note tone="warn">
                    {t(
                      "مفيش إيجنتس شغالين يستلموا العملاء. جرّب «انقلهم كلهم لإيجنت واحد».",
                      "No active agent can take them. Try “Move them all to one agent”.",
                    )}
                  </Note>
                ) : (
                  <fieldset className="min-w-0" aria-describedby={listMsgId}>
                    <legend className="sr-only">{t("مين يستلم العملاء", "Who receives the customers")}</legend>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-500">
                        {t(`${checked.length} من ${eligible.length} معلّم عليهم`, `${checked.length} of ${eligible.length} selected`)}
                      </span>
                      <span className="flex flex-wrap items-center gap-1">
                        {defaults.length > 0 && !sameSet(defaults, teamMates) && (
                          <button type="button" onClick={() => setChecked(defaults)} className={BTN_TEXT}>
                            {t("نفس الفريق والبراند", "Same team and brand")}
                          </button>
                        )}
                        {teamMates.length > 0 && (
                          <button type="button" onClick={() => setChecked(teamMates)} className={BTN_TEXT}>
                            {t("كل الفريق", "Whole team")}
                          </button>
                        )}
                        <button type="button" onClick={() => setChecked([])} className={BTN_TEXT}>
                          {t("ولا حد", "None")}
                        </button>
                      </span>
                    </div>
                    {defaults.length === 0 && (
                      <p className="mb-2 text-[11px] font-semibold leading-5 text-slate-500">
                        {t(
                          "مفيش زمايل شغالين من نفس الفريق والبراند، فمحدش متعلّم عليه — اختار بنفسك.",
                          "No active teammate shares their team and brand, so nobody is pre-checked — pick yourself.",
                        )}
                      </p>
                    )}
                    <ul id={listId} className={`max-h-60 space-y-1 overflow-y-auto pe-1 ${recipientsErr ? "rounded-xl ring-2 ring-rose-500/60" : ""}`}>
                      {eligible.map((e, i) => {
                        const on = checked.includes(e.username);
                        const otherTeam = e.team !== agent.team;
                        const otherBrand = Boolean(agent.brand) && e.brand !== agent.brand;
                        const firstOther = otherTeam && (i === 0 || eligible[i - 1].team === agent.team);
                        /** The receiver the server refused (e.g. suspended since the list loaded). */
                        const refused = recipientsErr?.who === e.username;
                        return (
                          <Fragment key={e.username}>
                            {firstOther && (
                              <li aria-hidden className="px-1 pb-0.5 pt-2 text-[10px] font-black text-slate-500">
                                {t("من فرق تانية", "From other teams")}
                              </li>
                            )}
                            <li>
                              <label
                                className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 py-2 ring-violet-300 transition ${HOVER_RING} ${
                                  refused ? `border-rose-500 ${on ? "bg-white" : ""}` : on ? "border-slate-200 bg-white" : "border-transparent"
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={on}
                                  onChange={() => setChecked((c) => (on ? c.filter((u) => u !== e.username) : [...c, e.username]))}
                                  data-receiver={e.username}
                                  aria-invalid={refused || undefined}
                                  aria-describedby={refused ? listMsgId : undefined}
                                  className={CHECK_CLS}
                                  style={CHECK_STYLE}
                                />
                                {refused && <CircleAlert aria-hidden className="h-3.5 w-3.5 shrink-0 text-rose-600" />}
                                <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-700">{e.displayName}</span>
                                {otherTeam && <Badge cls={NEUTRAL_BADGE}>{teamName(e.team, t)}</Badge>}
                                {otherBrand && <BrandTag brand={e.brand} t={t} small />}
                                <span className="shrink-0 text-[11px] font-bold tabular-nums text-slate-500">
                                  {t(`معاه ${fmtInt(e.currentOwned)}`, `has ${fmtInt(e.currentOwned)}`)}
                                </span>
                              </label>
                            </li>
                          </Fragment>
                        );
                      })}
                    </ul>
                    {recipientsErr && (
                      <div className="mt-2">
                        <FieldMessage id={listMsgId} error={recipientsErr.text} />
                      </div>
                    )}
                  </fieldset>
                )}
              </OptionCard>
              {!moveOnly && (
                <OptionCard
                  name={radioName}
                  value="keep"
                  current={mode}
                  onSelect={setMode}
                  title={t("سيبهم معاه", "Keep them in their name")}
                  desc={t("العملاء يفضلوا باسمه لحد ما يرجع.", "Customers stay in their name until they're back.")}
                >
                  <Note tone="warn">
                    {t(
                      "العملاء هيفضلوا باسمه ومحدش هيشوف رسايلهم الجديدة غير المدير.",
                      "Customers stay in their name and nobody but the manager sees their new messages.",
                    )}
                  </Note>
                </OptionCard>
              )}
              <OptionCard
                name={radioName}
                value="move"
                current={mode}
                onSelect={setMode}
                title={t("انقلهم كلهم لإيجنت واحد", "Move them all to one agent")}
                desc={t("كل العملاء يروحوا للإيجنت اللي هتختاره.", "Every customer goes to the agent you pick.")}
              >
                <div className="space-y-1.5">
                  <FieldLabel htmlFor={moveId}>{t("الإيجنت اللي هياخدهم", "Who takes them")}</FieldLabel>
                  <select
                    id={moveId}
                    value={moveTarget}
                    onChange={(e) => setMoveTarget(e.target.value)}
                    aria-describedby={moveMsgId}
                    aria-invalid={(tried && mode === "move" && !moveTarget) || targetErr ? true : undefined}
                    className={(tried && mode === "move" && !moveTarget) || targetErr ? INPUT_BAD : INPUT_CLS}
                  >
                    <option value="">{t("اختار الإيجنت…", "Choose an agent…")}</option>
                    {moveCandidates.map((c) => (
                      <option key={c.username} value={c.username}>
                        {[c.displayName, c.team !== agent.team ? teamName(c.team, t) : "", brandName(c.brand, t), `${t("معاه", "has")} ${fmtInt(c.owned)}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </option>
                    ))}
                  </select>
                  <FieldMessage id={moveMsgId} error={targetErr?.text ?? null} hint={moveOther} />
                  {moveCandidates.length === 0 && <Note tone="warn">{t("مفيش إيجنت شغال ينفع ياخدهم.", "No active agent can take them.")}</Note>}
                </div>
              </OptionCard>
            </fieldset>
          )}
          {tried && chooseError && (
            <p role="alert" className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <CircleAlert aria-hidden className="h-4 w-4 text-rose-600" />
              {chooseError}
            </p>
          )}
          {/* A refusal of who receives is shown under the receivers or the target instead. */}
          {failure && !fieldErr && <Note tone="error">{failureText(failure, t)}</Note>}
        </div>
      ) : (
        <div className="space-y-4">
          <div ref={reviewRef} tabIndex={-1} className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 outline-none ring-violet-300 focus-visible:ring-2">
            <p className="flex items-start gap-2 text-sm font-black leading-6 text-slate-900">
              <CirclePause aria-hidden className="mt-1 h-4 w-4 shrink-0 text-rose-600" />
              {plan.alreadyPaused || moveOnly
                ? t(`${name} موقوف بالفعل.`, `${name} is already suspended.`)
                : t(
                    `هيتوقف حساب ${name} فوراً (الجلسات المفتوحة بتتقفل في خلال دقيقة)، وإشعارات العملاء هتوقف عنه.`,
                    `${name}'s account is suspended right away (open sessions close within a minute) and customer notifications stop reaching them.`,
                  )}
            </p>
            <p className="mt-2 text-sm font-bold leading-6 text-slate-700">{bookLine(plan)}</p>
            {(plan.hot > 0 || plan.onLoan > 0) && (
              <p className="mt-1 text-xs font-semibold leading-5 text-slate-500">
                {[
                  plan.hot > 0 ? t(`منهم ${fmtInt(plan.hot)} هوت`, `${fmtInt(plan.hot)} of them hot`) : "",
                  plan.onLoan > 0 ? t(`${fmtInt(plan.onLoan)} مع الدعم الفني دلوقتي`, `${fmtInt(plan.onLoan)} with support right now`) : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>

          {plan.perRecipient.length > 0 && (
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full min-w-[440px] text-xs">
                <caption className="sr-only">{t("مين هياخد كام", "Who gets how many")}</caption>
                <thead>
                  <tr className="bg-slate-50 text-[11px] font-black text-slate-500">
                    <th scope="col" className="px-3 py-2 text-start">
                      {t("الإيجنت", "Agent")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-center">
                      {t("هياخد", "Gets")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-center">
                      {t("منهم هوت", "Hot")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-center">
                      {t("معاه دلوقتي", "Has now")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-center">
                      {t("هيبقى معاه", "Will have")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {plan.perRecipient.map((r) => {
                    const team = teamOf(r.username);
                    return (
                      <tr key={r.username} className="border-t border-slate-100">
                        <td className="px-3 py-2 font-bold text-slate-700">
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            {r.displayName || r.username}
                            {team && team !== agent.team && <Badge cls={NEUTRAL_BADGE}>{teamName(team, t)}</Badge>}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-center text-sm font-black tabular-nums text-slate-900">{fmtInt(r.count)}</td>
                        <td className="px-3 py-2 text-center font-bold tabular-nums text-slate-600">{fmtInt(r.hot)}</td>
                        <td className="px-3 py-2 text-center font-bold tabular-nums text-slate-500">{fmtInt(r.currentOwned)}</td>
                        <td className="px-3 py-2 text-center font-black tabular-nums text-slate-700">{fmtInt(r.currentOwned + r.count)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {noReceivers && <Note tone="error">{t("مفيش حد يستلم العملاء. ارجع واختار إيجنتس.", "Nobody would receive the customers. Go back and pick agents.")}</Note>}
          {warnings.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-black text-slate-500">{t("خلي بالك", "Heads-up")}</p>
              {warnings.map((w, i) => (
                <Note key={i} tone="warn">
                  {w}
                </Note>
              ))}
            </div>
          )}
          {busy === "confirm" && plan.total > 500 && (
            <Note tone="info">{t("العدد كبير وممكن ياخد دقيقة. سيب الصفحة مفتوحة.", "That's a big book and can take a minute. Keep this page open.")}</Note>
          )}
          {partial && (
            <Note tone="warn">
              {partial.moved > 0
                ? t(
                    `اتنقل ${customersAr(partial.moved)} لحد دلوقتي وبعدين حصلت مشكلة. دوس «كمّل الباقي» وهيكمّل من مكان ما وقف.`,
                    `${enCount(partial.moved, "customer")} were moved before something went wrong. Press “Finish the rest” to continue where it stopped.`,
                  )
                : t(
                    "حصلت مشكلة قبل ما النقل يكمّل. دوس «كمّل الباقي» وهيكمّل من مكان ما وقف.",
                    "Something went wrong before the move finished. Press “Finish the rest” to continue where it stopped.",
                  )}
              {partial.batchId && (
                <span dir="ltr" className="mt-1 block font-mono text-[10px] text-slate-500">
                  {partial.batchId}
                </span>
              )}
            </Note>
          )}
          {failure && !partial && <Note tone="error">{failureText(failure, t, true)}</Note>}
        </div>
      )}
    </Modal>
  );
}

function ActivateDialog({
  agent,
  lines,
  finishing,
  t,
  isAr,
  returnFocusTo,
  onClose,
  onDone,
  onFailure,
  onUncertain,
  onPartial,
}: {
  agent: TeamAgent;
  lines: LineInfo[];
  /** This session saw a restore of this agent stop part-way: the dialog finishes it. */
  finishing: boolean;
  t: Translate;
  isAr: boolean;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
  onDone: (res: ActivateDone) => void;
  onFailure: (f: ApiFailure) => void;
  onUncertain: () => void;
  /** A restore stopped part-way (the account is active, the batch stays open): it can be finished later. */
  onPartial: () => void;
}) {
  const name = agent.displayName;
  /**
   * The account is already active: this only gives back the customers the last suspension moved
   * that are still waiting (a restore cut short, or an activation made outside this page).
   */
  const resume = agent.status === "active";
  const [plan, setPlan] = useState<ActivatePlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [planFailure, setPlanFailure] = useState<ApiFailure | null>(null);
  const [planTry, setPlanTry] = useState(0);
  const [restore, setRestore] = useState(resume);
  /** After a failed check: the manager confirmed activating without knowing what it closes. */
  const [ackUnchecked, setAckUnchecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  /** A restore that stopped part-way: what came back before it stopped, and whether the account was already active. */
  const [partial, setPartial] = useState<{ restored: number; loans: number; wasActive: boolean } | null>(null);
  const restoreRef = useRef<HTMLInputElement>(null);
  const activateRef = useRef<HTMLButtonElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setPlanFailure(null);
    setAckUnchecked(false);
    const body: ActivateRequest = { username: agent.username, restore: true, dryRun: true };
    void callApi<ActivateResponse>(API.activate, { method: "POST", body }, 60000).then((res) => {
      if (!alive) return;
      setLoading(false);
      if (res.ok === true) setPlan(res.data.plan ?? null);
      else {
        setPlan(null);
        setPlanFailure(res.failure);
        onFailure(res.failure);
      }
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planTry]);

  // The choice is made only with the dry-run on screen: the button stays off until it has answered,
  // then focus goes to "try again" after a failed check, else to the restore choice when there is
  // one (never straight onto Activate with a restore pending).
  useEffect(() => {
    if (loading) return;
    const raf = requestAnimationFrame(() => (retryRef.current ?? restoreRef.current ?? activateRef.current)?.focus());
    return () => cancelAnimationFrame(raf);
  }, [loading]);

  /** Customers still with the agents they were moved to, untouched since. */
  const customersBack = plan ? num(plan.canRestore) : 0;
  /** Customers on loan to support whose hand-back the suspension re-pointed: a restore points it back at this agent. */
  const loansBack = plan ? num(plan.loansRestorable) : 0;
  /** Why nothing can be given back although the batch moved customers (e.g. the agent crossed the support wall since). */
  const restoreNote = plan ? (isAr ? plan.restoreNoteAr || plan.restoreNoteEn : plan.restoreNoteEn || plan.restoreNoteAr) || "" : "";
  const canRestore = Boolean(plan && plan.batchId && (customersBack > 0 || loansBack > 0));
  const when = batchDate(plan?.batchId);
  const whenText = when
    ? when.toLocaleDateString(isAr ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "long", year: "numeric" })
    : "";
  /** "3 customers with support will come back to them when support is done". */
  const loansLine = (n: number, lead: boolean) =>
    t(
      `${lead ? "" : "و"}${customersAr(n)} مع الدعم الفني ${n === 1 ? "هيرجعله" : "هيرجعوله"} هو لما الدعم يخلص، بدل الإيجنتس اللي استلموا عملاءه`,
      `${lead ? "" : "and "}${enCount(n, "customer")} with support will come back to them when support is done, instead of to the agents who took their customers`,
    );
  const onLines = lines.filter((l) => agent.lines.includes(l.key));
  const getsLeadsFromLines = teamHasLines(agent.team) && !agent.special && agent.role !== "manager";
  /** Nothing left to give back on a resume: the button has nothing to do. */
  const nothingLeft = resume && !loading && !canRestore;
  /**
   * Every activation ends the last suspension's batch (with or without a restore), so customers it
   * moved can never be given back from here afterwards. When the check failed nobody knows whether
   * there are any: activating then needs an explicit "yes, without checking".
   */
  const blockedUntilAck = !resume && Boolean(planFailure) && !ackUnchecked;
  /** When the last suspension moved customers, and how many. */
  const batchFacts = plan
    ? [
        whenText ? t(`اتوزعوا يوم ${whenText}`, `Moved on ${whenText}`) : "",
        plan.movedThen > 0 ? t(`${customersAr(plan.movedThen)} وقتها`, `${enCount(plan.movedThen, "customer")} at the time`) : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const restoreDetails = plan
    ? [
        batchFacts,
        plan.changedSince > 0
          ? t(
              `${customersAr(plan.changedSince)} اتنقلوا أو اتعدلوا من ساعتها وهيفضلوا مكانهم`,
              `${enCount(plan.changedSince, "customer")} moved or changed since and stay where they are`,
            )
          : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  const doActivate = async () => {
    if (loading || nothingLeft || blockedUntilAck) return;
    setBusy(true);
    setFailure(null);
    // On a resume the only purpose is the restore, so it is always asked for.
    const body: ActivateRequest = { username: agent.username, restore: canRestore && (resume || restore), dryRun: false };
    const res = await callApi<ActivateResponse>(API.activate, { method: "POST", body }, 180000);
    if (res.ok === true && res.data.dryRun === false) {
      onDone(res.data);
      return;
    }
    setBusy(false);
    // The account may be active already even though the answer failed.
    onUncertain();
    if (res.ok === true) {
      setFailure({ status: 200, error: "bad_response" });
      return;
    }
    const f = res.failure;
    if (f.error === "partial") {
      setPartial({ restored: num(f.body?.restored), loans: num(f.body?.loansRestored), wasActive: resume });
      onPartial();
    }
    setFailure(f);
    onFailure(f);
  };

  const finishLabel = finishing || Boolean(partial);
  /** What a partial run gave back before it stopped, as one sentence part ("187 customers came back and 2 ..."). */
  const partialDone = partial
    ? [
        partial.restored > 0 ? t(`رجعله ${customersAr(partial.restored)}`, `${enCount(partial.restored, "customer")} came back`) : "",
        partial.loans > 0
          ? t(
              `${customersAr(partial.loans)} من اللي مع الدعم ${partial.loans === 1 ? "بقى يرجعله" : "بقوا يرجعوله"} هو`,
              `${enCount(partial.loans, "customer")} with support now come back to them`,
            )
          : "",
      ]
        .filter(Boolean)
        .join(t(" و", " and "))
    : "";
  return (
    <Modal
      t={t}
      title={
        resume
          ? finishLabel
            ? t(`كمّل رجوع عملاء ${name}`, `Finish giving ${name}'s customers back`)
            : t(`رجّع عملاء ${name}`, `Give ${name}'s customers back`)
          : t(`تفعيل حساب ${name}`, `Activate ${name}`)
      }
      subtitle={
        <span className="flex flex-wrap items-center gap-x-2">
          <span dir="ltr">{agent.username}</span>
          <span aria-hidden>·</span>
          <span>{teamName(agent.team, t)}</span>
        </span>
      }
      icon={<DialogIcon icon={CirclePlay} tone="good" />}
      onClose={onClose}
      canClose={!busy}
      returnFocusTo={returnFocusTo}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={BTN_SECONDARY}>
            {t("إلغاء", "Cancel")}
          </button>
          <button
            ref={activateRef}
            type="button"
            onClick={() => void doActivate()}
            disabled={busy || loading || nothingLeft || blockedUntilAck}
            title={
              loading
                ? t("استنى لحد ما نشوف لو فيه عملاء نرجّعهم له", "Wait until we've checked for customers to give back")
                : blockedUntilAck
                  ? t("جرّب التأكد تاني، أو علّم إنك فاهم إنه هيتفعّل من غير ما نتأكد", "Try the check again, or tick that you understand it activates without checking")
                  : undefined
            }
            className={BTN_PRIMARY}
          >
            {busy || loading ? <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" /> : <CirclePlay aria-hidden className="h-4 w-4" />}
            {busy
              ? resume || partial
                ? t("بنرجّع…", "Giving back…")
                : t("بنفعّل…", "Activating…")
              : finishLabel
                ? t("كمّل الباقي", "Finish the rest")
                : resume
                  ? t("رجّعهم", "Give them back")
                  : t("تفعيل الحساب", "Activate account")}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {resume ? (
          <p className="text-sm font-semibold leading-6 text-slate-600">
            {t(
              "الحساب شغال بالفعل. الخطوة دي بترجّعله العملاء اللي اتوزعوا لما اتوقف ولسه مع نفس الإيجنتس.",
              "The account is already active. This gives back the customers moved when they were suspended that are still with the same agents.",
            )}
          </p>
        ) : getsLeadsFromLines ? (
          <>
            <p className="text-sm font-semibold leading-6 text-slate-600">
              {t(
                "هيقدر يدخل تاني على طول، وهيرجع يستقبل ليدز جديدة من الخطوط اللي عليها:",
                "They can sign in again right away and get new leads again from their lines:",
              )}
            </p>
            {onLines.length ? (
              <div className="flex flex-wrap gap-1.5">
                {onLines.map((l) => (
                  <span key={l.key} className="inline-flex h-7 items-center gap-1 rounded-full bg-violet-100 px-2.5 text-[11px] font-bold text-violet-700">
                    <Check aria-hidden className="h-3 w-3" />
                    {lineLabel(l, isAr)}
                  </span>
                ))}
              </div>
            ) : (
              <Note tone="info">
                {t("مش على أي خط دلوقتي — تقدر تضيفه من عمود «بيستقبل من».", "Not on any line now; add lines from the “Receives from” column.")}
              </Note>
            )}
          </>
        ) : agent.team === "birdie_support" && agent.role !== "manager" ? (
          <p className="text-sm font-semibold leading-6 text-slate-600">
            {t(
              "هيقدر يدخل تاني على طول، وهيرجع يستلم عملاء الدعم تلقائي (بيتوزعوا على أقل إيجنت عنده شغل).",
              "They can sign in again right away and get support customers again automatically (they go to the least-busy agent).",
            )}
          </p>
        ) : (
          <p className="text-sm font-semibold leading-6 text-slate-600">{t("هيقدر يدخل تاني على طول.", "They can sign in again right away.")}</p>
        )}

        {loading ? (
          <p className="flex items-center gap-2 text-xs font-bold text-slate-500">
            <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" />
            {t("بنشوف لو فيه عملاء اتوزعوا من عنده لما اتوقف…", "Checking whether customers were moved when they were suspended…")}
          </p>
        ) : planFailure ? (
          <Note tone="warn">
            <span className="block font-black text-slate-800">
              {t("ماقدرناش نتأكد لو فيه عملاء اتوزعوا من عنده لما اتوقف.", "We couldn't check whether customers were moved from them when they were suspended.")}
            </span>
            <span className="mt-0.5 block">{failureText(planFailure, t)}</span>
            {!resume && (
              <span className="mt-1.5 block">
                {t(
                  "لو فعّلته من غير ما نتأكد، أي عملاء اتوزعوا من عنده هيفضلوا مع الإيجنتس اللي معاهم، ومش هتقدر ترجّعهمله من هنا بعد كده.",
                  "If you activate without checking, any customers moved from them stay with the agents who have them, and you can't give them back from here afterwards.",
                )}
              </span>
            )}
            <button
              ref={retryRef}
              type="button"
              onClick={() => {
                setFailure(null);
                setPlanTry((n) => n + 1);
              }}
              className={`${BTN_SMALL} mt-2`}
            >
              <RefreshCw aria-hidden className="h-3.5 w-3.5" />
              {t("جرّب تاني", "Try again")}
            </button>
            {!resume && (
              <label className="mt-2 flex cursor-pointer items-start gap-2 text-xs font-bold leading-5 text-slate-800">
                <input
                  type="checkbox"
                  checked={ackUnchecked}
                  onChange={(e) => setAckUnchecked(e.target.checked)}
                  className={`mt-0.5 ${CHECK_CLS}`}
                  style={CHECK_STYLE}
                />
                <span>{t("فاهم — فعّله من غير ما نتأكد", "I understand — activate without checking")}</span>
              </label>
            )}
          </Note>
        ) : canRestore && plan ? (
          resume ? (
            <Note tone="info">
              <span className="block text-sm font-black leading-6 text-slate-800">
                {customersBack > 0
                  ? t(
                      `هيرجعله ${customersAr(customersBack)} من اللي اتوزعوا لما اتوقف (لسه مع نفس الإيجنتس)`,
                      `${enCount(customersBack, "customer")} moved when they were suspended (still with the same agents) go back to them`,
                    )
                  : loansLine(loansBack, true)}
              </span>
              {customersBack > 0 && loansBack > 0 && <span className="mt-0.5 block font-bold text-slate-700">{loansLine(loansBack, false)}</span>}
              {restoreDetails && <span className="mt-0.5 block">{restoreDetails}</span>}
              {restoreNote && <span className="mt-1 block">{restoreNote}</span>}
            </Note>
          ) : (
            <div className="space-y-2">
              <label
                className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3 ring-violet-300 transition ${HOVER_RING} ${restore ? "border-violet-300 bg-violet-50" : "border-slate-200 bg-white"}`}
              >
                <input
                  ref={restoreRef}
                  type="checkbox"
                  checked={restore}
                  onChange={(e) => setRestore(e.target.checked)}
                  className={`mt-0.5 ${CHECK_CLS}`}
                  style={CHECK_STYLE}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-black leading-6 text-slate-800">
                    {customersBack > 0
                      ? t(
                          `رجّعله عملاءه اللي اتوزعوا لما اتوقف (${fmtInt(customersBack)} لسه مع نفس الإيجنتس)`,
                          `Give back the customers moved when they were suspended (${fmtInt(customersBack)} are still with the same agents)`,
                        )
                      : t(
                          `خلّي عملاءه اللي مع الدعم الفني يرجعوله هو لما الدعم يخلص (${fmtInt(loansBack)})`,
                          `Have their customers with support come back to them when support is done (${fmtInt(loansBack)})`,
                        )}
                  </span>
                  {customersBack > 0 && loansBack > 0 && <span className="mt-0.5 block text-xs font-bold leading-5 text-slate-700">{loansLine(loansBack, false)}</span>}
                  {restoreDetails && <span className="mt-0.5 block text-xs font-semibold leading-5 text-slate-500">{restoreDetails}</span>}
                </span>
              </label>
              {restoreNote && <Note tone="info">{restoreNote}</Note>}
              {!restore && (
                <Note tone="warn">
                  {customersBack > 0
                    ? t(
                        "لو ماعلّمتش، العملاء دول هيفضلوا مع الإيجنتس اللي معاهم، وفرصة رجوعهم من هنا مش هترجع تاني بعد التفعيل.",
                        "If you leave this unchecked, these customers stay with the agents who have them, and you can't give them back from here after activating.",
                      )
                    : t(
                        "لو ماعلّمتش، لما الدعم يخلص معاهم هيروحوا للإيجنتس اللي استلموا عملاءه، ومش هتقدر تغيّر ده من هنا بعد التفعيل.",
                        "If you leave this unchecked, when support is done they go to the agents who took their customers, and you can't change that from here after activating.",
                      )}
                </Note>
              )}
            </div>
          )
        ) : restoreNote ? (
          // The batch moved customers, but none of them can come back (e.g. the agent moved across the support wall since).
          <Note tone="info">
            <span className="block font-black text-slate-800">
              {t("العملاء اللي اتوزعوا لما اتوقف مينفعش يرجعوله", "The customers moved when they were suspended can't be given back to them")}
            </span>
            <span className="mt-0.5 block">{restoreNote}</span>
            {batchFacts && <span className="mt-0.5 block text-slate-500">{batchFacts}</span>}
          </Note>
        ) : nothingLeft && plan?.batchId ? (
          <Note tone="info">
            {t("مفيش عملاء فاضلين يرجعوا له — رجعوا كلهم أو اتنقلوا من ساعتها.", "No customers are left to give back — they all came back or moved since.")}
          </Note>
        ) : plan && plan.batchId && plan.movedThen > 0 ? (
          <Note tone="info">
            {t(
              `العملاء اللي اتوزعوا من عنده (${fmtInt(plan.movedThen)}) اتنقلوا أو اتعدلوا من ساعتها، فهيفضلوا مع الإيجنتس اللي معاهم.`,
              `The ${enCount(plan.movedThen, "customer")} moved from them have changed hands since, so they stay where they are.`,
            )}
          </Note>
        ) : resume ? (
          <Note tone="info">
            {t("مفيش عملاء من آخر إيقاف مستنيين يرجعوله.", "No customers from their last suspension are waiting to go back to them.")}
          </Note>
        ) : (
          <Note tone="info">{t("مفيش عملاء اتوزعوا من عنده آخر مرة اتوقف.", "No customers were moved from them the last time they were suspended.")}</Note>
        )}
        {partial && (
          <Note tone="warn">
            {partialDone
              ? t(
                  `${partial.wasActive ? "" : "الحساب اتفعّل و"}${partialDone} لحد دلوقتي، وبعدين حصلت مشكلة. دوس «كمّل الباقي» وهيكمّل الباقي.`,
                  `${partial.wasActive ? "" : "The account is active; "}${partialDone} before something went wrong. Press “Finish the rest” to give back the others.`,
                )
              : partial.wasActive
                ? t("رجوع العملاء ماكملش. دوس «كمّل الباقي» وهيرجّعهم.", "Giving the customers back didn't finish. Press “Finish the rest” to give them back.")
                : t(
                    "الحساب اتفعّل بس رجوع العملاء ماكملش. دوس «كمّل الباقي» وهيرجّعهم.",
                    "The account is active but giving the customers back didn't finish. Press “Finish the rest” to give them back.",
                  )}
          </Note>
        )}
        {failure && !partial && <Note tone="error">{failureText(failure, t, true)}</Note>}
      </div>
    </Modal>
  );
}

function PasswordDialog({
  agent,
  t,
  returnFocusTo,
  onClose,
  onDone,
  onFailure,
}: {
  agent: TeamAgent;
  t: Translate;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
  onDone: (res: SetPasswordResponse) => void;
  onFailure: (f: ApiFailure) => void;
}) {
  const name = agent.displayName;
  const inputId = useId();
  const hintId = useId();
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [result, setResult] = useState<SetPasswordResponse | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  useFocusOnStep(doneRef, result);
  const typed = password.trim();
  const tooShort = typed.length > 0 && typed.length < MIN_PASSWORD;

  const submit = async () => {
    setTried(true);
    if (tooShort || busy) return;
    setBusy(true);
    setFailure(null);
    const body: SetPasswordRequest = { username: agent.username, ...(typed ? { password: typed } : {}) };
    const res = await callApi<SetPasswordResponse>(API.password, { method: "POST", body }, 30000);
    setBusy(false);
    if (res.ok === true) {
      setPassword("");
      setResult(res.data);
      onDone(res.data);
    } else {
      setFailure(res.failure);
      onFailure(res.failure);
    }
  };

  const failureLine = (f: ApiFailure) =>
    f.error === "timeout"
      ? t(
          "السيرفر اتأخر ومش متأكدين الباسورد اتغير ولا لأ. غيّره تاني عشان تبقى عارف الباسورد الجديد.",
          "The server took too long and we can't tell whether the password changed. Change it again so you know the new one.",
        )
      : failureText(f, t, true);

  return (
    <Modal
      t={t}
      title={t(`تغيير باسورد ${name}`, `Change ${name}'s password`)}
      subtitle={<span dir="ltr">{agent.username}</span>}
      icon={<DialogIcon icon={KeyRound} />}
      onClose={onClose}
      canClose={!busy}
      returnFocusTo={returnFocusTo}
      footer={
        result ? (
          <>
            <button
              type="button"
              onClick={() => void copyText(`${t("اسم الدخول", "Username")}: ${result.username}\n${t("الباسورد", "Password")}: ${result.password}`)}
              className={BTN_SECONDARY}
            >
              <Copy aria-hidden className="h-4 w-4" />
              {t("انسخ الاتنين", "Copy both")}
            </button>
            <button type="button" onClick={onClose} className={BTN_PRIMARY} data-autofocus="">
              {t("تم", "Done")}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onClose} disabled={busy} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
            <button type="button" onClick={() => void submit()} disabled={busy} className={BTN_PRIMARY}>
              {busy ? <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" /> : <KeyRound aria-hidden className="h-4 w-4" />}
              {busy ? t("بنغيّر…", "Changing…") : t("تغيير الباسورد", "Change password")}
            </button>
          </>
        )
      }
    >
      {result ? (
        <div ref={doneRef} tabIndex={-1} className="space-y-3 rounded-xl outline-none ring-violet-300 focus-visible:ring-2">
          <Note tone="ok">
            <span className="block text-sm font-black text-slate-800">{t(`اتغير باسورد ${name}`, `${name}'s password was changed`)}</span>
            <span className="mt-0.5 block">
              {result.signedOut
                ? t("والقديم وقف، واتطلّع من أي جلسة مفتوحة، فلازم يدخل بالباسورد الجديد.", "The old one stopped working and they were signed out of every open session, so they must sign in with the new one.")
                : t("والباسورد القديم وقف.", "The old password stopped working.")}
            </span>
          </Note>
          {!result.signedOut && (
            <Note tone="warn">
              {t(
                "بس الجلسات المفتوحة لسه شغالة: لو هو داخل دلوقتي على أي جهاز هيفضل داخل. لو الحساب متسرّق أو لازم يتقفل حالاً، أوقفه — الإيقاف بيقفل الجلسات في خلال دقيقة.",
                "But open sessions are still valid: if they're signed in on any device now, they stay signed in. If the account is compromised or must close now, suspend it — suspending closes sessions within a minute.",
              )}
            </Note>
          )}
          <CredentialRow label={t("اسم الدخول", "Username")} value={result.username} copyLabel={t("انسخ اسم الدخول", "Copy username")} />
          <CredentialRow label={t("الباسورد الجديد", "New password")} value={result.password} copyLabel={t("انسخ الباسورد", "Copy password")} />
          <p className="text-[11px] font-semibold leading-5 text-slate-400">
            {t("الباسورد ده بيظهر هنا مرة واحدة بس — انسخه وابعتهوله دلوقتي.", "This password is shown only once — copy it and send it to them now.")}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <Note tone="info">
            {t(
              "الباسورد القديم بيقف على طول. وبنحاول كمان نطلّعه من أي جلسة مفتوحة على أي جهاز، وهنقولك لو ده حصل.",
              "The old password stops working at once. We also try to sign them out of every open session on every device, and tell you whether that happened.",
            )}
          </Note>
          <div className="space-y-1.5">
            <FieldLabel htmlFor={inputId}>{t("الباسورد الجديد", "New password")}</FieldLabel>
            <div className="flex items-center gap-2">
              <input
                id={inputId}
                type={show ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void submit();
                }}
                placeholder={t("سيبه فاضي ونعملهولك", "Leave empty and we'll make one")}
                autoComplete="new-password"
                spellCheck={false}
                dir="auto"
                aria-invalid={tried && tooShort ? true : undefined}
                aria-describedby={hintId}
                data-autofocus=""
                className={`${tried && tooShort ? INPUT_BAD : INPUT_CLS} ${password ? "font-mono" : ""}`}
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                aria-label={show ? t("إخفاء الباسورد", "Hide password") : t("إظهار الباسورد", "Show password")}
                aria-pressed={show}
                title={show ? t("إخفاء", "Hide") : t("إظهار", "Show")}
                className={BTN_ICON}
              >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPassword(generatePassword());
                  setShow(true);
                }}
                className={BTN_SECONDARY}
              >
                <WandSparkles aria-hidden className="h-4 w-4" />
                {t("توليد", "Generate")}
              </button>
            </div>
            <FieldMessage
              id={hintId}
              error={tried && tooShort ? t(`الباسورد لازم يكون ${MIN_PASSWORD} حروف على الأقل.`, `The password must be at least ${MIN_PASSWORD} characters.`) : null}
              hint={t(
                `${MIN_PASSWORD} حروف على الأقل. لو سيبته فاضي هنعمل واحد من 12 حرف.`,
                `At least ${MIN_PASSWORD} characters. Leave it empty for a generated 12-character one.`,
              )}
            />
          </div>
          {failure && <Note tone="error">{failureLine(failure)}</Note>}
        </div>
      )}
    </Modal>
  );
}

function PageChecklist({
  options,
  extra,
  catalogue = [],
  selected,
  onToggle,
  isAr,
  t,
  invalid,
  disabled = false,
}: {
  options: PageOption[];
  extra: string[];
  /** The whole page catalogue, so a page of another team still shows its own name. */
  catalogue?: PageOption[];
  selected: string[];
  onToggle: (path: string) => void;
  isAr: boolean;
  t: Translate;
  invalid: boolean;
  /** Shown but not changeable (the shell fixes this account's pages). */
  disabled?: boolean;
}) {
  const labelOf = (p: PageOption) => (isAr ? p.labelAr || p.labelEn : p.labelEn || p.labelAr);
  const extraLabel = (path: string) => {
    const page = catalogue.find((p) => p.path === path);
    return page ? labelOf(page) : t("صفحة قديمة", "Older page");
  };
  const row = (path: string, label: string) => {
    const on = selected.includes(path);
    return (
      <li key={path}>
        <label
          className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 ring-violet-300 transition ${disabled ? "cursor-not-allowed opacity-60" : `cursor-pointer ${HOVER_RING}`} ${
            on ? "border-violet-300 bg-violet-50" : "border-slate-200 bg-white"
          }`}
        >
          <input type="checkbox" checked={on} disabled={disabled} onChange={() => onToggle(path)} className={CHECK_CLS} style={CHECK_STYLE} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold text-slate-700">{label}</span>
            <span dir="ltr" className="block truncate text-start text-[10px] font-semibold text-slate-500">
              {path}
            </span>
          </span>
        </label>
      </li>
    );
  };
  return (
    <div className="space-y-2">
      <ul className={`grid gap-1.5 sm:grid-cols-2 ${invalid ? "rounded-xl ring-2 ring-rose-500/60" : ""}`}>
        {options.map((p) => row(p.path, labelOf(p)))}
      </ul>
      {extra.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-black text-slate-500">{t("صفحات تانية معاه دلوقتي (مش من صفحات الفريق ده)", "Other pages they have now (not this team's)")}</p>
          <ul className="grid gap-1.5 sm:grid-cols-2">{extra.map((p) => row(p, extraLabel(p)))}</ul>
        </div>
      )}
    </div>
  );
}

function EditDrawer({
  agent,
  pages,
  lines,
  isOwner,
  nameRepair,
  t,
  isAr,
  returnFocusTo,
  onClose,
  onSaved,
  onFailure,
  onUncertain,
}: {
  agent: TeamAgent;
  pages: PageOption[];
  lines: LineInfo[];
  isOwner: boolean;
  /** The last rename's copies on the customers are behind: the name is sent again so the server finishes them. */
  nameRepair: boolean;
  t: Translate;
  isAr: boolean;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
  onSaved: (res: UpdateAgentResponse, claimsChanged: boolean) => void;
  onFailure: (f: ApiFailure) => void;
  onUncertain: () => void;
}) {
  const name = agent.displayName;
  const ids = {
    name: useId(),
    team: useId(),
    role: useId(),
    brand: useId(),
    pages: useId(),
    ext: useId(),
    nameMsg: useId(),
    teamMsg: useId(),
    roleMsg: useId(),
    brandMsg: useId(),
    extMsg: useId(),
  };
  const [displayName, setDisplayName] = useState(agent.displayName);
  const [team, setTeam] = useState<TeamKey>(agent.team);
  const [role, setRole] = useState<AgentRole>(agent.role);
  const [brand, setBrand] = useState<PrimaryBrand | "">(agent.brand ?? "");
  const [paths, setPaths] = useState<string[]>(agent.allowedPaths);
  const [ext, setExt] = useState(agent.sipExtension ?? "");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  /** The server's refusal of one field (ApiError.field), shown under that field. */
  const [serverErr, setServerErr] = useState<ServerFieldError | null>(null);

  const teamLock = teamLockReason(agent, t);
  /** The shell sets this account's softphone extension / pages itself, so a change here would not take effect. */
  const extFixed = SHELL_FIXED_EXTENSION.has(agent.username);
  const pagesFixed = SHELL_FIXED_PAGES.has(agent.username);
  const teamPages = useMemo(() => pages.filter((p) => (p.teams ?? []).includes(team)), [pages, team]);
  const extra = useMemo(() => {
    const known = new Set(teamPages.map((p) => p.path));
    return [...agent.allowedPaths, ...paths].filter((p, i, all) => !known.has(p) && all.indexOf(p) === i);
  }, [teamPages, agent.allowedPaths, paths]);

  const changeTeam = (next: TeamKey) => {
    setTeam(next);
    // A new team gets that team's pages (the old team's pages rarely fit); going back restores theirs.
    if (!pagesFixed) setPaths(next === agent.team ? agent.allowedPaths : presetPaths(next, brand || null, pages));
  };
  const changeBrand = (next: PrimaryBrand | "") => {
    // Pages that were exactly the old brand's preset follow the brand; hand-picked pages stay.
    if (!pagesFixed && sameSet(paths, presetPaths(team, brand || null, pages))) setPaths(presetPaths(team, next || null, pages));
    setBrand(next);
  };
  const togglePath = (p: string) => setPaths((list) => (list.includes(p) ? list.filter((x) => x !== p) : [...list, p]));

  const changes: UpdateAgentRequest = { username: agent.username };
  const trimmedName = displayName.trim();
  // The same name is sent again while the last rename's copies are behind: the server then finishes them.
  if (trimmedName !== agent.displayName || nameRepair) changes.displayName = trimmedName;
  if (!teamLock && team !== agent.team && isEditableTeam(team)) changes.team = team;
  // Supervisor is owner-only (it opens manager-level views); a manager may only set "agent".
  if (role !== agent.role && (role === "agent" || (isOwner && role === "supervisor"))) changes.role = role;
  if ((brand || null) !== (agent.brand ?? null)) changes.brand = brand || null;
  if (!pagesFixed && !sameSet(paths, agent.allowedPaths)) changes.allowedPaths = orderPaths(paths, teamPages, agent.allowedPaths);
  const extValue = ext.trim();
  if (!extFixed && (extValue || null) !== (agent.sipExtension || null)) changes.sipExtension = extValue || null;
  const dirty = Object.keys(changes).length > 1;
  /** Only the name repair would be sent (nothing else changed). */
  const repairOnly = nameRepair && dirty && Object.keys(changes).length === 2 && changes.displayName === agent.displayName;
  const extChanged = changes.sipExtension !== undefined;
  /** What a field holds now, so a server error about it shows only while it still applies (null: not a field of this drawer). */
  const valueOf = (field: FieldKey): string | null => {
    switch (field) {
      case "name":
        return trimmedName;
      case "team":
        return team;
      case "role":
        return role;
      case "brand":
        return brand;
      case "pages":
        return [...paths].sort().join("\n");
      case "ext":
        return extValue;
      default:
        return null;
    }
  };
  const fieldIds: Partial<Record<FieldKey, string>> = { name: ids.name, team: ids.team, role: ids.role, brand: ids.brand, pages: ids.pages, ext: ids.ext };
  const serverText = (field: FieldKey) => (serverErr && serverErr.field === field && serverErr.value === valueOf(field) ? serverErr.text : null);
  const nameServer = serverText("name");
  const teamServer = serverText("team");
  const roleServer = serverText("role");
  const brandServer = serverText("brand");
  const pagesServer = serverText("pages");
  const extServer = serverText("ext");
  const nameErr = trimmedName.length < 2 ? t("اكتب الاسم (حرفين على الأقل).", "Enter a name (2+ characters).") : null;
  const extErr = changes.sipExtension && !/^\d{2,8}$/.test(changes.sipExtension) ? t("التحويلة أرقام بس، من 2 لـ 8.", "Digits only, 2 to 8.") : null;
  // Only a change of pages is checked: an agent whose list is already empty can still be renamed.
  const pagesErr =
    changes.allowedPaths !== undefined && paths.length === 0
      ? t("اختار صفحة واحدة على الأقل، من غيرها مش هيقدر يشتغل.", "Pick at least one page, or they can't work.")
      : null;
  const claimsChange = changes.team !== undefined || changes.role !== undefined || changes.brand !== undefined || changes.allowedPaths !== undefined;
  const linesNow = lines.filter((l) => agent.lines.includes(l.key));
  const leavesLines = changes.team !== undefined && !teamHasLines(changes.team) && linesNow.length > 0;
  const joinsLines = changes.team !== undefined && teamHasLines(changes.team) && !teamHasLines(agent.team);

  const save = async () => {
    setTried(true);
    if (!dirty || nameErr || extErr || pagesErr || busy) return;
    setBusy(true);
    setFailure(null);
    setServerErr(null);
    // A new extension may be created on the PBX first, which can take up to a minute and a half.
    const res = await callApi<UpdateAgentResponse>(API.agents, { method: "PATCH", body: changes }, extChanged ? 150000 : 30000);
    setBusy(false);
    if (res.ok === true) {
      onSaved(res.data, claimsChange);
      return;
    }
    const f = res.failure;
    setFailure(f);
    onFailure(f);
    // The field the server names; a team change refused because it would leave a line with nobody is about the team too.
    const field = fieldOf(f) ?? (f.error === "last_active_member" && changes.team !== undefined ? "team" : null);
    const mark = toFieldError(f, field, field ? valueOf(field) : null, t);
    setServerErr(mark);
    const markId = mark ? fieldIds[mark.field] : undefined;
    if (markId) focusField(markId);
    if (isUncertain(f)) onUncertain();
  };

  const roleHint = isOwner ? null : t(SUPERVISOR_OWNER_ONLY_AR, SUPERVISOR_OWNER_ONLY_EN);
  const extHint = extFixed
    ? t(
        "التحويلة دي متثبتة في كود السيستم للحساب ده، فتغييرها من هنا مش هيوصل للسوفت فون بتاعه على الكمبيوتر. لو لازم تتغير، كلّم IT.",
        "This account's extension is fixed in the system's own code, so a change here wouldn't reach their desktop softphone. If it must change, ask IT.",
      )
    : isOwner
      ? t(
          "لو كتبت رقم جديد مش موجود على السنترال هيتعمل عليه. سيبها فاضية لو مالوش تحويلة.",
          "A new number that isn't on the PBX yet is created there. Leave it empty if they have none.",
        )
      : t(
          "تقدر تسيبها زي ما هي، أو تكتب رقم جديد مش موجود على السنترال وهيتعمل عليه. ربط تحويلة موجودة على السنترال ومش مع حد بيعمله صاحب السيستم بس. سيبها فاضية لو مالوش تحويلة.",
          "Keep it, or type a new number that isn't on the PBX yet and it is created there. Binding an extension that already exists on the PBX is for the system owner only. Leave it empty if they have none.",
        );

  return (
    <Modal
      t={t}
      drawer
      title={t(`تعديل صلاحيات ${name}`, `Edit ${name}'s access`)}
      subtitle={
        <span className="flex flex-wrap items-center gap-x-2">
          <span dir="ltr">{agent.username}</span>
          <span aria-hidden>·</span>
          <span>{teamName(agent.team, t)}</span>
        </span>
      }
      icon={<DialogIcon icon={Pencil} />}
      onClose={onClose}
      canClose={!busy}
      returnFocusTo={returnFocusTo}
      footer={
        <>
          {!dirty && <span className="me-auto text-[11px] font-bold text-slate-400">{t("مفيش تعديلات لسه", "No changes yet")}</span>}
          <button type="button" onClick={onClose} disabled={busy} className={BTN_SECONDARY}>
            {t("إلغاء", "Cancel")}
          </button>
          <button type="button" onClick={() => void save()} disabled={!dirty || busy} className={BTN_PRIMARY}>
            {busy && <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" />}
            {busy
              ? extChanged
                ? t("بنحفظ ونجهّز التحويلة… ممكن ياخد دقيقة", "Saving and setting up the extension… up to a minute")
                : t("بنحفظ…", "Saving…")
              : repairOnly
                ? t("كمّل تحديث الاسم", "Finish the name update")
                : t("حفظ التعديلات", "Save changes")}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="space-y-1.5">
          <FieldLabel htmlFor={ids.name}>{t("الاسم", "Name")}</FieldLabel>
          <input
            id={ids.name}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            data-autofocus=""
            dir="auto"
            aria-invalid={(tried && nameErr) || nameServer ? true : undefined}
            aria-describedby={ids.nameMsg}
            className={(tried && nameErr) || nameServer ? INPUT_BAD : INPUT_CLS}
          />
          <FieldMessage
            id={ids.nameMsg}
            error={(tried ? nameErr : null) || nameServer}
            hint={t("الاسم ده اللي بيظهر على محادثات عملاءه.", "This name shows on their customers' conversations.")}
          />
          {nameRepair && (
            <Note tone="warn">
              {t(
                "آخر مرة اتغير اسمه، الاسم الجديد ماوصلش لكل محادثات عملاءه. دوس «كمّل تحديث الاسم» (أو احفظ أي تعديل) وهيكمّل.",
                "The last time their name changed, the new name didn't reach all their customers' conversations. Press “Finish the name update” (or save any change) to finish it.",
              )}
            </Note>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <FieldLabel htmlFor={ids.team}>{t("الفريق", "Team")}</FieldLabel>
            <select
              id={ids.team}
              value={team}
              disabled={Boolean(teamLock)}
              title={teamLock || undefined}
              onChange={(e) => changeTeam(e.target.value as TeamKey)}
              aria-describedby={ids.teamMsg}
              aria-invalid={teamServer ? true : undefined}
              className={teamServer ? INPUT_BAD : INPUT_CLS}
            >
              {EDITABLE_TEAMS.map((k) => (
                <option key={k} value={k}>
                  {teamName(k, t)}
                </option>
              ))}
              {!isEditableTeam(agent.team) && (
                <option value={agent.team} disabled>
                  {teamName(agent.team, t)}
                </option>
              )}
            </select>
          </div>
          <div className="space-y-1.5">
            {isOwner || agent.role !== "agent" ? (
              <>
                <FieldLabel htmlFor={ids.role}>{t("الدور", "Role")}</FieldLabel>
                <select
                  id={ids.role}
                  value={role}
                  onChange={(e) => setRole(e.target.value as AgentRole)}
                  aria-describedby={ids.roleMsg}
                  aria-invalid={roleServer ? true : undefined}
                  className={roleServer ? INPUT_BAD : INPUT_CLS}
                >
                  {!isOwner && agent.role !== "agent" && (
                    <option value={agent.role} disabled>
                      {`${roleName(agent.role, t)} (${t("الحالي", "current")})`}
                    </option>
                  )}
                  <option value="agent">{roleName("agent", t)}</option>
                  {isOwner && <option value="supervisor">{roleName("supervisor", t)}</option>}
                  {isOwner && agent.role === "manager" && (
                    <option value="manager" disabled>
                      {roleName("manager", t)}
                    </option>
                  )}
                </select>
              </>
            ) : (
              <>
                <span className="block text-xs font-black text-slate-600">{t("الدور", "Role")}</span>
                <ReadonlyValue id={ids.role} title={roleHint || undefined}>
                  {roleName("agent", t)}
                </ReadonlyValue>
              </>
            )}
          </div>
          <div className="space-y-1.5">
            <FieldLabel htmlFor={ids.brand}>{t("البراند الأساسي", "Primary brand")}</FieldLabel>
            <select
              id={ids.brand}
              value={brand}
              onChange={(e) => changeBrand(e.target.value as PrimaryBrand | "")}
              aria-describedby={ids.brandMsg}
              aria-invalid={brandServer ? true : undefined}
              className={brandServer ? INPUT_BAD : INPUT_CLS}
            >
              {BRANDS.map((b) => (
                <option key={b} value={b}>
                  {brandName(b, t)}
                </option>
              ))}
              <option value="">{t("من غير براند", "No brand")}</option>
            </select>
          </div>
        </div>
        <div className="space-y-1.5">
          <FieldMessage
            id={ids.teamMsg}
            error={teamServer}
            hint={
              teamLock ||
              (team === "birdie_support"
                ? t(`${SUPPORT_ROUTING_AR} (على أقل إيجنت عنده شغل)، ومش بيكون على خطوط.`, `${SUPPORT_ROUTING_EN} (the least-busy agent) and is never on lines.`)
                : t("الفريق بيحدد الصفحات وطريقة وصول العملاء ليه.", "The team sets the pages and how customers reach them."))
            }
          />
          <FieldMessage id={ids.roleMsg} error={roleServer} hint={roleHint} />
          {isOwner && role === "supervisor" && <Note tone="warn">{t(SUPERVISOR_UNLOCKS_AR, SUPERVISOR_UNLOCKS_EN)}</Note>}
          {leavesLines && (
            <Note tone="warn">
              {t(
                `الدعم مش بيستقبل من الخطوط، فأول ما تحفظ هيتشال من: ${linesNow.map((l) => lineLabel(l, true)).join("، ")}. لو هو آخر حد شغال على خط منهم، الحفظ هيترفض لحد ما تضيف حد تاني.`,
                `Support is never on lines, so saving removes them from: ${linesNow.map((l) => lineLabel(l, false)).join(", ")}. If they are the last active agent on one of them, saving is refused until you add someone else.`,
              )}
            </Note>
          )}
          {joinsLines && (
            <Note tone="info">
              {t("مش هيبقى على أي خط لحد ما تضيفه من عمود «بيستقبل من».", "They won't be on any line until you add them from the “Receives from” column.")}
            </Note>
          )}
          <FieldMessage
            id={ids.brandMsg}
            error={brandServer}
            hint={
              brand
                ? team === "call_center"
                  ? t("البراند بيحدد صفحة الكول سنتر والمنطقة.", "The brand sets the call-center page and region.")
                  : t("البراند بيحدد المنطقة.", "The brand sets the region.")
                : teamHasLines(team)
                  ? t("من غير براند مش هيستقبل ليدز الخطوط اللي بتوزع على البراند كله.", "Without a brand they get no leads from brand-wide lines.")
                  : null
            }
          />
        </div>

        <fieldset id={ids.pages} className="min-w-0 space-y-2">
          <legend className="text-xs font-black text-slate-600">{t(`الصفحات (${teamName(team, t)})`, `Pages (${teamName(team, t)})`)}</legend>
          {pagesFixed && (
            <Note tone="info">
              {t(
                "صفحات الحساب ده متثبتة في كود السيستم، فتغييرها من هنا مش هيشتغل. لو لازم تتغير، كلّم IT.",
                "This account's pages are fixed in the system's own code, so changing them here wouldn't take effect. If they must change, ask IT.",
              )}
            </Note>
          )}
          <PageChecklist
            options={teamPages}
            extra={extra}
            catalogue={pages}
            selected={paths}
            onToggle={togglePath}
            isAr={isAr}
            t={t}
            invalid={Boolean((tried && pagesErr) || pagesServer)}
            disabled={pagesFixed}
          />
          {(!pagesFixed || pagesServer) && (
            <FieldMessage
              error={(tried ? pagesErr : null) || pagesServer}
              hint={pagesFixed ? null : t("أول صفحة معلّم عليها هي اللي بتفتحله لما يدخل.", "They land on the first checked page.")}
            />
          )}
        </fieldset>

        <div className="space-y-1.5">
          <FieldLabel htmlFor={ids.ext}>{t("التحويلة", "Extension")}</FieldLabel>
          <input
            id={ids.ext}
            value={ext}
            onChange={(e) => setExt(e.target.value.replace(/[^\d]/g, ""))}
            disabled={extFixed}
            inputMode="numeric"
            dir="ltr"
            aria-invalid={(tried && extErr) || extServer ? true : undefined}
            aria-describedby={ids.extMsg}
            className={`${(tried && extErr) || extServer ? INPUT_BAD : INPUT_CLS} max-w-[180px] text-start tabular-nums`}
          />
          <FieldMessage id={ids.extMsg} error={(tried ? extErr : null) || extServer} hint={extHint} />
        </div>

        <div className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold leading-5 ${claimsChange ? "border-amber-500/30 bg-amber-500/10 text-slate-800" : "border-slate-200 bg-slate-50 text-slate-600"}`}>
          <Info aria-hidden className={`mt-0.5 h-4 w-4 shrink-0 ${claimsChange ? "text-amber-600" : "text-slate-400"}`} />
          <span>
            {t(
              "تغيير الفريق أو الدور أو البراند أو الصفحات بيشتغل لما يدخل تاني. بنحاول نطلّعه من الجلسات المفتوحة عشان يحصل على طول، وهنقولك لو ده محصلش.",
              "Team, role, brand or page changes apply at their next sign-in. We try to sign them out of open sessions so it happens at once, and tell you if that didn't work.",
            )}
          </span>
        </div>
        {/* A refusal of one field is shown under that field instead. */}
        {failure && !serverErr && <Note tone="error">{failureText(failure, t, true)}</Note>}
      </div>
    </Modal>
  );
}

function CreateDrawer({
  pages,
  lines,
  fixedLines,
  allAgents,
  isOwner,
  t,
  isAr,
  returnFocusTo,
  onClose,
  onAnother,
  onCreated,
  onFailure,
  onUncertain,
  onResetPassword,
  pushToast,
}: {
  pages: PageOption[];
  lines: LineInfo[];
  fixedLines: LineInfo[];
  allAgents: TeamAgent[];
  isOwner: boolean;
  t: Translate;
  isAr: boolean;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
  onAnother: () => void;
  onCreated: (res: CreateAgentResponse) => void;
  onFailure: (f: ApiFailure) => void;
  /** Reloads the list after an answer that may have hidden a success. */
  onUncertain: () => Promise<unknown>;
  onResetPassword: (username: string) => void;
  pushToast: PushToast;
}) {
  const ids = {
    name: useId(),
    email: useId(),
    team: useId(),
    brand: useId(),
    role: useId(),
    ext: useId(),
    pbx: useId(),
    pw: useId(),
    lines: useId(),
    pages: useId(),
    nameMsg: useId(),
    emailMsg: useId(),
    teamMsg: useId(),
    roleMsg: useId(),
    brandMsg: useId(),
    extMsg: useId(),
    pwMsg: useId(),
  };
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [emailBlurred, setEmailBlurred] = useState(false);
  const [team, setTeam] = useState<EditableTeam>("call_center");
  const [brand, setBrand] = useState<PrimaryBrand>(() => usualBrand("call_center", allAgents));
  const [brandTouched, setBrandTouched] = useState(false);
  const [role, setRole] = useState<"agent" | "supervisor">("agent");
  const [selLines, setSelLines] = useState<string[]>(() => defaultLinesFor("call_center", usualBrand("call_center", allAgents), lines, allAgents));
  const [linesTouched, setLinesTouched] = useState(false);
  const [paths, setPaths] = useState<string[]>(() => presetPaths("call_center", usualBrand("call_center", allAgents), pages));
  const [pathsTouched, setPathsTouched] = useState(false);
  const [ext, setExt] = useState("");
  const [createPbx, setCreatePbx] = useState(true);
  const [suggesting, setSuggesting] = useState(false);
  const [password, setPassword] = useState(() => generatePassword());
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  /** The server's refusal of one field (ApiError.field), shown under that field. */
  const [serverErr, setServerErr] = useState<ServerFieldError | null>(null);
  /** After an answer that may hide a success: whose account to look for, and whether the failure explained itself. */
  const [uncertain, setUncertain] = useState<{ username: string; checking: boolean; opaque: boolean } | null>(null);
  const [result, setResult] = useState<{ res: CreateAgentResponse; askedExt: string | null } | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const madeRef = useRef<HTMLDivElement>(null);
  useFocusOnStep(doneRef, result);

  const teamPages = useMemo(() => pages.filter((p) => (p.teams ?? []).includes(team)), [pages, team]);
  const canLines = teamHasLines(team);
  const emailValue = email.trim();
  const username = deriveUsername(emailValue);
  const existing = username ? allAgents.find((a) => a.username === username) : undefined;
  const reserved = Boolean(username && !existing && RESERVED_USERNAMES.has(username));
  const extValue = ext.trim();
  const extOwner = extValue ? allAgents.find((a) => a.sipExtension === extValue) : undefined;
  const pw = password.trim();
  // A manager's new extension must be one the PBX does not have yet, so it is always created there.
  const pbxForced = !isOwner;
  const willCreatePbx = Boolean(extValue) && (pbxForced || createPbx);
  /** The account that turned up after an answer got lost. */
  const madeAgent = uncertain ? allAgents.find((a) => a.username === uncertain.username) : undefined;
  useFocusOnStep(madeRef, madeAgent?.username);

  /** What a field holds now (as it is sent), so a server error about it shows only while it still applies (null: not a field of this form). */
  const valueOf = (field: FieldKey): string | null => {
    switch (field) {
      case "name":
        return fullName.trim();
      case "email":
        return emailValue;
      case "team":
        return team;
      case "brand":
        return brand;
      case "role":
        return isOwner ? role : "agent";
      case "lines":
        return canLines ? [...selLines].sort().join(",") : "";
      case "pages":
        return [...paths].sort().join("\n");
      case "ext":
        return extValue;
      case "pw":
        return pw;
      default:
        return null;
    }
  };
  const fieldIds: Partial<Record<FieldKey, string>> = {
    name: ids.name,
    email: ids.email,
    team: ids.team,
    brand: ids.brand,
    role: ids.role,
    lines: ids.lines,
    pages: ids.pages,
    ext: ids.ext,
    pw: ids.pw,
  };
  const serverText = (field: FieldKey) => (serverErr && serverErr.field === field && serverErr.value === valueOf(field) ? serverErr.text : null);
  /** A definite refusal (4xx) of a value still in the form: sending it again would be refused again. */
  const serverBlocks = Boolean(serverErr && serverErr.blocking && serverText(serverErr.field));
  const nameErr = fullName.trim().length < 2 ? t("اكتب الاسم بالكامل.", "Enter the full name.") : null;
  const emailErr = !isEmail(emailValue)
    ? t("اكتب إيميل صحيح.", "Enter a valid email.")
    : !isOwner && !COMPANY_EMAIL.test(emailValue.toLowerCase())
      ? t("الإيميل لازم يكون جيميل الشركة، زي megatrust1234@gmail.com", "Use the company Gmail, e.g. megatrust1234@gmail.com")
      : !username
        ? t(
            "مش قادرين نطلع اسم دخول من الإيميل ده — لازم يكون فيه أرقام زي megatrust1234@gmail.com.",
            "Can't make a username from this email — it needs digits, like megatrust1234@gmail.com.",
          )
        : existing
          ? t(`فيه حساب بالاسم ده بالفعل: ${existing.displayName}.`, `An agent with this username already exists: ${existing.displayName}.`)
          : reserved
            ? t(`اسم الدخول ${username} محجوز لحساب تاني في السيستم — استخدم جيميل تاني.`, `The username ${username} is reserved for another system account — use another Gmail.`)
            : null;
  const extErr =
    extValue && !/^\d{2,6}$/.test(extValue)
      ? t("التحويلة أرقام بس، من 2 لـ 6.", "Digits only, 2 to 6.")
      : extOwner
        ? t(`التحويلة دي مع ${extOwner.displayName} دلوقتي — اختار رقم تاني.`, `This extension belongs to ${extOwner.displayName} — pick another.`)
        : null;
  const pwErr = pw && pw.length < MIN_PASSWORD ? t(`الباسورد ${MIN_PASSWORD} حروف على الأقل.`, `At least ${MIN_PASSWORD} characters.`) : null;
  const pagesErr = paths.length === 0 ? t("اختار صفحة واحدة على الأقل.", "Pick at least one page.") : null;
  const hasErrors = Boolean(nameErr || emailErr || extErr || pwErr || pagesErr || serverBlocks);
  // What each field shows: its own check once it matters, else the server's refusal of the same value.
  const nameShown = (tried ? nameErr : null) || serverText("name");
  const emailShown = (emailErr && (tried || emailBlurred || Boolean(existing) || reserved) ? emailErr : null) || serverText("email");
  const extShown = (extErr && (tried || extOwner) ? extErr : null) || serverText("ext");
  const pwShown = (pwErr && tried ? pwErr : null) || serverText("pw");
  const pagesShown = (tried ? pagesErr : null) || serverText("pages");
  const teamServer = serverText("team");
  const brandServer = serverText("brand");
  const roleServer = serverText("role");
  const linesServer = serverText("lines");

  const changeTeam = (next: EditableTeam) => {
    const b = brandTouched ? brand : usualBrand(next, allAgents);
    setTeam(next);
    if (!brandTouched) setBrand(b);
    if (!linesTouched) setSelLines(defaultLinesFor(next, b, lines, allAgents));
    // Another team's pages rarely fit, so a team change starts from that team's preset.
    setPaths(presetPaths(next, b, pages));
    setPathsTouched(false);
  };
  const changeBrand = (b: PrimaryBrand) => {
    setBrand(b);
    setBrandTouched(true);
    if (!linesTouched) setSelLines(defaultLinesFor(team, b, lines, allAgents));
    if (!pathsTouched) setPaths(presetPaths(team, b, pages));
  };

  const suggest = async () => {
    setSuggesting(true);
    const res = await callApi<NextExtensionResponse>(API.nextExtension, { method: "GET" }, 30000);
    setSuggesting(false);
    if (res.ok === true && res.data.extension) {
      setExt(String(res.data.extension));
      setCreatePbx(true);
    } else if (res.ok === true) {
      pushToast("info", t("السنترال مارجّعش تحويلة فاضية", "The PBX returned no free extension"), t("اكتبها بإيدك أو سيبها فاضية.", "Type one in or leave it empty."));
    } else if (!isSignedOut(res.failure)) {
      pushToast("err", t("ماقدرناش نجيب تحويلة فاضية", "Couldn't get a free extension"), failureText(res.failure, t));
    }
  };

  const recheck = async () => {
    setUncertain((u) => (u ? { ...u, checking: true } : u));
    try {
      await onUncertain();
    } finally {
      setUncertain((u) => (u ? { ...u, checking: false } : u));
    }
  };

  const submit = async () => {
    setTried(true);
    if (hasErrors || busy) return;
    const lineKeys = new Set(lines.map((l) => l.key));
    const body: CreateAgentRequest = {
      fullName: fullName.trim(),
      email: emailValue,
      team,
      role: isOwner ? role : "agent",
      brand,
      lines: canLines ? selLines.filter((k) => lineKeys.has(k)) : [],
      allowedPaths: orderPaths(paths, teamPages, []),
      sipExtension: extValue || null,
      createPbxExtension: willCreatePbx,
      ...(pw ? { password: pw } : {}),
    };
    setBusy(true);
    setFailure(null);
    setServerErr(null);
    setUncertain(null);
    const res = await callApi<CreateAgentResponse>(API.agents, { method: "POST", body }, 150000);
    setBusy(false);
    if (res.ok === true) {
      setPassword("");
      setResult({ res: res.data, askedExt: extValue || null });
      onCreated(res.data);
      return;
    }
    const f = res.failure;
    setFailure(f);
    onFailure(f);
    // The field the server names is marked with its message under it (values as they were sent).
    const field = fieldOf(f);
    const mark = toFieldError(f, field, field ? valueOf(field) : null, t);
    setServerErr(mark);
    const markId = mark ? fieldIds[mark.field] : undefined;
    if (markId) focusField(markId);
    if (isUncertain(f)) {
      // The account may have been made although the answer got lost (a proxy timeout while the
      // PBX script runs) or a later step failed: reload, and if the row is there say so and offer
      // a fresh password.
      setUncertain({ username, checking: true, opaque: isOpaque(f) });
      try {
        await onUncertain();
      } finally {
        setUncertain((u) => (u ? { ...u, checking: false } : u));
      }
    }
  };

  if (result) {
    const created = result.res.agent;
    const credentials = result.res.credentials;
    const pbx = pbxSentence(result.res.pbx, result.askedExt, created?.sipExtension || null, t);
    const createdLines = lines.filter((l) => (created?.lines ?? []).includes(l.key));
    const warnings = warningsOf(result.res, isAr);
    return (
      <Modal
        t={t}
        drawer
        title={t("إيجنت جديد", "New agent")}
        subtitle={teamName(created?.team || team, t)}
        icon={<DialogIcon icon={UserPlus} tone="good" />}
        onClose={onClose}
        returnFocusTo={returnFocusTo}
        footer={
          <>
            <button
              type="button"
              onClick={() => void copyText(`${t("اسم الدخول", "Username")}: ${credentials.username}\n${t("الباسورد", "Password")}: ${credentials.password}`)}
              className={BTN_SECONDARY}
            >
              <Copy aria-hidden className="h-4 w-4" />
              {t("انسخ الاتنين", "Copy both")}
            </button>
            <button type="button" onClick={onAnother} className={BTN_SECONDARY}>
              <UserPlus aria-hidden className="h-4 w-4" />
              {t("إضافة إيجنت تاني", "Add another agent")}
            </button>
            <button type="button" onClick={onClose} className={BTN_PRIMARY} data-autofocus="">
              {t("تم", "Done")}
            </button>
          </>
        }
      >
        <div ref={doneRef} tabIndex={-1} className="space-y-3 rounded-xl outline-none ring-violet-300 focus-visible:ring-2">
          <Note tone="ok">
            <span className="block text-sm font-black text-slate-800">
              {t(`اتعمل حساب ${created?.displayName || credentials.username}`, `${created?.displayName || credentials.username}'s account is ready`)}
            </span>
            {t("يقدر يدخل دلوقتي باسم الدخول والباسورد دول.", "They can sign in now with these details.")}
          </Note>
          <CredentialRow label={t("اسم الدخول", "Username")} value={credentials.username} copyLabel={t("انسخ اسم الدخول", "Copy username")} />
          <CredentialRow label={t("الباسورد", "Password")} value={credentials.password} copyLabel={t("انسخ الباسورد", "Copy password")} />
          <p className="text-[11px] font-semibold leading-5 text-slate-400">
            {t("الباسورد بيظهر هنا مرة واحدة بس — انسخه وابعتهوله.", "The password is shown only once — copy it and send it to them.")}
          </p>
          <Note tone={pbx.tone}>{pbx.text}</Note>
          <div className="space-y-1.5">
            <p className="text-[11px] font-black text-slate-500">{t("بيستقبل ليدز من", "Receives leads from")}</p>
            {!teamHasLines(created?.team || team) ? (
              <p className="text-xs font-semibold text-slate-500">{t(`${SUPPORT_ROUTING_AR}.`, `${SUPPORT_ROUTING_EN}.`)}</p>
            ) : createdLines.length ? (
              <div className="flex flex-wrap gap-1.5">
                {createdLines.map((l) => (
                  <span key={l.key} className="inline-flex h-7 items-center gap-1 rounded-full bg-violet-100 px-2.5 text-[11px] font-bold text-violet-700">
                    <Check aria-hidden className="h-3 w-3" />
                    {lineLabel(l, isAr)}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs font-semibold text-slate-500">{t("مش على أي خط.", "No lines.")}</p>
            )}
          </div>
          {warnings.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-black text-slate-500">{t("خلي بالك", "Heads-up")}</p>
              {warnings.map((w, i) => (
                <Note key={i} tone="warn">
                  {w}
                </Note>
              ))}
            </div>
          )}
          {result.res.reusedEmployee && (
            <Note tone="info">
              {t(
                "الشخص ده كان متسجل في الموظفين بنفس الإيميل، فاستخدمنا نفس حسابه وغيّرنا الباسورد للجديد.",
                "This person was already an employee with this email, so their login was reused with the new password.",
              )}
            </Note>
          )}
        </div>
      </Modal>
    );
  }

  if (madeAgent) {
    return (
      <Modal
        t={t}
        drawer
        title={t("إيجنت جديد", "New agent")}
        subtitle={teamName(madeAgent.team, t)}
        icon={<DialogIcon icon={UserPlus} tone="good" />}
        onClose={onClose}
        returnFocusTo={returnFocusTo}
        footer={
          <>
            <button type="button" onClick={onClose} className={BTN_SECONDARY}>
              {t("تم", "Done")}
            </button>
            {madeAgent.caps.password && (
              <button type="button" onClick={() => onResetPassword(madeAgent.username)} className={BTN_PRIMARY} data-autofocus="">
                <KeyRound aria-hidden className="h-4 w-4" />
                {t("اعمله باسورد جديد", "Set a new password")}
              </button>
            )}
          </>
        }
      >
        <div ref={madeRef} tabIndex={-1} className="space-y-3 rounded-xl outline-none ring-violet-300 focus-visible:ring-2">
          <Note tone="warn">
            <span className="block text-sm font-black text-slate-800">
              {t(`حساب ${madeAgent.displayName} اتعمل، بس الرد ضاع في السكة`, `${madeAgent.displayName}'s account was made, but the answer got lost`)}
            </span>
            {t(
              "مش متأكدين الباسورد اتحط صح، فاعمله باسورد جديد دلوقتي من الزرار تحت وابعتهوله. وبص على خطوطه وتحويلته في الجدول.",
              "We can't be sure the password was set, so set a new one now with the button below and send it to them. Also check their lines and extension in the table.",
            )}
          </Note>
          <CredentialRow label={t("اسم الدخول", "Username")} value={madeAgent.username} copyLabel={t("انسخ اسم الدخول", "Copy username")} />
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      t={t}
      drawer
      title={t("إيجنت جديد", "New agent")}
      subtitle={teamName(team, t)}
      icon={<DialogIcon icon={UserPlus} />}
      onClose={onClose}
      canClose={!busy}
      returnFocusTo={returnFocusTo}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={BTN_SECONDARY}>
            {t("إلغاء", "Cancel")}
          </button>
          <button type="button" onClick={() => void submit()} disabled={busy || Boolean(uncertain?.checking)} className={BTN_PRIMARY}>
            {busy ? <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" /> : <UserPlus aria-hidden className="h-4 w-4" />}
            {busy
              ? willCreatePbx
                ? t("بنعمل الحساب والتحويلة… ممكن ياخد دقيقة", "Creating the account and extension… up to a minute")
                : t("بنعمل الحساب…", "Creating…")
              : t("إنشاء الإيجنت", "Create agent")}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="space-y-1.5">
          <FieldLabel htmlFor={ids.name}>{t("الاسم بالكامل", "Full name")}</FieldLabel>
          <input
            id={ids.name}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            data-autofocus=""
            dir="auto"
            autoComplete="off"
            aria-invalid={nameShown ? true : undefined}
            aria-describedby={ids.nameMsg}
            className={nameShown ? INPUT_BAD : INPUT_CLS}
          />
          <FieldMessage id={ids.nameMsg} error={nameShown} />
        </div>

        <div className="space-y-1.5">
          <FieldLabel htmlFor={ids.email}>{t("الجيميل", "Gmail")}</FieldLabel>
          <input
            id={ids.email}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onBlur={() => setEmailBlurred(Boolean(email.trim()))}
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            placeholder="megatrust1234@gmail.com"
            aria-invalid={emailShown ? true : undefined}
            aria-describedby={ids.emailMsg}
            className={`${emailShown ? INPUT_BAD : INPUT_CLS} text-start`}
          />
          <FieldMessage
            id={ids.emailMsg}
            error={emailShown}
            hint={
              username ? (
                <span>
                  {t("اسم الدخول هيبقى", "The username will be")}{" "}
                  <b dir="ltr" className="font-mono font-black text-slate-700">
                    {username}
                  </b>
                </span>
              ) : isOwner ? (
                t("اسم الدخول بيطلع من الأرقام اللي في الإيميل.", "The username comes from the digits in the email.")
              ) : (
                t("جيميل الشركة، زي megatrust1234@gmail.com — واسم الدخول بيطلع من الأرقام اللي فيه.", "The company Gmail, e.g. megatrust1234@gmail.com — the username comes from its digits.")
              )
            }
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <FieldLabel htmlFor={ids.team}>{t("الفريق", "Team")}</FieldLabel>
            <select
              id={ids.team}
              value={team}
              onChange={(e) => {
                const v = e.target.value;
                if (isEditableTeam(v)) changeTeam(v);
              }}
              aria-describedby={ids.teamMsg}
              aria-invalid={teamServer ? true : undefined}
              className={teamServer ? INPUT_BAD : INPUT_CLS}
            >
              {EDITABLE_TEAMS.map((k) => (
                <option key={k} value={k}>
                  {teamName(k, t)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <FieldLabel htmlFor={ids.brand}>{t("البراند الأساسي", "Primary brand")}</FieldLabel>
            <select
              id={ids.brand}
              value={brand}
              onChange={(e) => changeBrand(e.target.value as PrimaryBrand)}
              aria-describedby={ids.brandMsg}
              aria-invalid={brandServer ? true : undefined}
              className={brandServer ? INPUT_BAD : INPUT_CLS}
            >
              {BRANDS.map((b) => (
                <option key={b} value={b}>
                  {brandName(b, t)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            {isOwner ? (
              <>
                <FieldLabel htmlFor={ids.role}>{t("الدور", "Role")}</FieldLabel>
                <select
                  id={ids.role}
                  value={role}
                  onChange={(e) => setRole(e.target.value === "supervisor" ? "supervisor" : "agent")}
                  aria-describedby={ids.roleMsg}
                  aria-invalid={roleServer ? true : undefined}
                  className={roleServer ? INPUT_BAD : INPUT_CLS}
                >
                  <option value="agent">{roleName("agent", t)}</option>
                  <option value="supervisor">{roleName("supervisor", t)}</option>
                </select>
              </>
            ) : (
              <>
                <span className="block text-xs font-black text-slate-600">{t("الدور", "Role")}</span>
                <ReadonlyValue id={ids.role} title={t(SUPERVISOR_OWNER_ONLY_AR, SUPERVISOR_OWNER_ONLY_EN)}>
                  {roleName("agent", t)}
                </ReadonlyValue>
              </>
            )}
          </div>
        </div>
        <div className="space-y-1.5">
          <FieldMessage
            id={ids.teamMsg}
            error={teamServer}
            hint={
              team === "birdie_support"
                ? t(`${SUPPORT_ROUTING_AR} (على أقل إيجنت عنده شغل)، ومش بيكون على خطوط.`, `${SUPPORT_ROUTING_EN} (the least-busy agent) and is never on lines.`)
                : t("الفريق بيحدد الصفحات وطريقة وصول العملاء ليه.", "The team sets the pages and how customers reach them.")
            }
          />
          <FieldMessage id={ids.brandMsg} error={brandServer} />
          <FieldMessage id={ids.roleMsg} error={roleServer} hint={isOwner ? null : t(SUPERVISOR_OWNER_ONLY_AR, SUPERVISOR_OWNER_ONLY_EN)} />
          {isOwner && role === "supervisor" && <Note tone="warn">{t(SUPERVISOR_UNLOCKS_AR, SUPERVISOR_UNLOCKS_EN)}</Note>}
        </div>

        <fieldset id={ids.lines} className="min-w-0 space-y-2">
          <legend className="text-xs font-black text-slate-600">{t("بيستقبل ليدز من", "Receives leads from")}</legend>
          {!canLines ? (
            <Note tone="info">
              {t(`${SUPPORT_ROUTING_AR} (على أقل إيجنت عنده شغل)، فمفيش خطوط تتعلّم.`, `${SUPPORT_ROUTING_EN} (the least-busy agent), so there are no lines to pick.`)}
            </Note>
          ) : lines.length ? (
            <div className={`flex flex-wrap gap-1.5 ${linesServer ? "rounded-xl p-1 ring-2 ring-rose-500/60" : ""}`}>
              {lines.map((l) => {
                const on = selLines.includes(l.key);
                const note = lineNote(l, isAr);
                return (
                  <button
                    key={l.key}
                    type="button"
                    aria-pressed={on}
                    title={note || undefined}
                    onClick={() => {
                      setLinesTouched(true);
                      setSelLines((s) => (on ? s.filter((k) => k !== l.key) : [...s, l.key]));
                    }}
                    className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-bold transition ${FOCUS_RING} ${
                      on ? "bg-violet-600 text-white" : `border border-slate-200 bg-white text-slate-500 ${HOVER_RING}`
                    }`}
                  >
                    {on && <Check aria-hidden className="h-3.5 w-3.5" />}
                    {lineLabel(l, isAr)}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-xs font-semibold text-slate-400">{t("مفيش خطوط تتعدل دلوقتي.", "No editable lines right now.")}</p>
          )}
          {(canLines || linesServer) && (
            <FieldMessage
              error={linesServer}
              hint={
                <span className="block space-y-0.5">
                  <span className="block">
                    {linesTouched
                      ? t("بيستقبل ليدز جديدة من الخطوط المعلّم عليها بس.", "They get new leads only from the checked lines.")
                      : t(
                          "معلّم على الخطوط اللي عليها زمايله من نفس الفريق والبراند. بيستقبل ليدز جديدة من الخطوط المعلّم عليها بس.",
                          "Pre-checked: the lines their teammates of the same team and brand are on. They get new leads only from the checked lines.",
                        )}
                  </span>
                  {fixedLines.map((l) => {
                    const note = lineNote(l, isAr);
                    return note ? (
                      <span key={l.key} className="block">
                        {lineLabel(l, isAr)}: {note}
                      </span>
                    ) : null;
                  })}
                </span>
              }
            />
          )}
        </fieldset>

        <fieldset id={ids.pages} className="min-w-0 space-y-2">
          <legend className="text-xs font-black text-slate-600">{t(`الصفحات (${teamName(team, t)})`, `Pages (${teamName(team, t)})`)}</legend>
          <PageChecklist
            options={teamPages}
            extra={[]}
            selected={paths}
            onToggle={(p) => {
              setPathsTouched(true);
              setPaths((list) => (list.includes(p) ? list.filter((x) => x !== p) : [...list, p]));
            }}
            isAr={isAr}
            t={t}
            invalid={Boolean(pagesShown)}
          />
          <FieldMessage error={pagesShown} hint={t("متظبطة على الفريق والبراند، وتقدر تغيّرها.", "Set from the team and brand; you can change them.")} />
        </fieldset>

        <div className="space-y-1.5">
          <FieldLabel htmlFor={ids.ext}>{t("التحويلة", "Extension")}</FieldLabel>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id={ids.ext}
              value={ext}
              onChange={(e) => setExt(e.target.value.replace(/[^\d]/g, ""))}
              inputMode="numeric"
              dir="ltr"
              placeholder={t("اختياري", "Optional")}
              aria-invalid={extShown ? true : undefined}
              aria-describedby={ids.extMsg}
              className={`${extShown ? INPUT_BAD : INPUT_CLS} max-w-[160px] text-start tabular-nums`}
            />
            <button type="button" onClick={() => void suggest()} disabled={suggesting} className={BTN_SECONDARY}>
              {suggesting ? <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" /> : <WandSparkles aria-hidden className="h-4 w-4" />}
              {suggesting ? t("بندوّر…", "Looking…") : t("اقتراح تحويلة فاضية", "Suggest a free extension")}
            </button>
          </div>
          <FieldMessage
            id={ids.extMsg}
            error={extShown}
            hint={
              pbxForced
                ? t(
                    "التحويلة الجديدة بتتعمل على السنترال على طول. لو الرقم موجود عليه من قبل مش هيتسجل له.",
                    "A new extension is always created on the PBX. A number that already exists there isn't saved for them.",
                  )
                : undefined
            }
          />
          <label
            htmlFor={ids.pbx}
            className={`mt-1 flex items-center gap-2.5 text-sm font-bold ${extValue && !pbxForced ? "cursor-pointer text-slate-700" : "cursor-not-allowed text-slate-400"}`}
          >
            <input
              id={ids.pbx}
              type="checkbox"
              checked={willCreatePbx}
              disabled={!extValue || pbxForced}
              onChange={(e) => setCreatePbx(e.target.checked)}
              className={CHECK_CLS}
              style={CHECK_STYLE}
            />
            {t("إنشاء التحويلة على السنترال", "Create the extension on the PBX")}
          </label>
        </div>

        <div className="space-y-1.5">
          <FieldLabel htmlFor={ids.pw}>{t("الباسورد", "Password")}</FieldLabel>
          <div className="flex items-center gap-2">
            <input
              id={ids.pw}
              type={showPw ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              spellCheck={false}
              dir="ltr"
              aria-invalid={pwShown ? true : undefined}
              aria-describedby={ids.pwMsg}
              className={`${pwShown ? INPUT_BAD : INPUT_CLS} font-mono`}
            />
            <button
              type="button"
              onClick={() => setShowPw((s) => !s)}
              aria-label={showPw ? t("إخفاء الباسورد", "Hide password") : t("إظهار الباسورد", "Show password")}
              aria-pressed={showPw}
              title={showPw ? t("إخفاء", "Hide") : t("إظهار", "Show")}
              className={BTN_ICON}
            >
              {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setPassword(generatePassword());
                setShowPw(true);
              }}
              aria-label={t("توليد باسورد جديد", "Generate a new password")}
              title={t("توليد", "Generate")}
              className={BTN_ICON}
            >
              <WandSparkles className="h-4 w-4" />
            </button>
          </div>
          <FieldMessage
            id={ids.pwMsg}
            error={pwShown}
            hint={
              pw
                ? t(`اتولّد لوحده، وتقدر تغيّره (${MIN_PASSWORD} حروف على الأقل).`, `Generated for you; you can change it (${MIN_PASSWORD}+ characters).`)
                : t("لو سيبته فاضي هنعمل واحد من 12 حرف.", "Leave it empty and a 12-character one is made.")
            }
          />
        </div>

        {tried && hasErrors && (
          <p role="alert" className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
            <CircleAlert aria-hidden className="h-4 w-4 text-rose-600" />
            {t("فيه حاجات محتاجة تتظبط فوق.", "Some fields above need fixing.")}
          </p>
        )}
        {uncertain && (uncertain.checking || uncertain.opaque) ? (
          <Note tone="warn">
            <span className="block">
              {uncertain.checking
                ? t("الرد ماوصلش كامل. بنشوف لو الحساب اتعمل…", "The answer didn't come back in full. Checking whether the account was made…")
                : t(
                    "الرد ماوصلش ومش لاقيين الحساب لسه. ممكن يكون لسه بيتعمل: استنى دقيقة ودوس «اتأكد تاني» قبل ما تعيد الإنشاء.",
                    "The answer didn't arrive and the account isn't in the list yet. It may still be in progress: wait a minute and press “Check again” before creating it again.",
                  )}
            </span>
            {failure && <span className="mt-1 block text-slate-500">{failureText(failure, t, true)}</span>}
            {!uncertain.checking && (
              <button type="button" onClick={() => void recheck()} className={`${BTN_SMALL} mt-2`}>
                <RefreshCw aria-hidden className="h-3.5 w-3.5" />
                {t("اتأكد تاني", "Check again")}
              </button>
            )}
          </Note>
        ) : (
          // A refusal of one field is shown under that field instead.
          failure && !serverErr && <Note tone="error">{failureText(failure, t, true)}</Note>
        )}
      </div>
    </Modal>
  );
}

function PausedPicker({
  agents,
  t,
  returnFocusTo,
  onClose,
  onPick,
}: {
  agents: TeamAgent[];
  t: Translate;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
  onPick: (username: string) => void;
}) {
  return (
    <Modal
      t={t}
      title={t("وزّع عملاء الإيجنتس الموقوفين", "Reassign suspended agents' customers")}
      subtitle={t("اختار الإيجنت اللي عايز توزّع عملاءه", "Pick whose customers to reassign")}
      icon={<DialogIcon icon={ArrowRightLeft} />}
      onClose={onClose}
      returnFocusTo={returnFocusTo}
      footer={
        <button type="button" onClick={onClose} className={BTN_SECONDARY}>
          {t("قفل", "Close")}
        </button>
      }
    >
      <ul className="space-y-2">
        {agents.map((a, i) => (
          <li key={a.username} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3">
            <Avatar name={a.displayName} muted />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-sm font-bold text-slate-800">{a.displayName}</span>
                <Badge cls={NEUTRAL_BADGE}>{teamName(a.team, t)}</Badge>
              </p>
              <p className="text-[11px] font-semibold text-slate-500">
                {t(`معاه ${customersAr(a.stats.owned)}`, `Has ${enCount(a.stats.owned, "customer")}`)}
                {a.stats.hot > 0 && ` · ${fmtInt(a.stats.hot)} ${t("هوت", "hot")}`}
                {a.stats.onLoan > 0 && ` · ${fmtInt(a.stats.onLoan)} ${t("مع الدعم", "with support")}`}
              </p>
            </div>
            <button type="button" onClick={() => onPick(a.username)} className={BTN_SMALL} data-autofocus={i === 0 ? "" : undefined}>
              <ArrowRightLeft aria-hidden className="h-3.5 w-3.5" />
              {t("وزّع", "Reassign")}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/* ------------------------------- component -------------------------------- */
export function TeamAgentsManager() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t: Translate = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);
  const timeLocale = isAr ? "ar-EG-u-nu-latn" : "en-GB";

  const [data, setData] = useState<TeamListResponse | null>(null);
  const [loading, setLoading] = useState(true); // the first load starts on mount
  const [loadFailure, setLoadFailure] = useState<ApiFailure | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [query, setQuery] = useState("");
  const [teamFilter, setTeamFilter] = useState<TeamFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [brandFilter, setBrandFilter] = useState<BrandFilter>("all");
  const [sort, setSort] = useState<SortState>({ key: "name", dir: "asc" });
  const [pendingLines, setPendingLines] = useState<Record<string, boolean>>({});
  const pendingRef = useRef<Record<string, boolean>>({});
  /** Agents whose restore stopped part-way in this session (now active): their menu says "finish" instead of "give back". */
  const [openRestores, setOpenRestores] = useState<Record<string, true>>({});
  /** Agents whose last rename did not reach all their customers (the server asked for the same name again), kept in this browser. */
  const [nameRepairs, setNameRepairs] = useState<Record<string, number>>({});
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);
  const [menu, setMenu] = useState<MenuState>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const ownPasswordRef = useRef<HTMLInputElement>(null);
  /** Where focus goes back to when a menu or dialog closes. */
  const triggerRef = useRef<HTMLElement | null>(null);
  const loadSeq = useRef(0);
  const searchId = useId();
  const brandFilterId = useId();
  const hostTheme = useHostTheme(rootRef);
  const layerHost = useMemo<LayerHost | null>(
    () => (hostTheme.mounted ? { theme: hostTheme.theme, dir: isAr ? "rtl" : "ltr" } : null),
    [hostTheme.mounted, hostTheme.theme, isAr],
  );

  useEffect(() => {
    setNameRepairs(readNameRepairs());
  }, []);

  const markNameRepair = useCallback((username: string, pending: boolean) => {
    setNameRepairs((map) => {
      if (Boolean(map[username]) === pending) return map;
      const next = { ...map };
      if (pending) next[username] = Date.now();
      else delete next[username];
      writeNameRepairs(next);
      return next;
    });
  }, []);

  const dismissToast = useCallback((id: number) => setToasts((list) => list.filter((x) => x.id !== id)), []);
  const pushToast = useCallback<PushToast>(
    (tone, title, detail) => {
      const id = ++toastSeq.current;
      const lines = detail === undefined ? [] : (Array.isArray(detail) ? detail : [detail]).filter((s) => typeof s === "string" && s.trim().length > 0);
      setToasts((list) => [...list.slice(-3), { id, tone, title, detail: lines }]);
      window.setTimeout(() => dismissToast(id), tone === "warn" ? 15000 : tone === "err" ? 9000 : 6500);
    },
    [dismissToast],
  );

  // Any call that answers 401 means the session is over (a password or access change signed this
  // login out everywhere, or it is no longer signed in): say so once, then go to the sign-in page.
  const signedOutRef = useRef(false);
  const latest = useRef({ t, pushToast });
  latest.current = { t, pushToast };
  useEffect(() => {
    const onSignedOut = (f: ApiFailure) => {
      if (signedOutRef.current) return;
      signedOutRef.current = true;
      const { t: tt, pushToast: toast } = latest.current;
      setMenu(null);
      toast(
        "warn",
        tt("الجلسة خلصت — هنوديك لصفحة الدخول", "Your session has ended — taking you to the sign-in page"),
        f.messageAr || f.messageEn ? failureText(f, tt) : tt("سجّل دخول تاني عشان تكمّل.", "Sign in again to continue."),
      );
      // Not cancelled if this pane closes meanwhile: the session is over either way.
      window.setTimeout(() => window.location.assign(SIGNED_OUT_URL), SIGNED_OUT_DELAY_MS);
    };
    sessionEndListeners.add(onSignedOut);
    return () => {
      sessionEndListeners.delete(onSignedOut);
    };
  }, []);

  /** `silent` = a refresh after an action: the table stays on screen and only the numbers change. */
  const load = useCallback(async (silent = false): Promise<TeamListResponse | null> => {
    const id = ++loadSeq.current;
    if (!silent) setLoading(true);
    const res = await callApi<TeamListResponse>(API.list, { method: "GET" }, 30000);
    if (id !== loadSeq.current) return null;
    setLoading(false);
    if (res.ok === true) {
      const next = normalizeList(res.data, pendingRef.current);
      setData(next);
      setLoadFailure(null);
      setUpdatedAt(new Date());
      return next;
    }
    setLoadFailure(res.failure);
    return null;
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const patchAgent = useCallback((username: string, fn: (a: TeamAgent) => TeamAgent) => {
    setData((d) => (d ? { ...d, agents: d.agents.map((a) => (a.username === username ? fn(a) : a)) } : d));
  }, []);

  const setPending = useCallback((key: string, value: boolean | null) => {
    const next = { ...pendingRef.current };
    if (value === null) delete next[key];
    else next[key] = value;
    pendingRef.current = next;
    setPendingLines(next);
  }, []);

  /** A write refused because the manager's own password must change first shows the banner at once. */
  const markOwnPassword = useCallback((f: ApiFailure) => {
    if (f.error !== "own_password_required") return;
    setData((d) => (d && !d.actor.isOwner ? { ...d, actor: { ...d.actor, mustChangeOwnPassword: true } } : d));
  }, []);

  /** A preview refusal is always shown as a toast (the owner tries the page before it is deployed). */
  const onWriteFailure = useCallback(
    (f: ApiFailure) => {
      markOwnPassword(f);
      if (isPreviewFailure(f)) pushToast("err", t(PREVIEW_AR, PREVIEW_EN));
    },
    [markOwnPassword, pushToast, t],
  );

  const toggleLine = useCallback(
    async (agent: TeamAgent, line: LineInfo) => {
      const key = `${agent.username}|${line.key}`;
      if (key in pendingRef.current) return;
      const on = !agent.lines.includes(line.key);
      const flip = (a: TeamAgent, value: boolean) => ({ ...a, lines: value ? addOnce(a.lines, line.key) : a.lines.filter((k) => k !== line.key) });
      setPending(key, on);
      patchAgent(agent.username, (a) => flip(a, on));
      const body: SetLineRequest = { username: agent.username, line: line.key, on };
      const res = await callApi<SetLineResponse>(API.lines, { method: "POST", body }, 20000);
      setPending(key, null);
      if (res.ok === true) {
        const serverLines = Array.isArray(res.data.lines) ? res.data.lines.map(String) : null;
        patchAgent(agent.username, (a) => withPending(serverLines ? { ...a, lines: serverLines } : a, pendingRef.current));
        return;
      }
      markOwnPassword(res.failure);
      if (isSignedOut(res.failure)) {
        // Refused before anything changed; the page is already on its way to the sign-in page.
        patchAgent(agent.username, (a) => flip(a, !on));
        return;
      }
      const label = lineLabel(line, isAr);
      if (isOpaque(res.failure)) {
        // No answer to go by: the list itself says whether the change went through.
        pushToast("info", t(`مش متأكدين اتغيّر ${label} ولا لأ`, `Not sure whether ${label} changed`), failureText(res.failure, t, true));
        void load(true);
        return;
      }
      patchAgent(agent.username, (a) => flip(a, !on));
      pushToast(
        "err",
        on ? t(`ماقدرناش نضيف ${agent.displayName} على ${label}`, `Couldn't add ${agent.displayName} to ${label}`) : t(`ماقدرناش نشيل ${agent.displayName} من ${label}`, `Couldn't remove ${agent.displayName} from ${label}`),
        failureText(res.failure, t, true),
      );
      if (isUncertain(res.failure)) void load(true);
    },
    [isAr, load, markOwnPassword, patchAgent, pushToast, setPending, t],
  );

  /* ---------------------------- derived lists ---------------------------- */
  const agents = useMemo(() => data?.agents ?? [], [data]);
  /** The server says which agents have an open suspension batch to give back (an older one doesn't). */
  const restoreFlags = useMemo(() => hasRestoreFlags(agents), [agents]);
  const isOwner = data?.actor.isOwner === true;
  const mustChangeOwnPassword = Boolean(data && !isOwner && data.actor.mustChangeOwnPassword === true);
  /** Why every save is off right now (the manager's own password must change first), or null. */
  const writeLock = mustChangeOwnPassword ? t("غيّر الباسورد بتاعك الأول (الشريط اللي فوق)", "Change your own password first (the banner at the top)") : null;
  const editableLines = useMemo(() => (data?.lines ?? []).filter((l) => l.editable), [data]);
  const fixedLines = useMemo(() => (data?.lines ?? []).filter((l) => !l.editable), [data]);
  const overall = useMemo(
    () => ({ all: agents.length, active: agents.filter((a) => a.status === "active").length, paused: agents.filter((a) => a.status === "paused").length }),
    [agents],
  );
  const teamCounts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const k of TEAM_ORDER) out[k] = 0;
    for (const a of agents) out[a.team] = (out[a.team] ?? 0) + 1;
    return out;
  }, [agents]);
  const inTeam = useMemo(() => agents.filter((a) => teamFilter === "all" || a.team === teamFilter), [agents, teamFilter]);
  const counts = useMemo(
    () => ({
      all: inTeam.length,
      active: inTeam.filter((a) => a.status === "active").length,
      paused: inTeam.filter((a) => a.status === "paused").length,
    }),
    [inTeam],
  );
  const brandOptions = useMemo(() => {
    const opts: { value: BrandFilter; count: number }[] = BRANDS.map((b) => ({ value: b as BrandFilter, count: inTeam.filter((a) => a.brand === b).length })).filter(
      (o) => o.count > 0,
    );
    const none = inTeam.filter((a) => !a.brand).length;
    if (none > 0) opts.push({ value: "none", count: none });
    return opts;
  }, [inTeam]);
  const customersWithPaused = data?.totals.customersWithPaused ?? 0;
  const pausedMovable = useMemo(
    () =>
      agents
        .filter((a) => a.status === "paused" && a.caps.suspend && (a.stats.owned > 0 || a.stats.onLoan > 0))
        .sort((a, b) => b.stats.owned - a.stats.owned),
    [agents],
  );
  const visible = useMemo(() => {
    const q = normalizeSearch(query);
    const rows = inTeam.filter(
      (a) =>
        (statusFilter === "all" || a.status === statusFilter) &&
        (brandFilter === "all" || (brandFilter === "none" ? !a.brand : a.brand === brandFilter)) &&
        (!q || normalizeSearch(`${a.displayName} ${a.username} ${a.sipExtension ?? ""} ${a.email ?? ""}`).includes(q)),
    );
    return sortAgents(rows, sort, isAr);
  }, [inTeam, query, statusFilter, brandFilter, sort, isAr]);
  const showsSupport = teamFilter === "all" || teamFilter === "birdie_support";

  useEffect(() => {
    if (brandFilter !== "all" && !brandOptions.some((o) => o.value === brandFilter)) setBrandFilter("all");
  }, [brandFilter, brandOptions]);

  const onSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" ? "asc" : "desc" }));

  /* --------------------------- menu and dialogs -------------------------- */
  const openDialog = useCallback((d: Exclude<DialogState, null>, trigger?: HTMLElement | null) => {
    if (trigger) triggerRef.current = trigger;
    setMenu(null);
    setDialogKey((k) => k + 1);
    setDialog(d);
  }, []);
  const closeDialog = useCallback(() => setDialog(null), []);

  const focusOwnPassword = useCallback(() => {
    requestAnimationFrame(() => {
      const el = ownPasswordRef.current;
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.focus({ preventScroll: true });
    });
  }, []);

  const menuItems = (a: TeamAgent): MenuItem[] => {
    const items: MenuItem[] = [];
    const trigger = triggerRef.current;
    const any = a.caps.access || a.caps.password || a.caps.suspend;
    if (writeLock && (any || a.special === "self")) {
      items.push({
        key: "own-password",
        label: t("غيّر باسوردك الأول عشان تعدّل", "Change your password first to make changes"),
        icon: KeyRound,
        run: () => {
          setMenu(null);
          focusOwnPassword();
        },
      });
      return items;
    }
    if (a.caps.access) items.push({ key: "edit", label: t("تعديل الصلاحيات", "Edit access"), icon: Pencil, run: () => openDialog({ kind: "edit", username: a.username }, trigger) });
    if (a.caps.password)
      items.push({ key: "password", label: t("تغيير الباسورد", "Change password"), icon: KeyRound, run: () => openDialog({ kind: "password", username: a.username }, trigger) });
    if (a.caps.suspend && a.status === "active")
      items.push({
        key: "suspend",
        label: t("إيقاف الحساب", "Suspend account"),
        icon: CirclePause,
        tone: "danger",
        run: () => openDialog({ kind: "suspend", username: a.username, moveOnly: false }, trigger),
      });
    if (a.caps.suspend && a.status === "paused")
      items.push({ key: "activate", label: t("تفعيل الحساب", "Activate account"), icon: CirclePlay, tone: "good", run: () => openDialog({ kind: "activate", username: a.username }, trigger) });
    // The server marks the agents whose last suspension still has customers or hand-backs to give
    // back (TeamAgent.openRestore: a restore cut short, or an activation made elsewhere). An older
    // server sends no such mark: then every active agent who can hold customers gets the entry and
    // the dialog's check decides.
    if (a.caps.suspend && a.status === "active" && !a.special && (!restoreFlags || a.openRestore === true))
      items.push({
        key: "restore",
        label: openRestores[a.username] ? t("كمّل رجوع عملاءه", "Finish giving customers back") : t("رجّعله عملاء آخر إيقاف", "Give back last suspension's customers"),
        icon: CirclePlay,
        tone: "good",
        run: () => openDialog({ kind: "activate", username: a.username }, trigger),
      });
    if (a.caps.suspend && a.status === "paused" && (a.stats.owned > 0 || a.stats.onLoan > 0))
      items.push({
        key: "move",
        label: t("نقل العملاء", "Move customers"),
        icon: ArrowRightLeft,
        run: () => openDialog({ kind: "suspend", username: a.username, moveOnly: true }, trigger),
      });
    return items;
  };

  const openMenu = (agent: TeamAgent, btn: HTMLElement) => {
    if (menu?.username === agent.username) {
      setMenu(null);
      return;
    }
    const wrap = wrapRef.current;
    if (!wrap) return;
    const r = btn.getBoundingClientRect();
    const w = wrap.getBoundingClientRect();
    const box = rootRef.current?.getBoundingClientRect();
    const width = 240;
    const raw = isAr ? r.left - w.left : r.right - w.left - width;
    const left = Math.max(8, Math.min(raw, w.width - width - 8));
    // Open upwards when the scroll box (not just the window) has no room below the button.
    const viewTop = Math.max(0, box?.top ?? 0);
    const viewBottom = Math.min(window.innerHeight, box?.bottom ?? window.innerHeight);
    const height = Math.max(1, menuItems(agent).length) * 40 + 24;
    const below = viewBottom - r.bottom;
    const above = r.top - viewTop;
    triggerRef.current = btn;
    setMenu(
      below < height && above > below
        ? { username: agent.username, left, bottom: w.bottom - r.top + 6 }
        : { username: agent.username, left, top: r.bottom - w.top + 6 },
    );
  };

  useEffect(() => {
    if (!menu) return;
    // preventScroll: moving focus must never scroll the page box, whose scroll closes the menu.
    const raf = requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    });
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setMenu(null);
        triggerRef.current?.focus();
      }
    };
    const onResize = () => setMenu(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [menu]);

  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => items[(n + items.length) % items.length].focus({ preventScroll: true });
    if (e.key === "ArrowDown") {
      e.preventDefault();
      go(i + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      go(i - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      go(0);
    } else if (e.key === "End") {
      e.preventDefault();
      go(items.length - 1);
    } else if (e.key === "Tab") {
      setMenu(null);
    }
  };

  // A dialog whose agent left the list (e.g. after a refresh) closes instead of acting on stale data.
  const dialogAgent = dialog && "username" in dialog ? (agents.find((a) => a.username === dialog.username) ?? null) : null;
  useEffect(() => {
    if (dialog && "username" in dialog && data && !dialogAgent) setDialog(null);
  }, [dialog, data, dialogAgent]);

  const onSuspended = (agent: TeamAgent, res: SuspendDone, moveOnly: boolean) => {
    setDialog(null);
    const p = res.plan;
    const n = p.perRecipient.length;
    const moved = num(res.moved);
    const title =
      moveOnly || p.alreadyPaused
        ? t(`اتنقل عملاء ${agent.displayName}`, `${agent.displayName}'s customers were moved`)
        : t(`اتوقف حساب ${agent.displayName}`, `${agent.displayName} is suspended`);
    const parts: string[] = [];
    if (p.mode === "spread" && (moved > 0 || p.total > 0))
      parts.push(t(`${customersAr(moved)} ${moved === 1 ? "اتنقل" : "اتوزعوا"} على ${agentsAr(n)}`, `${enCount(moved, "customer")} spread over ${enCount(n, "agent")}`));
    else if (p.mode === "move" && (moved > 0 || p.total > 0)) {
      const to = p.perRecipient[0]?.displayName || "";
      parts.push(t(`${customersAr(moved)} ${moved === 1 ? "راح" : "راحوا"} لـ ${to}`, `${enCount(moved, "customer")} moved to ${to}`));
    } else if (p.mode === "keep" && p.total > 0) parts.push(t("العملاء فضلوا باسمه", "Customers stayed in their name"));
    const late = num(res.lateMoved);
    if (late > 0)
      parts.push(t(`${customersAr(late)} وصلوا له وهو بيتوقف واتنقلوا كمان`, `${enCount(late, "customer")} reached them while it ran and were moved too`));
    const loans = num(res.loansRepointed);
    if (loans > 0)
      parts.push(
        t(`${customersAr(loans)} مع الدعم هيرجعوا للإيجنتس الجداد بدل ما يرجعوله`, `${enCount(loans, "customer")} with support will go back to the new agents instead of them`),
      );
    if (num(res.pushRemoved) > 0)
      parts.push(t(`الإشعارات وقفت على ${devicesAr(num(res.pushRemoved))}`, `notifications stopped on ${enCount(num(res.pushRemoved), "device")}`));
    if (res.batchId) parts.push(t(`رقم العملية ${res.batchId}`, `batch ${res.batchId}`));
    pushToast("ok", title, parts);
    const heads: string[] = [];
    const skipped = num(res.skipped);
    if (skipped > 0)
      heads.push(t(`${customersAr(skipped)} فضلوا باسمه لأن مينفعش ينتقلوا بأمان`, `${enCount(skipped, "customer")} stayed in their name because they couldn't be moved safely`));
    const logFailures = num(res.logFailures);
    if (logFailures > 0)
      heads.push(
        t(
          `${fmtInt(logFailures)} نقلة ماتسجلتش في سجل التحويلات (النقل نفسه تم)`,
          `${fmtInt(logFailures)} moves weren't written to the transfer log (the moves themselves went through)`,
        ),
      );
    heads.push(...warningsOf(res, isAr));
    if (heads.length) pushToast("warn", t("خلي بالك", "Heads-up"), heads);
    void load(true);
  };

  const onActivated = (agent: TeamAgent, res: ActivateDone) => {
    setDialog(null);
    setOpenRestores((s) => {
      if (!s[agent.username]) return s;
      const next = { ...s };
      delete next[agent.username];
      return next;
    });
    const restored = num(res.restored);
    // Customers on loan to support whose hand-back now points at the agent again.
    const loans = num(res.loansRestored);
    const loansText = (lead: boolean) =>
      t(
        `${lead ? "" : "و"}${customersAr(loans)} مع الدعم ${loans === 1 ? "هيرجعله" : "هيرجعوله"} لما الدعم يخلص`,
        `${enCount(loans, "customer")} with support will come back to them when support is done`,
      );
    if (agent.status === "active") {
      // Only the customers were given back (the account was already active).
      pushToast(
        restored > 0 || loans > 0 ? "ok" : "info",
        restored > 0
          ? t(`${customersAr(restored)} ${restored === 1 ? "رجع" : "رجعوا"} لـ ${agent.displayName}`, `${enCount(restored, "customer")} went back to ${agent.displayName}`)
          : loans > 0
            ? t(
                `${customersAr(loans)} مع الدعم ${loans === 1 ? "هيرجع" : "هيرجعوا"} لـ ${agent.displayName} لما الدعم يخلص`,
                `${enCount(loans, "customer")} with support will go back to ${agent.displayName} when support is done`,
              )
            : t(`مفيش عملاء رجعوا لـ ${agent.displayName}`, `No customers went back to ${agent.displayName}`),
        restored > 0 && loans > 0 ? loansText(false) : undefined,
      );
    } else {
      pushToast(
        "ok",
        t(`اتفعّل حساب ${agent.displayName}`, `${agent.displayName} is active again`),
        [restored > 0 ? t(`ورجعله ${customersAr(restored)}`, `${enCount(restored, "customer")} given back`) : "", loans > 0 ? loansText(restored === 0) : ""],
      );
    }
    const heads = warningsOf(res, isAr);
    if (heads.length) pushToast("warn", t("خلي بالك", "Heads-up"), heads);
    void load(true);
  };

  const onSaved = (agent: TeamAgent, res: UpdateAgentResponse, claimsChanged: boolean) => {
    setDialog(null);
    if (res.agent) patchAgent(agent.username, () => withPending(normalizeAgent(res.agent), pendingRef.current));
    const name = res.agent?.displayName || agent.displayName;
    // While a repair is pending every save from the drawer sends the name, so an answer without
    // the "same name again" advice means the customers' copies are up to date now.
    const repairWanted = asksSameNameSave(res);
    const repaired = Boolean(nameRepairs[agent.username]) && !repairWanted;
    markNameRepair(agent.username, repairWanted);
    const detail = [
      res.signedOut === true
        ? t("اتطلّع من الجلسات المفتوحة، فالصلاحيات الجديدة بتشتغل أول ما يدخل تاني.", "They were signed out, so the new access applies as soon as they sign in again.")
        : claimsChanged
          ? t(
              "الجلسات المفتوحة لسه شغالة بالصلاحيات القديمة — التغيير هيشتغل لما يدخل تاني.",
              "Open sessions still run with the old access — the change applies at their next sign-in.",
            )
          : "",
      repaired ? t("واسمه اتحدّث على كل محادثات عملاءه.", "Their name is now up to date on all their customers' conversations.") : "",
    ];
    pushToast(res.signedOut === true || !claimsChanged ? "ok" : "info", t(`اتحفظت صلاحيات ${name}`, `${name}'s access was saved`), detail);
    const heads = warningsOf(res, isAr);
    if (heads.length) pushToast("warn", t("خلي بالك", "Heads-up"), heads);
    void load(true);
  };

  const uncertain = useCallback(() => {
    void load(true);
  }, [load]);

  const menuAgent = menu ? (agents.find((a) => a.username === menu.username) ?? null) : null;

  const actionsButton = (a: TeamAgent) => (
    <button
      type="button"
      aria-haspopup="menu"
      aria-expanded={menu?.username === a.username}
      aria-label={t(`إجراءات ${a.displayName}`, `Actions for ${a.displayName}`)}
      title={t("إجراءات", "Actions")}
      onClick={(e) => openMenu(a, e.currentTarget)}
      className={BTN_ICON}
    >
      <EllipsisVertical className="h-4 w-4" />
    </button>
  );

  /* -------------------------------- render ------------------------------- */
  const filtersOn = query !== "" || teamFilter !== "all" || statusFilter !== "all" || brandFilter !== "all";
  const empty = (
    <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
      <Users aria-hidden className="h-8 w-8 text-slate-300" />
      <p className="text-sm font-bold text-slate-500">
        {agents.length ? t("مفيش إيجنتس بالفلتر ده.", "No agents match these filters.") : t("مفيش إيجنتس لسه.", "No agents yet.")}
      </p>
      {agents.length > 0 && filtersOn && (
        <button
          type="button"
          onClick={() => {
            setQuery("");
            setTeamFilter("all");
            setStatusFilter("all");
            setBrandFilter("all");
          }}
          className={BTN_SMALL}
        >
          {t("امسح الفلاتر", "Clear filters")}
        </button>
      )}
    </div>
  );

  const page = (
    <div
      ref={rootRef}
      className="h-full overflow-y-auto"
      style={{ background: "var(--mc-canvas, #f8fafc)" }}
      dir={isAr ? "rtl" : "ltr"}
      onScroll={() => {
        if (menu) setMenu(null);
      }}
    >
      <div ref={wrapRef} className="relative space-y-4 p-4 lg:p-6">
        {/* 1. Title, counts, refresh and the primary action */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
              <Users aria-hidden className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-black leading-tight text-slate-900 lg:text-xl">{t("الإيجنتس", "Agents")}</h2>
              {data && (
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs font-bold text-slate-500">
                  <span className="tabular-nums">{t(agentsAr(overall.all), enCount(overall.all, "agent"))}</span>
                  <span aria-hidden>·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {t(`${fmtInt(overall.active)} شغالين`, `${fmtInt(overall.active)} active`)}
                  </span>
                  <span aria-hidden>·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                    {t(`${fmtInt(overall.paused)} موقوفين`, `${fmtInt(overall.paused)} suspended`)}
                  </span>
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {updatedAt && (
              <span className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-[11px] font-bold text-slate-500">
                {t("آخر تحديث", "Updated")}
                <span className="tabular-nums">{updatedAt.toLocaleTimeString(timeLocale, { hour: "2-digit", minute: "2-digit" })}</span>
              </span>
            )}
            <button type="button" onClick={() => void load()} disabled={loading} aria-label={t("تحديث", "Refresh")} title={t("تحديث", "Refresh")} className={BTN_ICON}>
              <RefreshCw aria-hidden className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={(e) => openDialog({ kind: "create" }, e.currentTarget)}
              disabled={!data || Boolean(writeLock)}
              title={writeLock || undefined}
              className={BTN_PRIMARY}
            >
              <UserPlus aria-hidden className="h-4 w-4" />
              {t("إيجنت جديد", "New agent")}
            </button>
          </div>
        </header>

        {/* 2. The manager's own password, when it still blocks every save */}
        {mustChangeOwnPassword && <OwnPasswordBanner t={t} inputRef={ownPasswordRef} onChanged={() => void load(true)} pushToast={pushToast} />}

        {/* 3. Filters */}
        <section aria-label={t("الفلاتر", "Filters")} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
          <Segmented<TeamFilter>
            label={t("الفريق", "Team")}
            value={teamFilter}
            onChange={setTeamFilter}
            options={[
              { value: "all", label: t("الكل", "All"), count: agents.length },
              ...TEAM_ORDER.map((k) => ({ value: k as TeamFilter, label: teamName(k, t), count: teamCounts[k] ?? 0 })),
            ]}
          />
          <Segmented<StatusFilter>
            label={t("الحالة", "Status")}
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: "all", label: t("الكل", "All"), count: counts.all },
              { value: "active", label: t("شغالين", "Active"), count: counts.active, dot: "#10b981" },
              { value: "paused", label: t("موقوفين", "Suspended"), count: counts.paused, dot: "#f43f5e" },
            ]}
          />
          {brandOptions.length > 1 && (
            <>
              <label htmlFor={brandFilterId} className="sr-only">
                {t("البراند", "Brand")}
              </label>
              <select
                id={brandFilterId}
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value as BrandFilter)}
                className={SELECT_COMPACT}
              >
                <option value="all">{t("كل البراندات", "All brands")}</option>
                {brandOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {`${o.value === "none" ? t("من غير براند", "No brand") : brandName(o.value as PrimaryBrand, t)} (${fmtInt(o.count)})`}
                  </option>
                ))}
              </select>
            </>
          )}
          <div className="relative min-w-[200px] flex-1">
            <label htmlFor={searchId} className="sr-only">
              {t("بحث بالاسم أو اسم الدخول", "Search by name or username")}
            </label>
            <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("بحث بالاسم أو اسم الدخول…", "Search by name or username…")}
              dir="auto"
              className={`${INPUT_CLS} ps-9`}
            />
          </div>
          <select
            value={`${sort.key}:${sort.dir}`}
            onChange={(e) => {
              const [key, dir] = e.target.value.split(":") as [SortKey, "asc" | "desc"];
              setSort({ key, dir });
            }}
            aria-label={t("ترتيب", "Sort")}
            className={`${SELECT_COMPACT} md:hidden`}
          >
            <option value="name:asc">{t("الاسم (أ ← ي)", "Name (A → Z)")}</option>
            <option value="name:desc">{t("الاسم (ي ← أ)", "Name (Z → A)")}</option>
            <option value="owned:desc">{t("العملاء (الأكتر الأول)", "Customers (most first)")}</option>
            <option value="owned:asc">{t("العملاء (الأقل الأول)", "Customers (fewest first)")}</option>
            <option value="new7d:desc">{t("آخر 7 أيام (الأكتر الأول)", "Last 7 days (most first)")}</option>
            <option value="new7d:asc">{t("آخر 7 أيام (الأقل الأول)", "Last 7 days (fewest first)")}</option>
          </select>
        </section>

        {/* 4. Customers nobody is answering (over every team) */}
        {customersWithPaused > 0 && (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
            <TriangleAlert aria-hidden className="h-5 w-5 shrink-0 text-amber-600" />
            <p className="min-w-0 flex-1 text-sm font-bold leading-6 text-slate-800">
              {t(
                `${customersAr(customersWithPaused)} مع إيجنتس موقوفين — محدش بيرد عليهم`,
                `${enCount(customersWithPaused, "customer")} sit with suspended agents — nobody is answering them`,
              )}
            </p>
            {pausedMovable.length > 0 && (
              <button
                type="button"
                onClick={(e) =>
                  pausedMovable.length === 1
                    ? openDialog({ kind: "suspend", username: pausedMovable[0].username, moveOnly: true }, e.currentTarget)
                    : openDialog({ kind: "pickPaused" }, e.currentTarget)
                }
                disabled={Boolean(writeLock)}
                title={writeLock || undefined}
                className={BTN_PRIMARY}
              >
                <ArrowRightLeft aria-hidden className="h-4 w-4" />
                {t("وزّعهم", "Reassign them")}
              </button>
            )}
          </div>
        )}

        {/* 5. Load state (a 401 is already said once, on the way to the sign-in page) */}
        {loadFailure && data && !isSignedOut(loadFailure) && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5">
            <CircleAlert aria-hidden className="h-4 w-4 shrink-0 text-rose-600" />
            <p className="min-w-0 flex-1 text-xs font-bold leading-5 text-slate-800">
              {t("التحديث فشل، والقايمة دي من آخر مرة اتحملت.", "The refresh failed; this list is from the last successful load.")}{" "}
              <span className="font-semibold text-slate-600">{failureText(loadFailure, t)}</span>
            </p>
            <button type="button" onClick={() => void load()} className={BTN_SMALL}>
              <RefreshCw aria-hidden className="h-3.5 w-3.5" />
              {t("جرّب تاني", "Try again")}
            </button>
          </div>
        )}
        {!data && loading && (
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" aria-busy="true">
            <p className="flex items-center gap-2 text-sm font-bold text-slate-400">
              <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" />
              {t("بنحمّل الإيجنتس…", "Loading agents…")}
            </p>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        )}
        {!data && !loading && loadFailure && (
          <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-10 text-center">
            <CircleAlert aria-hidden className="h-8 w-8 text-rose-600" />
            <p className="text-sm font-black text-slate-800">{t("ماقدرناش نحمّل الإيجنتس", "Couldn't load the agents")}</p>
            <p className="max-w-md text-xs font-semibold leading-5 text-slate-600">{failureText(loadFailure, t)}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button type="button" onClick={() => void load()} className={BTN_SECONDARY}>
                <RefreshCw aria-hidden className="h-4 w-4" />
                {t("جرّب تاني", "Try again")}
              </button>
              {loadFailure.status === 401 && (
                <a href={SIGNED_OUT_URL} className={BTN_PRIMARY}>
                  {t("سجّل دخول", "Sign in")}
                </a>
              )}
            </div>
          </div>
        )}

        {/* 6. The agents */}
        {data && (
          <section className={`min-w-0 rounded-2xl border border-slate-200 bg-white shadow-sm transition-opacity ${loading ? "opacity-70" : ""}`} aria-busy={loading}>
            <div className="flex flex-wrap items-start justify-between gap-2 px-4 pb-3 pt-4">
              <h3 className="flex items-center gap-2 text-sm font-black text-slate-800">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700">
                  <Users aria-hidden className="h-4 w-4" />
                </span>
                {teamFilter === "all" ? t("قايمة الإيجنتس", "Agent list") : teamName(teamFilter, t)}
                <span className="text-[11px] font-bold tabular-nums text-slate-500">{fmtInt(visible.length)}</span>
              </h3>
              <div className="max-w-xl space-y-0.5 text-[11px] font-semibold leading-5 text-slate-400">
                <p className="flex items-start gap-1.5">
                  <Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    {t(
                      "«بيستقبل من» = الخطوط اللي بتبعتله ليدز جديدة. دوس على الخط عشان تضيفه أو تشيله، والتغيير بيشتغل على طول.",
                      "“Receives from” = the lines that send them new leads. Click a line to add or remove it; it applies at once.",
                    )}
                  </span>
                </p>
                {showsSupport && (
                  <p className="ps-5">
                    {t(`${SUPPORT_ROUTING_AR} (على أقل إيجنت عنده شغل)، فإيجنتس الدعم مالهمش خطوط.`, `${SUPPORT_ROUTING_EN} (the least-busy agent), so support agents have no lines.`)}
                  </p>
                )}
                {fixedLines.map((l) => {
                  const note = lineNote(l, isAr);
                  return note ? (
                    <p key={l.key} className="ps-5">
                      {lineLabel(l, isAr)}: {note}
                    </p>
                  ) : null;
                })}
              </div>
            </div>

            {/* Table from md up */}
            <div
              className="hidden overflow-x-auto md:block"
              onScroll={() => {
                if (menu) setMenu(null);
              }}
            >
              <table className="w-full min-w-[920px] text-sm">
                <caption className="sr-only">{t("قايمة الإيجنتس", "Agent list")}</caption>
                <thead>
                  <tr className="border-y border-slate-100 bg-slate-50 text-[11px] font-black text-slate-500">
                    <SortTh k="name" label={t("الإيجنت", "Agent")} sort={sort} onSort={onSort} align="start" />
                    <th scope="col" className="px-3 py-2 text-start">
                      {t("الحالة", "Status")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start">
                      {t("البراند الأساسي", "Primary brand")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start">
                      {t("بيستقبل من", "Receives from")}
                    </th>
                    <SortTh k="owned" label={t("العملاء", "Customers")} sort={sort} onSort={onSort} />
                    <SortTh k="new7d" label={t("آخر 7 أيام", "Last 7 days")} sort={sort} onSort={onSort} />
                    <th scope="col" className="px-3 py-2 text-center">
                      {t("التحويلة", "Extension")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-end">
                      {t("إجراءات", "Actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.length === 0 && (
                    <tr>
                      <td colSpan={8}>{empty}</td>
                    </tr>
                  )}
                  {visible.map((a) => (
                    <tr key={a.username} className="border-b border-slate-100 last:border-0">
                      <td className="px-3 py-2.5">
                        <AgentIdentity agent={a} t={t} />
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusPill status={a.status} t={t} />
                      </td>
                      <td className="px-3 py-2.5">
                        <BrandTag brand={a.brand} t={t} />
                      </td>
                      <td className="px-3 py-2.5">
                        <LineChips
                          agent={a}
                          lines={editableLines}
                          pending={pendingLines}
                          isAr={isAr}
                          t={t}
                          lockReason={writeLock}
                          onToggle={(ag, l) => void toggleLine(ag, l)}
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <CustomersCell agent={a} t={t} />
                      </td>
                      <td className="px-3 py-2.5 text-center text-sm font-black tabular-nums text-slate-700">{fmtInt(a.stats.new7d)}</td>
                      <td className="px-3 py-2.5 text-center">
                        <span dir="ltr" className="text-sm font-bold tabular-nums text-slate-600">
                          {a.sipExtension || "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-end">{actionsButton(a)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Cards below md */}
            <ul className="space-y-2 px-3 pb-3 md:hidden">
              {visible.length === 0 && <li>{empty}</li>}
              {visible.map((a) => (
                <li key={a.username} className="rounded-2xl border border-slate-200 bg-white p-3">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <AgentIdentity agent={a} t={t} />
                    </div>
                    <StatusPill status={a.status} t={t} />
                    {actionsButton(a)}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="text-[10px] font-black text-slate-500">{t("العملاء", "Customers")}</p>
                      <CustomersCell agent={a} t={t} compact />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-black text-slate-500">{t("آخر 7 أيام", "Last 7 days")}</p>
                      <p className="text-sm font-black tabular-nums text-slate-800">{fmtInt(a.stats.new7d)}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-black text-slate-500">{t("البراند الأساسي", "Primary brand")}</p>
                      <BrandTag brand={a.brand} t={t} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-black text-slate-500">{t("التحويلة", "Extension")}</p>
                      <p dir="ltr" className="text-start text-sm font-bold tabular-nums text-slate-600">
                        {a.sipExtension || "—"}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5">
                    <p className="mb-1 text-[10px] font-black text-slate-500">{t("بيستقبل من", "Receives from")}</p>
                    <LineChips
                      agent={a}
                      lines={editableLines}
                      pending={pendingLines}
                      isAr={isAr}
                      t={t}
                      lockReason={writeLock}
                      onToggle={(ag, l) => void toggleLine(ag, l)}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* The actions menu, placed against this wrapper so the table's scroll box never clips it */}
        {menu && menuAgent && (
          <div
            ref={menuRef}
            role="menu"
            aria-label={t(`إجراءات ${menuAgent.displayName}`, `Actions for ${menuAgent.displayName}`)}
            onKeyDown={onMenuKey}
            className="absolute z-30 w-[240px] rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl"
            style={{ left: menu.left, top: menu.top, bottom: menu.bottom }}
          >
            {menuItems(menuAgent).length ? (
              menuItems(menuAgent).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="menuitem"
                    onClick={item.run}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start text-sm font-bold text-slate-700 transition ${FOCUS_RING} ${HOVER_RING}`}
                  >
                    <Icon
                      aria-hidden
                      className={`h-4 w-4 shrink-0 ${item.tone === "danger" ? "text-rose-600" : item.tone === "good" ? "text-emerald-600" : "text-slate-400"}`}
                    />
                    {item.label}
                  </button>
                );
              })
            ) : (
              <div className="space-y-2 px-3 py-2.5">
                <p className="flex items-start gap-2 text-xs font-semibold leading-5 text-slate-500">
                  <Lock aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {capsReason(menuAgent, isAr) || t("مفيش حاجة تتعمل للحساب ده من هنا.", "Nothing can be changed for this account here.")}
                </p>
                {menuAgent.special === "self" && (
                  <a
                    href="/dashboard/account"
                    role="menuitem"
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-bold text-violet-700 transition ${FOCUS_RING} ${HOVER_RING}`}
                  >
                    <KeyRound aria-hidden className="h-4 w-4 shrink-0" />
                    {t("غيّر باسوردك من «حسابي»", "Change your password in My account")}
                  </a>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Dialogs */}
      {dialog?.kind === "create" && data && (
        <CreateDrawer
          key={dialogKey}
          pages={data.pages}
          lines={editableLines}
          fixedLines={fixedLines}
          allAgents={agents}
          isOwner={isOwner}
          t={t}
          isAr={isAr}
          returnFocusTo={triggerRef.current}
          onClose={closeDialog}
          onAnother={() => openDialog({ kind: "create" })}
          onCreated={(res) => {
            pushToast("ok", t(`اتعمل حساب ${res.agent?.displayName || res.credentials.username}`, `${res.agent?.displayName || res.credentials.username}'s account is ready`));
            void load(true);
          }}
          onFailure={onWriteFailure}
          onUncertain={() => load(true)}
          onResetPassword={(username) => openDialog({ kind: "password", username })}
          pushToast={pushToast}
        />
      )}
      {dialog?.kind === "edit" && dialogAgent && data && (
        <EditDrawer
          key={dialogKey}
          agent={dialogAgent}
          pages={data.pages}
          lines={editableLines}
          isOwner={isOwner}
          nameRepair={Boolean(nameRepairs[dialogAgent.username])}
          t={t}
          isAr={isAr}
          returnFocusTo={triggerRef.current}
          onClose={closeDialog}
          onSaved={(res, claimsChanged) => onSaved(dialogAgent, res, claimsChanged)}
          onFailure={onWriteFailure}
          onUncertain={uncertain}
        />
      )}
      {dialog?.kind === "password" && dialogAgent && (
        <PasswordDialog
          key={dialogKey}
          agent={dialogAgent}
          t={t}
          returnFocusTo={triggerRef.current}
          onClose={closeDialog}
          onDone={() => pushToast("ok", t(`اتغير باسورد ${dialogAgent.displayName}`, `${dialogAgent.displayName}'s password was changed`))}
          onFailure={onWriteFailure}
        />
      )}
      {dialog?.kind === "suspend" && dialogAgent && (
        <SuspendDialog
          key={dialogKey}
          agent={dialogAgent}
          moveOnly={dialog.moveOnly}
          agents={agents}
          t={t}
          isAr={isAr}
          returnFocusTo={triggerRef.current}
          onClose={closeDialog}
          onDone={(res, moveOnly) => onSuspended(dialogAgent, res, moveOnly)}
          onFailure={onWriteFailure}
          onUncertain={uncertain}
        />
      )}
      {dialog?.kind === "activate" && dialogAgent && (
        <ActivateDialog
          key={dialogKey}
          agent={dialogAgent}
          lines={editableLines}
          finishing={Boolean(openRestores[dialogAgent.username])}
          t={t}
          isAr={isAr}
          returnFocusTo={triggerRef.current}
          onClose={closeDialog}
          onDone={(res) => onActivated(dialogAgent, res)}
          onFailure={onWriteFailure}
          onUncertain={uncertain}
          onPartial={() => setOpenRestores((s) => ({ ...s, [dialogAgent.username]: true }))}
        />
      )}
      {dialog?.kind === "pickPaused" && (
        <PausedPicker
          key={dialogKey}
          agents={pausedMovable}
          t={t}
          returnFocusTo={triggerRef.current}
          onClose={closeDialog}
          onPick={(username) => openDialog({ kind: "suspend", username, moveOnly: true })}
        />
      )}

      {/* Toasts, in the layer so they stay on the screen however far a phone page is scrolled.
          Phones: at the top (dialogs open there as bottom sheets). From sm up: the bottom start
          corner, clear of a centred dialog's buttons (at its end side) and of the drawer (which
          opens on the end side). */}
      <Layer>
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 top-4 z-[450] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:bottom-4 sm:start-4 sm:top-auto sm:w-[26rem] sm:items-stretch sm:px-0"
        >
          {toasts.map((x) => {
            const Icon = x.tone === "ok" ? CircleCheck : x.tone === "err" ? CircleAlert : x.tone === "warn" ? TriangleAlert : Info;
            const iconCls = x.tone === "ok" ? "text-emerald-600" : x.tone === "err" ? "text-rose-600" : x.tone === "warn" ? "text-amber-600" : "text-sky-500";
            return (
              <div
                key={x.id}
                role={x.tone === "err" ? "alert" : "status"}
                className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xl"
              >
                <Icon aria-hidden className={`mt-0.5 h-5 w-5 shrink-0 ${iconCls}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-black leading-6 text-slate-800">{x.title}</p>
                  {x.detail.map((d, i) => (
                    <p key={i} className="mt-0.5 break-words text-xs font-semibold leading-5 text-slate-500">
                      {d}
                    </p>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(x.id)}
                  aria-label={t("قفل الرسالة", "Dismiss")}
                  className={`rounded-lg p-1 text-slate-400 transition ${FOCUS_RING} ${HOVER_RING}`}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      </Layer>
    </div>
  );
  // Dialogs and toasts render into <body> through Layer, with this page's theme and direction.
  return <LayerContext.Provider value={layerHost}>{page}</LayerContext.Provider>;
}
