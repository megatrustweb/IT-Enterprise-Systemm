"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import {
  AtSign,
  BadgeDollarSign,
  BarChart3,
  Check,
  Clock,
  CheckCheck,
  CheckCircle2,
  Eye,
  Facebook,
  Filter,
  Flame,
  Globe,
  Inbox,
  Instagram,
  LifeBuoy,
  Loader2,
  Lock,
  MessageCircle,
  MessagesSquare,
  Paperclip,
  Pencil,
  Phone,
  PhoneCall,
  RefreshCw,
  Rocket,
  Search,
  Send,
  Send as TelegramIcon,
  Sparkles,
  StickyNote,
  Trash2,
  User2,
  UserCheck,
  UserX,
  Users2,
  X,
  Ghost,
  Reply,
  Copy,
  Tag,
  Sun,
  Moon,
  SmilePlus,
  Mail,
  MailOpen,
  Forward,
  Zap,
} from "lucide-react";
import { searchQuickReplies, type QuickReply } from "@/lib/support-quick-replies";
import { ReactionPicker } from "@/components/whatsapp-reaction-picker";
import { ForwardDialog, type ForwardStatus } from "@/components/whatsapp-forward-dialog";
import { NewChatDialog } from "@/components/new-chat-dialog";
import { useLanguage } from "@/context/LanguageContext";
import { TransferRequestsPanel } from "@/components/transfer-requests-panel";
import { CampaignDashboard } from "@/components/campaign-dashboard";
import { CampaignDashboardRedesign } from "@/components/campaign-dashboard-redesign";
import {
  buildWhatsAppMediaAttachment,
  shrinkImageIfNeeded,
  validateWhatsAppMediaFile,
  whatsAppMediaKind,
  whatsAppMediaLimit,
  formatBytes,
  type WhatsAppMediaAttachment,
} from "@/lib/whatsapp-media-utils";
import { WhatsAppMessageMedia, type MessageMedia } from "@/components/whatsapp-message-media";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { registerActiveWhatsAppThread } from "@/lib/whatsapp-active-thread";
import { numberTag, realBrandForInstance, registerNumberTags } from "@/lib/whatsapp-number-tags";
import { serviceWindow, formatRemaining, formatSince } from "@/lib/whatsapp-service-window";
import { productsForBrand, findProduct } from "@/lib/product-catalog";
import { VoiceRecorderButton } from "@/components/VoiceRecorderButton";

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

type Channel = "whatsapp" | "snapchat" | "messenger" | "instagram" | "telegram" | "webchat" | "email";

type InboxConversation = {
  phone: string;
  customer_name: string | null;
  last_message: string;
  last_message_at: string | null;
  unread_count: number;
  status: string;
  owner_username: string | null;
  owner_name: string | null;
  line_brand: string | null;
  instance?: string | null;
  locked_by?: string | null;
  locked_by_name?: string | null;
  /** True for WhatsApp group chats — kept in the separate Groups filter. */
  is_group?: boolean;
  /** Agent flagged this customer as a hot lead → pinned to the top of the list. */
  hot_lead?: boolean;
  /** Who wrote the last line, and how far it got — the ticks in the list. */
  last_message_direction?: string | null;
  last_message_status?: string | null;
  /** When this customer first wrote to us — the age of the lead. */
  first_contact_at?: string | null;
  /** What the customer said, recorded by the agent — see LEAD_STATUS below. */
  lead_status?: string | null;
  lead_note?: string | null;
  lead_status_by?: string | null;
  lead_status_at?: string | null;
  purchase_product?: string | null;
  purchase_price?: number | null;
  purchase_at?: string | null;
  /** Campaign this customer replied from (badge), or null. */
  source_campaign?: string | null;
  /** Social platform the lead came from (facebook/instagram/…) → logo badge. */
  source_platform?: string | null;
  /** Raw CTWA ad referral (headline, source url, thumbnail) for the contact panel. */
  source_referral?: Record<string, unknown> | null;
  /** Set only while this chat is a PENDING handoff to Technical Support — who
   *  owned it right before the handoff, and when. Null once "Resolved" sends
   *  it back. See /lib/support-handoff.ts. */
  previous_owner_username?: string | null;
  previous_owner_name?: string | null;
  handed_off_at?: string | null;
  /** Support view only: true when this contact already belongs to a sales
   *  owner — a known existing customer, not a stranger to the business. */
  owner_is_sales_customer?: boolean;
};

/**
 * WhatsApp's own answer to "who said this last": a tick on our messages, nothing
 * on the customer's. Without it a list of 200 rows gives no way to tell whether
 * the agent is waiting on a reply or the customer is waiting on them — which is
 * the single thing that list is read for.
 */
function LastMessageTick({
  direction,
  status,
}: {
  direction?: string | null;
  status?: string | null;
}) {
  if (direction !== "outbound") return null;
  if (status === "failed") return <span className="me-1 font-bold text-rose-500">✕</span>;
  if (status === "read") return <span className="me-1 font-bold text-sky-500">✓✓</span>;
  if (status === "delivered") return <span className="me-1 font-bold text-slate-400">✓✓</span>;
  return <span className="me-1 font-bold text-slate-400">✓</span>;
}

/**
 * Which of our numbers this row or message belongs to.
 *
 * A sales thread merges every line a customer has written on, because the history
 * is fetched by phone alone. That is deliberate — but it means a tagged line's
 * messages sit next to the old line's with nothing to tell them apart, and an
 * agent replying needs to know which number they are on. Only lines listed in
 * whatsapp-number-tags carry a tag, so every existing conversation looks exactly
 * as it did.
 */
function NumberTagChip({
  instance,
  compact = false,
  onDark = false,
}: {
  instance?: string | null;
  compact?: boolean;
  /** Drawn on an outbound bubble, whose background is already violet. */
  onDark?: boolean;
}) {
  const tag = numberTag(instance);
  if (!tag) return null;
  const isBrand = tag.tone === "brand";
  // A line with its own colour mark (the moderation backup lines) draws in that
  // colour; everything else keeps the brand/new palette exactly as before.
  const colored = !onDark && tag.color && /^#[0-9a-fA-F]{6}$/.test(tag.color) ? tag.color : null;
  const coloredStyle = colored ? { borderColor: colored, color: colored, backgroundColor: `${colored}1A` } : undefined;
  return (
    <span
      title={tag.title}
      dir="auto"
      style={coloredStyle}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border font-bold ${
        colored
          ? ""
          : onDark
          ? "border-white/40 bg-white/20 text-white"
          : isBrand
            ? "border-rose-200 bg-rose-50 text-rose-700"
            : "border-violet-200 bg-violet-100 text-violet-700"
      } ${compact ? "px-1.5 py-0 text-[9px]" : "px-1.5 py-0.5 text-[10px]"}`}
    >
      {isBrand && tag.logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={tag.logo}
          alt=""
          className={`rounded-full object-cover ${compact ? "h-3 w-3" : "h-3.5 w-3.5"}`}
        />
      ) : isBrand || colored ? (
        // A brand/line with no logo file yet: its initial in a round badge.
        <span
          style={colored ? { backgroundColor: colored, color: "#fff" } : undefined}
          className={`flex items-center justify-center rounded-full font-black ${
            colored ? "" : onDark ? "bg-white/30 text-white" : "bg-rose-600 text-white"
          } ${compact ? "h-3 w-3 text-[7px]" : "h-3.5 w-3.5 text-[8px]"}`}
        >
          {tag.label.charAt(0)}
        </span>
      ) : (
        <Sparkles className={compact ? "h-2 w-2" : "h-2.5 w-2.5"} />
      )}
      {tag.label}
    </span>
  );
}

type MessageSearchHit = {
  phone: string;
  customer_name: string | null;
  line_brand: string | null;
  snippet: string;
  direction: string | null;
  matched_at: string | null;
  count: number;
  /** The newest matching message, to open the chat on it (absent on older servers). */
  message_id?: string;
  wa_message_id?: string | null;
  instance?: string | null;
};

/** WhatsApp lets the sender edit a message for 15 minutes. */
const EDIT_WINDOW_MS = 15 * 60 * 1000;

/** The searched words, marked inside a line of text. */
function highlightMatch(text: string, q: string) {
  const needle = q.trim();
  const at = needle ? text.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded bg-amber-200/80 px-0.5 font-bold text-slate-900">{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
}

type ThreadMessage = {
  id: string;
  body: string;
  created_at: string;
  direction: string;
  status?: string | null;
  /** WhatsApp's own id — the key the media store files attachments under. */
  wa_message_id?: string | null;
  raw_payload?: {
    media_kind?: string;
    media_mime?: string;
    media_data_url?: string;
    /** An attachment that arrived over WhatsApp (image/video/audio/document). */
    media?: MessageMedia;
    /** In a group, the display name of the participant who sent this message. */
    pushName?: string;
    jid_kind?: string;
    /** Emoji reaction the customer put on this message (WhatsApp-style). */
    reaction?: string;
    /** Our reaction (an agent's, or one made on the line's own phone). */
    agent_reaction?: string;
    agent_reaction_by?: string | null;
    /** Set once the message was edited (by us, or by the customer). */
    edited_at?: string;
    edited_by?: string | null;
    edit_count?: number;
    /** The text the message was first sent with, kept for managers. */
    original_body?: string;
    /** The agent who sent it from the system (only they may edit it). */
    sent_by?: string;
    sent_by_name?: string;
    /** Which backend carried it: Cloud lines cannot be edited. */
    provider?: "cloud" | "evolution";
    /** Sent from the system as a forward of another chat's message. */
    forwarded?: boolean;
    /** A WhatsApp location pin the customer shared. */
    location?: { latitude: number; longitude: number; name?: string; address?: string };
    /** Set when this message is a reply: the id of the message it quotes. */
    context?: { id?: string; body?: string } | null;
    /** Why WhatsApp refused to deliver this message, straight from Meta. */
    failure?: { code?: number | null; title?: string | null; detail?: string | null } | null;
    /** A sales agent's reply that left on the support line (see manual-send). */
    sales_reply?: boolean;
    /**
     * Which of OUR numbers carried this message. The thread is merged by phone, so
     * two lines can appear in it; this is what tells them apart.
     */
    instance?: string | null;
  } | null;
};

/**
 * What the customer said, as the agent heard it. Four answers and no more: a free
 * text box would give every agent their own vocabulary and nothing countable at the
 * end of the month. The note beside it carries the detail.
 *
 * This is NOT the same axis as 🔥 hot (urgency) or 💰 sale (outcome). A lead can be
 * interested and not urgent, or hot and not yet sold.
 */
const LEAD_STATUS = {
  interested:     { ar: "مهتم",          en: "Interested",   dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  not_interested: { ar: "غير مهتم",      en: "Not interested", dot: "bg-rose-500",   chip: "bg-rose-50 text-rose-700 border-rose-200" },
  tech_support:   { ar: "طالب دعم فنى",  en: "Wants support", dot: "bg-sky-500",     chip: "bg-sky-50 text-sky-700 border-sky-200" },
  cold:           { ar: "كولد ليد",      en: "Cold lead",    dot: "bg-slate-400",   chip: "bg-slate-100 text-slate-600 border-slate-200" },
  purchased:      { ar: "تم الشراء",     en: "Purchased",    dot: "bg-amber-500",   chip: "bg-amber-50 text-amber-800 border-amber-300" },
} as const;

type LeadStatusKey = keyof typeof LEAD_STATUS;

const LEAD_STATUS_KEYS = Object.keys(LEAD_STATUS) as LeadStatusKey[];

/**
 * Date formatters, built once per locale and kind.
 *
 * toLocaleTimeString / toLocaleDateString with options build a brand-new
 * Intl.DateTimeFormat on EVERY call, and the list calls them for every row on
 * every render: each 12 s poll, each lock heartbeat, each keystroke in the reply
 * box. Measured 2026-11-19 on a fast desktop: 50 ms per render at 500 rows and
 * 141 ms at 1,291, against 1-3 ms with these cached. Office PCs and phones are
 * slower still, which agents felt as typing lag. Same options, same output.
 */
const DATE_FORMATS = new Map<string, Intl.DateTimeFormat>();
type DateFormatKind = "time" | "dayMonth" | "fullDate" | "weekday" | "weekdayDate" | "longDate" | "stamp";
const DATE_FORMAT_OPTIONS: Record<DateFormatKind, Intl.DateTimeFormatOptions> = {
  time: { hour: "2-digit", minute: "2-digit" },
  dayMonth: { day: "2-digit", month: "short" },
  fullDate: { day: "numeric", month: "short", year: "numeric" },
  // The day chips between messages and the full date on hover (2 Dec 2026).
  weekday: { weekday: "long" },
  weekdayDate: { weekday: "long", day: "numeric", month: "long" },
  longDate: { day: "numeric", month: "long", year: "numeric" },
  stamp: { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" },
};
function cachedDateFormat(locale: string, kind: DateFormatKind): Intl.DateTimeFormat {
  const key = `${locale}|${kind}`;
  let format = DATE_FORMATS.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, DATE_FORMAT_OPTIONS[kind]);
    DATE_FORMATS.set(key, format);
  }
  return format;
}

/**
 * How old a lead is, in words, for the line under the customer's name: an agent
 * scanning the list needs to know at a glance whether this is someone who wrote
 * an hour ago or someone who has been waiting since last week.
 */
function leadAgeLabel(iso: string | null | undefined, isAr: boolean, locale: string): string | null {
  if (!iso) return null;
  const started = new Date(iso);
  if (Number.isNaN(started.getTime())) return null;

  const days = Math.floor((Date.now() - started.getTime()) / 86400000);
  if (days <= 0) return isAr ? "عميل جديد اليوم" : "New today";
  if (days === 1) return isAr ? "من أمس" : "Since yesterday";
  if (days < 30) return isAr ? `من ${days} يوم` : `${days} days ago`;

  // Past a month the exact day matters more than the count.
  const date = cachedDateFormat(locale, "fullDate").format(started);
  return isAr ? `من ${date}` : `Since ${date}`;
}

function leadStatusOf(value: string | null | undefined) {
  const key = String(value || "") as LeadStatusKey;
  return LEAD_STATUS[key] ? { key, ...LEAD_STATUS[key] } : null;
}

type LocalNote = { id: string; body: string; at: string; author: string };

type SessionUser = { username: string; displayName: string; seeAll: boolean; extension: string; jobTitle: string };

type AgentOption = { username: string; display_name: string; brand: string | null };

/* -------------------------------------------------------------------------- */
/*  Channel metadata (WhatsApp + Snapchat live; the rest are placeholders)    */
/* -------------------------------------------------------------------------- */

/* Snapchat's ghost — lucide has no Snapchat glyph. */
function SnapchatIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 2.2c2.6 0 4.6 2 4.7 4.6l.1 2.1c.5.2 1-.1 1.4-.2.6-.1 1.2.2 1.3.7.1.5-.2.9-.9 1.2l-1.3.5c-.2.1-.3.3-.2.5.5 1.4 1.7 2.7 3 3.1.5.2.6.6.4 1-.3.6-1.4.9-2.3 1-.1.3-.2.6-.3.9-.1.3-.4.4-.8.3-.5-.1-1-.2-1.6-.2-1 0-1.5.3-2.2.8-.6.5-1.3.9-2.3.9s-1.7-.4-2.3-.9c-.7-.5-1.2-.8-2.2-.8-.6 0-1.1.1-1.6.2-.4.1-.7 0-.8-.3-.1-.3-.2-.6-.3-.9-.9-.1-2-.4-2.3-1-.2-.4-.1-.8.4-1 1.3-.4 2.5-1.7 3-3.1.1-.2 0-.4-.2-.5l-1.3-.5c-.7-.3-1-.7-.9-1.2.1-.5.7-.8 1.3-.7.4.1.9.4 1.4.2l.1-2.1C7.4 4.2 9.4 2.2 12 2.2Z" />
    </svg>
  );
}

const channelMeta: Record<Channel, { label: string; icon: React.ComponentType<{ className?: string }>; dot: string; badge: string }> = {
  whatsapp: { label: "WhatsApp", icon: MessageCircle, dot: "bg-emerald-500", badge: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  snapchat: { label: "Snapchat", icon: SnapchatIcon, dot: "bg-yellow-400", badge: "border-yellow-300 bg-yellow-50 text-yellow-800" },
  messenger: { label: "Messenger", icon: Facebook, dot: "bg-blue-500", badge: "border-blue-200 bg-blue-50 text-blue-700" },
  instagram: { label: "Instagram", icon: Instagram, dot: "bg-pink-500", badge: "border-pink-200 bg-pink-50 text-pink-700" },
  telegram: { label: "Telegram", icon: TelegramIcon, dot: "bg-sky-500", badge: "border-sky-200 bg-sky-50 text-sky-700" },
  webchat: { label: "Web Chat", icon: Globe, dot: "bg-violet-500", badge: "border-violet-200 bg-violet-50 text-violet-700" },
  email: { label: "Email", icon: AtSign, dot: "bg-amber-500", badge: "border-amber-200 bg-amber-50 text-amber-700" },
};

/* Which ad platform drove the lead (Click-to-WhatsApp attribution) → logo badge. */
const sourcePlatformMeta: Record<string, { label: string; icon: React.ComponentType<{ className?: string }>; badge: string }> = {
  facebook: { label: "Facebook", icon: Facebook, badge: "border-blue-200 bg-blue-50 text-blue-700" },
  instagram: { label: "Instagram", icon: Instagram, badge: "border-pink-200 bg-pink-50 text-pink-700" },
  snapchat: { label: "Snapchat", icon: Ghost, badge: "border-yellow-300 bg-yellow-50 text-yellow-800" },
};

function avatarTone(seed: string) {
  const tones = [
    "from-emerald-400 to-teal-500",
    "from-sky-400 to-blue-500",
    "from-violet-400 to-purple-500",
    "from-amber-400 to-orange-500",
    "from-rose-400 to-pink-500",
  ];
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return tones[h % tones.length];
}

function timeLabel(iso: string | null | undefined, locale: string) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return cachedDateFormat(locale, "time").format(d);
  return cachedDateFormat(locale, "dayMonth").format(d);
}

/*
 * Message times, WhatsApp's way (2 Dec 2026). Until then a bubble showed the time
 * only on today's messages and a bare "01 Dec" on every older one, so nobody could
 * tell when anything earlier was sent or received. Now every bubble carries its
 * clock time, a chip marks each new day (Today / Yesterday / weekday / date), and
 * hovering the time shows the full date and time.
 */
function clockLabel(iso: string | null | undefined, locale: string) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : cachedDateFormat(locale, "time").format(d);
}

function fullStampLabel(iso: string | null | undefined, locale: string) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : cachedDateFormat(locale, "stamp").format(d);
}

/** The local calendar day of a message, to know where a new day starts. */
function localDayKey(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayChipLabel(iso: string, locale: string, isAr: boolean) {
  const d = new Date(iso);
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  // Rounded, so a daylight-saving day (23 or 25 hours) still counts as one day.
  const daysAgo = Math.round((midnight(new Date()) - midnight(d)) / 86_400_000);
  if (daysAgo === 0) return isAr ? "اليوم" : "Today";
  if (daysAgo === 1) return isAr ? "أمس" : "Yesterday";
  if (daysAgo > 1 && daysAgo < 7) return cachedDateFormat(locale, "weekday").format(d);
  if (d.getFullYear() === new Date().getFullYear()) return cachedDateFormat(locale, "weekdayDate").format(d);
  return cachedDateFormat(locale, "longDate").format(d);
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

type FilterTab = "all" | "unassigned" | "mine" | "unread" | "hot";

type OmnichannelInboxWorkspaceProps = {
  /** Restrict this inbox to a single agent's owned conversations (agent page). */
  scopedAgentUsername?: string;
  /** Default brand to send from when a conversation has no line yet. */
  defaultBrand?: "sanad" | "birdie" | "uae" | "birdie_support";
  /** Hide the big page header (when embedded inside another page). */
  embedded?: boolean;
  /** Show a click-to-call button (agent workspace). */
  enableCalling?: boolean;
  /** Restrict the whole inbox to a team (e.g. "moderation"). Managers see all of it. */
  teamScope?: "call_center" | "moderation" | "birdie_support";
  /**
   * Let a NON-admin agent start a brand-new chat with a number that never
   * contacted us (cold outreach). Off by default — only the Sanad agent page
   * turns it on, so cold sends can only go out on the Sanad number. The 1h
   * per-customer cooldown and the number's daily cap still apply.
   */
  allowColdStart?: boolean;
  /**
   * Dark/light variant of the warm redesign (amber/terracotta/sage). Only takes
   * effect for a plain Birdie/Melsya sales agent or Technical Support — passed
   * down from the page, which owns the toggle + localStorage persistence.
   */
  theme?: "dark" | "light";
  /** Renders the dark/light toggle inline in this workspace's own header,
   * next to the search bar, instead of floating loose above the page. */
  onToggleTheme?: () => void;
  /**
   * Turn the warm redesign on for a page that is not one of the audiences above
   * (2026-11-19: the call-center manager's page and the campaign monitor's page).
   * Still needs `theme`.
   */
  forceRedesign?: boolean;
  /**
   * Redesign only: extra sidebar entries under "Lead status" for the page's other
   * workspaces (e.g. the manager's dashboard, campaigns, agents). While one is
   * active, `extraContent` takes the place of the list, chat and contact columns
   * and the sidebar stays. Picking any inbox filter goes back to the chat.
   */
  sideNavExtras?: { key: string; label: string; icon: React.ComponentType<{ className?: string }> }[];
  /** The sideNavExtras entry on screen, or null for the chat itself. */
  activeExtra?: string | null;
  onSelectExtra?: (key: string | null) => void;
  extraContent?: React.ReactNode;
  /**
   * Redesign only: the sidebar shows the "Management" entries and nothing else — no
   * chat filters, no lead status, no channel chips. For a manager whose page is only
   * those workspaces (Asmaa Ahmed, operations: the customer archive).
   */
  managementOnly?: boolean;
  /**
   * Technical Support (MC-SUP-01): the chat lifecycle tabs (In Progress, No Answer,
   * Maintenance, Escalated, Solved) take the place of "Lead status" in the sidebar.
   * `phoneFilter` narrows the list to the selected tab; `threadTop` renders the case
   * bar under the chat header; `rowBadge` tags each row with its case status;
   * `hideLegacyResolve` drops the older "Resolved" button the case bar replaces.
   */
  statusNav?: {
    title: string;
    items: { key: string; label: string; dot: string; count: number }[];
    active: string | null;
    onSelect: (key: string | null) => void;
  };
  phoneFilter?: (phone: string) => boolean;
  threadTop?: (phone: string, conv: { customer_name?: string | null; is_group?: boolean | null }) => React.ReactNode;
  rowBadge?: (phone: string) => React.ReactNode;
  /** A line of its own under the row's name (e.g. the support suite's renewal label). */
  rowLine?: (phone: string) => React.ReactNode;
  hideLegacyResolve?: boolean;
};

/** Turn URLs in a message (e.g. a shared location's Google-Maps link) into
 *  clickable links instead of plain, dead text. */
function linkify(text: string) {
  return String(text || "")
    .split(/(https?:\/\/[^\s]+)/g)
    .map((part, i) =>
      /^https?:\/\//.test(part) ? (
        <a
          key={i}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-violet-600 underline underline-offset-2 hover:text-violet-800"
          onClick={(e) => e.stopPropagation()}
        >
          {part}
        </a>
      ) : (
        <span key={i}>{part}</span>
      ),
    );
}

/** Coerce any API/error value into a readable string (never "[object Object]"). */
function errorText(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim()) return value;
  if (value && typeof value === "object") {
    const m = (value as { message?: unknown; error?: unknown }).message ?? (value as { error?: unknown }).error;
    if (typeof m === "string" && m.trim()) return m;
  }
  return fallback;
}

export function OmnichannelInboxWorkspace({
  scopedAgentUsername,
  defaultBrand,
  embedded = false,
  enableCalling = false,
  teamScope,
  allowColdStart = false,
  theme,
  onToggleTheme,
  forceRedesign = false,
  sideNavExtras,
  activeExtra = null,
  onSelectExtra,
  extraContent,
  managementOnly = false,
  statusNav,
  phoneFilter,
  threadTop,
  rowBadge,
  rowLine,
  hideLegacyResolve = false,
}: OmnichannelInboxWorkspaceProps) {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const locale = isAr ? "ar-EG" : "en-US";
  const t = (ar: string, en: string) => (isAr ? ar : en);
  // Birdie/Melsya sales agents (agent-desk) only ever use WhatsApp here — the
  // MegaChat branding and other-channel pills, and the Groups tab, are for the
  // real omnichannel workspaces (Taqa's MegaChat page, Sanad/UAE). Support
  // (birdie_support) and moderation keep their own views, so this only hits
  // the plain sales-agent case: defaultBrand="birdie", no teamScope.
  const isBirdieSalesAgentView = defaultBrand === "birdie" && !teamScope;
  // The warm redesign applies to the audiences the user asked for: plain
  // Birdie/Melsya sales agents, Technical Support, and Moderation. Everyone
  // else (Sanad/UAE agents, the admin MegaChat page, call-center managers)
  // keeps the original look untouched — except the pages that ask for it with
  // forceRedesign (the call-center manager m_518 and the campaign monitor m_44077).
  const useNewTheme =
    Boolean(theme) &&
    (isBirdieSalesAgentView || teamScope === "birdie_support" || teamScope === "moderation" || forceRedesign);

  const [me, setMe] = useState<SessionUser | null>(null);
  // Huda (m_518, the call-center manager) asked for a lighter page: no MegaChat
  // branding bar, no Groups tab/count, and groups excluded from what gets fetched
  // at all (not just hidden) — see the excludeGroups param on the inbox fetch below.
  // Dr. Nessren (dr.nessren) has exactly Hoda's page since 2026-11-19.
  const isHudaLight = me?.username === "m_518" || me?.username === "dr.nessren" || me?.username === "reem.youssif";
  // Read-only "campaign monitor" (e.g. Marketing following a campaign): may VIEW the
  // filtered pool inbox but every reply/action is hidden + blocked server-side.
  const [readOnly, setReadOnly] = useState(false);
  // "New message (template)" — open a chat with a brand-new number via an approved
  // template (the only ban-safe way to message someone outside the 24h window).
  const [tplOpen, setTplOpen] = useState(false);
  const [tplList, setTplList] = useState<{ name: string; language: string; params: number }[]>([]);
  const [tplPhone, setTplPhone] = useState("");
  const [tplName, setTplName] = useState("");
  const [tplBrand, setTplBrand] = useState("");
  const [tplSel, setTplSel] = useState("");
  const [tplBusy, setTplBusy] = useState(false);
  const [tplErr, setTplErr] = useState("");
  // Monitors get a second view: an analytics Dashboard tab for campaign follow-up.
  // "snapchat" is a third: the live Snapchat lead feed, opened from the channel bar.
  const [view, setView] = useState<"inbox" | "dashboard" | "snapchat">("inbox");
  // Snapchat lead feed. Same rows the admin page shows, but read through a route that
  // returns the log alone, so monitors and managers can watch leads land.
  type SnapLead = {
    lead_id: string; form_id: string; form_name: string; campaign_name: string | null;
    name: string | null; phone: string | null; brand: string | null; owner: string | null;
    status: "distributed" | "existing_owner" | "no_phone"; received_at: string;
  };
  const [snapLeads, setSnapLeads] = useState<SnapLead[] | null>(null);
  const [snapLoading, setSnapLoading] = useState(false);
  const [snapError, setSnapError] = useState<string | null>(null);
  const [canSeeSnapLeads, setCanSeeSnapLeads] = useState(false);
  // AI analysis of the OPEN conversation — monitor-only (agents never see this).
  type AiVerdict = {
    response_quality: number; customer_satisfaction: number; sales_likelihood: number;
    needs_training: boolean; training_areas: string; summary: string; tips: string[];
  };
  const [aiAnalysis, setAiAnalysis] = useState<AiVerdict | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [conversations, setConversations] = useState<InboxConversation[]>([]);
  // Pagination past the live top-500 page (see /api/whatsapp/inbox): hasMore says
  // whether the agent's book has more conversations than the page(s) loaded so
  // far; loadingMore guards the "Load more" button while that next page is in
  // flight. loadMorePhonesRef remembers which phones were appended by "Load
  // more" (beyond page 0), so the 12s poll below — which only ever re-fetches
  // page 0 — can put them back after a refresh instead of silently dropping them.
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadMorePhonesRef = useRef<Set<string>>(new Set());
  const [activePhone, setActivePhone] = useState<string | null>(null);
  // WhatsApp-style global message search (monitor page only): find a word inside every
  // stored message and jump to the chat(s) it appears in.
  const [msgSearch, setMsgSearch] = useState("");
  const [msgResults, setMsgResults] = useState<MessageSearchHit[] | null>(null);
  const [msgSearching, setMsgSearching] = useState(false);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [localNotes, setLocalNotes] = useState<Record<string, LocalNote[]>>({});
  const [loadingList, setLoadingList] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");

  const [tab, setTab] = useState<FilterTab>("all");
  // Individuals vs WhatsApp groups — defaults to customers so groups never
  // clutter the customer inbox (same split as the mobile app's Chats/Groups).
  const [kind, setKind] = useState<"customers" | "groups" | "all" | "hot">("customers");
  // Sidebar-nav redesign only (useNewTheme): a third, independent filter on
  // top of kind/tab — real lead_status data, not a new concept. "new" = never
  // triaged yet (lead_status empty), "customer" = marked purchased.
  const [leadClassFilter, setLeadClassFilter] = useState<"all" | "new" | "customer">("all");
  const [search, setSearch] = useState("");
  // The box updates `search` on every keystroke, and that still drives the
  // instant local filter. The SERVER is asked only once typing pauses: each
  // request returns up to 500 rows, so typing a 10-digit number used to fire ten.
  // Clearing the box applies at once.
  const [searchQuery, setSearchQuery] = useState("");
  useEffect(() => {
    if (!search.trim()) {
      setSearchQuery("");
      return;
    }
    const timer = window.setTimeout(() => setSearchQuery(search), 400);
    return () => window.clearTimeout(timer);
  }, [search]);
  // Admin/manager only: filter the whole inbox by brand (line) and/or a specific agent.
  const [brandFilter, setBrandFilter] = useState<string>("all");
  const [agentFilter, setAgentFilter] = useState<string>("all");
  // Admin/manager only: which of OUR WhatsApp numbers to send from ("" = auto).
  const [sendFromBrand, setSendFromBrand] = useState<string>("");
  // True when the line the next reply leaves from has no 24-hour rule (support,
  // Mismon, Iboria) — reported by the history route for the open chat.
  const [replyLineFree, setReplyLineFree] = useState(false);
  // Admin: conversations hidden from the inbox VIEW only (never deleted from the DB).
  const [hiddenPhones, setHiddenPhones] = useState<Set<string>>(new Set());
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePw, setDeletePw] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [composer, setComposer] = useState("");
  // The message the agent is replying to (WhatsApp quoted reply), and the id of the
  // message whose text was just copied — used only to flash a "copied" tick.
  const [replyTo, setReplyTo] = useState<ThreadMessage | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // Editing one of our own sent messages (WhatsApp's "Edit"): the composer holds
  // its text until it is saved or cancelled.
  const [editing, setEditing] = useState<ThreadMessage | null>(null);
  // The reaction picker, open on one message, anchored where its button sits.
  const [reactPicker, setReactPicker] = useState<{
    message: ThreadMessage;
    rect: { top: number; bottom: number; left: number; right: number };
  } | null>(null);
  // A re-render every 30 s, so "Edit" goes away once a message is 15 minutes old.
  const [nowTick, setNowTick] = useState(() => Date.now());
  // The list's search box also finds a WORD inside the messages (WhatsApp's search).
  const [wordHits, setWordHits] = useState<MessageSearchHit[] | null>(null);
  const [wordSearching, setWordSearching] = useState(false);
  // Open a chat on the message a search hit points at, and flash it.
  const [pendingJump, setPendingJump] = useState<{ phone: string; q: string; messageId?: string } | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  // Technical Support only: the right-click menu on a list row ("Mark as unread").
  const [rowMenu, setRowMenu] = useState<{ phone: string; unread: boolean; x: number; y: number } | null>(null);
  // A file is being dragged over the chat.
  const [dragOver, setDragOver] = useState(false);
  // WhatsApp's "Forward": the message being sent on to other chats of the same line.
  const [forwardMsg, setForwardMsg] = useState<ThreadMessage | null>(null);
  // Technical Support's ready-made replies: the list opened from its button (with its
  // own search box), or by typing "/" at the start of a message.
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [quickIndex, setQuickIndex] = useState(0);
  // The "/..." text the agent closed the list on with Esc; it stays closed until they type.
  const [slashDismissed, setSlashDismissed] = useState<string | null>(null);
  const quickPanelRef = useRef<HTMLDivElement>(null);
  const quickButtonRef = useRef<HTMLButtonElement>(null);
  // The lead-status editor, open for one conversation at a time.
  const [statusOpen, setStatusOpen] = useState(false);
  const [statusDraft, setStatusDraft] = useState<{
    key: LeadStatusKey | "";
    note: string;
    product: string;
    price: string;
  }>({ key: "", note: "", product: "", price: "" });
  const [savingStatus, setSavingStatus] = useState(false);
  const [attachment, setAttachment] = useState<WhatsAppMediaAttachment | null>(null);
  // Live lock: who (if anyone else) is currently working the open conversation.
  const [lock, setLock] = useState<{ held: boolean; byName: string | null } | null>(null);
  const lockedByOther = Boolean(lock && !lock.held);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [assigning, setAssigning] = useState(false);

  const threadRef = useRef<HTMLDivElement>(null);
  const activePhoneRef = useRef<string | null>(null);
  activePhoneRef.current = activePhone;

  // Tells the inbound alert which chat is open here, so a new message in the chat
  // the agent is looking at does not ring. It never marks anything read.
  useEffect(() => {
    registerActiveWhatsAppThread("inbox", activePhone);
    return () => registerActiveWhatsAppThread("inbox", null);
  }, [activePhone]);

  // "Edit" is offered for 15 minutes only; this keeps that honest on screen.
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // WhatsApp's search: what is typed in the list's box is also looked up inside
  // the messages, once typing pauses (searchQuery is the debounced value). The
  // server answers only with chats this user can open. The monitor keeps her
  // own separate message search, unchanged.
  useEffect(() => {
    const q = searchQuery.trim();
    if (readOnly || q.length < 2) {
      setWordHits(null);
      setWordSearching(false);
      return;
    }
    let alive = true;
    setWordSearching(true);
    const scope = teamScope === "birdie_support" ? "&scope=birdie_support" : "";
    fetch(`/api/whatsapp/history/search?q=${encodeURIComponent(q)}${scope}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (alive) setWordHits(j?.ok ? (j.results as MessageSearchHit[]) : []);
      })
      .catch(() => {
        if (alive) setWordHits([]);
      })
      .finally(() => {
        if (alive) setWordSearching(false);
      });
    return () => {
      alive = false;
    };
  }, [searchQuery, readOnly, teamScope]);

  // A chat opened from a search hit lands on the matching message and flashes it.
  useEffect(() => {
    if (!pendingJump || pendingJump.phone !== activePhone || messages.length === 0) return;
    const q = pendingJump.q.trim().toLowerCase();
    const target =
      (pendingJump.messageId ? messages.find((m) => m.id === pendingJump.messageId) : undefined) ||
      [...messages].reverse().find((m) => q && (m.body || "").toLowerCase().includes(q));
    setPendingJump(null);
    if (!target) return;
    // After the thread's own scroll to the newest message.
    window.setTimeout(() => {
      document.getElementById(`msg-${target.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlashId(target.id);
      window.setTimeout(() => setFlashId((cur) => (cur === target.id ? null : cur)), 2400);
    }, 120);
  }, [pendingJump, activePhone, messages]);

  // The row menu closes on the next click, key or scroll anywhere.
  useEffect(() => {
    if (!rowMenu) return;
    const close = () => setRowMenu(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [rowMenu]);

  const [calling, setCalling] = useState(false);
  const [handingOff, setHandingOff] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [callMsg, setCallMsg] = useState("");
  // Inline edit of the customer's name (syncs WhatsApp ⇄ Odoo).
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [savingName, setSavingName] = useState(false);

  // Record-a-sale (most deals close over WhatsApp) → creates a Closed-Won opportunity.
  const [saleOpen, setSaleOpen] = useState(false);
  const [saleAmount, setSaleAmount] = useState("");
  const [saleProductId, setSaleProductId] = useState("");
  const [savingSale, setSavingSale] = useState(false);
  const [saleMsg, setSaleMsg] = useState("");

  // Resolve the session user from localStorage.
  useEffect(() => {
    const username = (localStorage.getItem("ops_matrix_username") || "").toLowerCase();
    const displayName = localStorage.getItem("ops_matrix_display_name") || username;
    const role = localStorage.getItem("user_role") || "";
    const rawTitle = localStorage.getItem("ops_matrix_display_title") || "";
    const title = rawTitle.toLowerCase();
    const extension =
      localStorage.getItem("ops_matrix_sip_extension") ||
      localStorage.getItem("ops_matrix_cloud_extension") ||
      "";
    // Full-inbox oversight: the system admin, the CRM manager (m_518), and any
    // call-center MANAGER (by role or job title) see every conversation and get the
    // brand/agent filters + start-any-number chat.
    const isManager = role === "admin" || role === "manager" || username === "m_518" || username === "dr.nessren" || username === "reem.youssif" || title.includes("manager") || title.includes("مدير");
    const seeAll = !scopedAgentUsername && isManager;
    setMe({
      username: scopedAgentUsername || username,
      displayName,
      seeAll,
      extension,
      jobTitle: rawTitle,
    });
  }, [scopedAgentUsername]);

  // Authoritative read-only check from the signed session (localStorage has no team).
  useEffect(() => {
    let alive = true;
    fetch("/api/auth/session")
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        const team = String(d?.team || "").toLowerCase();
        const ar = String(d?.agentRole || "").toLowerCase();
        setReadOnly(team === "campaign_monitor" || ar === "monitor");
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Monitor: when a chat opens, pull its STORED AI verdict (no cost). Cleared otherwise.
  useEffect(() => {
    if (!readOnly || !activePhone) {
      setAiAnalysis(null);
      return;
    }
    let alive = true;
    fetch(`/api/ai/analyze-conversation?phone=${encodeURIComponent(activePhone)}`)
      .then((r) => r.json())
      .then((j) => {
        if (alive) setAiAnalysis((j?.analysis as AiVerdict) ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [readOnly, activePhone]);

  async function runAiAnalysis() {
    if (!activePhone) return;
    setAiLoading(true);
    try {
      const res = await fetch("/api/ai/analyze-conversation", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: activePhone }),
      });
      const j = await res.json();
      if (j.ok) setAiAnalysis(j.analysis as AiVerdict);
    } catch {
      /* ignore */
    } finally {
      setAiLoading(false);
    }
  }

  async function callCustomer() {
    if (!active || !me?.extension) {
      setCallMsg(t("لا يوجد امتداد لهذا الموظف", "No SIP extension for this agent"));
      return;
    }
    setCalling(true);
    setCallMsg("");
    try {
      const res = await fetch("/api/voip/click2call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentExtension: me.extension, customerPhone: active.phone }),
      });
      const json = await res.json();
      setCallMsg(
        res.ok && json.ok
          ? t("📞 جاري الاتصال — هيرن على موبايلك الأول", "📞 Calling — your phone will ring first")
          : json.message || t("فشل بدء المكالمة", "Failed to start the call"),
      );
    } catch {
      setCallMsg(t("خطأ في الاتصال", "Call error"));
    } finally {
      setCalling(false);
      window.setTimeout(() => setCallMsg(""), 6000);
    }
  }

  // Moderation: hand the active customer to Technical Support (opens an Odoo
  // ticket, moves ownership to support, closes the sales opportunity).
  async function handoffActiveToSupport() {
    if (!active || handingOff) return;
    if (!window.confirm(t("تحويل هذا العميل لإدارة الدعم الفني؟", "Hand this customer to Technical Support?"))) return;
    setHandingOff(true);
    setSaleMsg("");
    try {
      // Moderation keeps its own handoff (it also closes the moderation deal);
      // the sales call center uses the generic call-center → support handoff.
      const endpoint =
        teamScope === "moderation" ? "/api/moderation/handoff" : "/api/whatsapp/handoff-support";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: active.phone, name: active.customer_name || undefined }),
      });
      const json = await res.json();
      setSaleMsg(
        res.ok && json.ok
          ? t(`🛠️ تم تحويل العميل للدعم الفني${json.ticketNumber ? ` — تذكرة ${json.ticketNumber}` : ""}`, `Handed to Technical Support${json.ticketNumber ? ` — ticket ${json.ticketNumber}` : ""}`)
          : json.error || t("فشل التحويل", "Handoff failed"),
      );
      await loadConversations();
    } catch {
      setSaleMsg(t("خطأ في التحويل", "Handoff error"));
    } finally {
      setHandingOff(false);
      window.setTimeout(() => setSaleMsg(""), 6000);
    }
  }

  // Support: this ticket is done — hand the customer back to whichever sales/
  // moderation agent owned them before the handoff (recorded the moment
  // support took over; see /lib/support-handoff). Support workspace only.
  async function resolveActiveCase() {
    if (!active || resolving) return;
    if (!window.confirm(t("تم حل المشكلة؟ المحادثة هترجع للإيجنت الأصلي.", "Resolved? This sends the conversation back to the original agent."))) return;
    setResolving(true);
    setSaleMsg("");
    try {
      const res = await fetch("/api/whatsapp/support-resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: active.phone }),
      });
      const json = await res.json();
      setSaleMsg(
        res.ok && json.ok
          ? t("✅ تم إرجاع المحادثة للإيجنت الأصلي", "Sent back to the original agent")
          : json.error || t("تعذّر الإرجاع", "Could not resolve"),
      );
      await loadConversations();
    } catch {
      setSaleMsg(t("خطأ في الإرجاع", "Resolve error"));
    } finally {
      setResolving(false);
      window.setTimeout(() => setSaleMsg(""), 6000);
    }
  }

  // Mark/unmark a customer as a HOT LEAD → the list pins them to the top.
  // Optimistic: flip locally first, then persist (revert on failure).
  /** Record what the customer said, with the agent's note. Empty key clears it. */
  async function saveLeadStatus(
    phone: string,
    key: LeadStatusKey | "",
    note: string,
    product = "",
    price = "",
  ) {
    setSavingStatus(true);
    const status = key || null;
    const text = key ? note.trim().slice(0, 160) : "";
    const bought = key === "purchased";
    const priceNumber = bought && price.trim() ? Number(price) : null;
    // Paint it immediately — the agent moves on to the next chat straight away.
    setConversations((prev) =>
      prev.map((c) =>
        c.phone === phone
          ? {
              ...c,
              lead_status: status,
              lead_note: text || null,
              lead_status_by: me?.username ?? null,
              purchase_product: bought ? product.trim() || null : null,
              purchase_price: bought ? priceNumber : null,
              purchase_at: bought ? new Date().toISOString() : null,
            }
          : c,
      ),
    );
    try {
      const res = await fetch("/api/whatsapp/inbox/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone,
          status,
          note: text,
          ...(bought ? { product: product.trim(), price: priceNumber } : {}),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.ok === false) {
        setSendError(errorText(json?.error, t("تعذّر حفظ حالة الليد", "Could not save the lead status")));
        await loadConversations();   // put back whatever the server really holds
      } else {
        setStatusOpen(false);
      }
    } catch {
      setSendError(t("تعذّر حفظ حالة الليد", "Could not save the lead status"));
      await loadConversations();
    } finally {
      setSavingStatus(false);
    }
  }

  async function toggleHot(phone: string, next: boolean) {
    setConversations((prev) => prev.map((c) => (c.phone === phone ? { ...c, hot_lead: next } : c)));
    try {
      const res = await fetch("/api/whatsapp/inbox/hot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, hot: next }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "failed");
    } catch {
      setConversations((prev) => prev.map((c) => (c.phone === phone ? { ...c, hot_lead: !next } : c)));
    }
  }

  // Save the customer's name → shows the SAME in this chat AND in Odoo (partner +
  // leads). Optimistic locally, persisted server-side.
  async function saveCustomerName(phone: string, name: string) {
    const clean = name.trim();
    setEditingName(false);
    if (!clean) return;
    setSavingName(true);
    setConversations((prev) => prev.map((c) => (c.phone === phone ? { ...c, customer_name: clean } : c)));
    try {
      await fetch("/api/whatsapp/customer-name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, name: clean }),
      });
    } catch {
      /* best-effort */
    } finally {
      setSavingName(false);
    }
  }

  // When the admin starts a chat with a brand-new number, there is no conversation
  // row yet — fall back to a synthetic one so the thread + reply box still open.
  const active =
    conversations.find((c) => c.phone === activePhone) ??
    (activePhone
      ? {
          phone: activePhone,
          customer_name: null,
          last_message: "",
          last_message_at: null,
          unread_count: 0,
          status: "open",
          owner_username: null,
          owner_name: null,
          line_brand: defaultBrand ?? null,
          instance: null,
          is_group: false,
          locked_by: null,
          locked_by_name: null,
          hot_lead: false,
        }
      : null);

  /**
   * Resolve a conversation's brand for the brand filter. The conversation's OWN
   * instance is the ground truth of which line the customer is actually on —
   * trust it first. Shared-inbox lines (Melsya's own number, answered by
   * Birdie-brand agents too) break if this instead trusted the owning agent's
   * `brand` field, which is wrong for exactly those agents: filtering by
   * "Melsya" used to miss every lead owned by a Birdie-brand agent even though
   * it arrived on Melsya's number. Falls back to the agent/stored line_brand
   * only when there's no instance info at all (e.g. a brand-new synthetic row).
   */
  function conversationBrand(c: InboxConversation): string {
    const real = realBrandForInstance(c.instance);
    if (real) return real;
    const owner = (c.owner_username || "").toLowerCase();
    const agentBrand = agents.find((a) => a.username.toLowerCase() === owner)?.brand;
    return String(agentBrand || c.line_brand || "").toLowerCase();
  }

  // Hide a conversation from the VIEW only (data stays in the DB). Persisted per
  // browser so it stays hidden across refreshes; requires the admin delete password.
  function persistHidden(next: Set<string>) {
    setHiddenPhones(next);
    try {
      localStorage.setItem("megachat_hidden_phones", JSON.stringify([...next]));
    } catch {
      /* ignore */
    }
  }

  async function confirmDeleteConversation() {
    if (!active) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const res = await fetch("/api/admin/verify-delete-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: deletePw }),
      });
      const json = await res.json();
      if (!json.ok) {
        setDeleteError(t("باسورد الأدمن غير صحيح", "Wrong admin password"));
        return;
      }
      const next = new Set(hiddenPhones);
      next.add(active.phone);
      persistHidden(next);
      setActivePhone(null);
      setMessages([]);
      setDeleteOpen(false);
      setDeletePw("");
    } catch {
      setDeleteError(t("تعذّر التحقق", "Verification failed"));
    } finally {
      setDeleting(false);
    }
  }

  // Admin: open a chat with any typed number, even if no conversation exists yet.
  function startNewChatFromSearch() {
    const digits = search.replace(/\D/g, "");
    if (digits.length < 8) return;
    const phone = normalizeWhatsAppPhone(digits) || digits;
    openConversation(phone);
    setSearch("");
  }

  // Load the APPROVED templates the agent may open a new chat with.
  async function loadTemplatesOnce() {
    if (tplList.length) return;
    try {
      const r = await fetch("/api/whatsapp/cloud/templates", { cache: "no-store" });
      const j = await r.json();
      if (j.ok) {
        // The API already reports each template's variable count as `varCount` (the number
        // of {{n}} placeholders). We must send EXACTLY that many params or Meta rejects it.
        const list = (j.templates || []).map((x: { name: string; language: string; varCount?: number }) => ({
          name: x.name,
          language: x.language,
          params: Number(x.varCount) || 0,
        }));
        setTplList(list);
        if (list.length === 1) setTplSel(list[0].name);
      }
    } catch {
      /* ignore */
    }
  }

  // "Start a conversation" (2026-11-24): the same flow as the phone app — the server says
  // who has the customer and which lines this agent may use (components/new-chat-dialog).
  // null = closed; a string = open, with that number filled in.
  const [newChatPhone, setNewChatPhone] = useState<string | null>(null);

  function openNewTemplateChat() {
    setTplErr("");
    setTplOpen(true);
    void loadTemplatesOnce();
  }

  async function sendNewTemplateChat() {
    const digits = tplPhone.replace(/\D/g, "");
    if (digits.length < 8) { setTplErr(t("اكتب رقم صحيح", "Enter a valid number")); return; }
    if (!tplSel) { setTplErr(t("اختر قالباً", "Choose a template")); return; }
    setTplBusy(true);
    setTplErr("");
    try {
      const tpl = tplList.find((x) => x.name === tplSel);
      const lang = tpl?.language || "ar";
      // Send EXACTLY as many variables as the template needs — the first is the customer
      // name (or a friendly fallback so the required {{1}} is never empty), and any extra
      // slots reuse it. This fixes Meta's "localizable_params (0) != expected (1)" error.
      const need = tpl?.params || 0;
      const greetName = tplName.trim() || t("عميلنا العزيز", "there");
      const variables = Array.from({ length: need }, () => greetName);
      const r = await fetch("/api/whatsapp/cloud/send-template", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: digits,
          brand: tplBrand || undefined,
          templateName: tplSel,
          language: lang,
          variables,
          agentId: me?.username,
          agentName: me?.displayName,
        }),
      });
      const j = await r.json();
      if (!r.ok || !j.ok) { setTplErr(j.error || t("فشل الإرسال", "Send failed")); return; }
      setTplOpen(false);
      setTplPhone("");
      setTplName("");
      await loadConversations();
      openConversation(normalizeWhatsAppPhone(digits) || digits);
    } catch {
      setTplErr(t("تعذّر الإرسال — تأكد من الاتصال", "Send failed — check the connection"));
    } finally {
      setTplBusy(false);
    }
  }

  // Fixed product lines for the admin brand filter. Moderation only sells Birdie &
  // Melsya, so Sanad is not offered there.
  const brandOptions: { value: string; label: string }[] =
    // Support has exactly one line and must never be able to pick another, so the
    // switcher collapses to it.
    teamScope === "birdie_support"
      ? [{ value: "birdie_support", label: t("الدعم الفني — بيردي", "Birdie Tech Support") }]
      : [
          ...(teamScope === "moderation" ? [] : [{ value: "sanad", label: t("سند", "Sanad") }]),
          { value: "birdie", label: "Birdie" },
          { value: "melsya", label: "Melsya" },
        ];

  const saleCurrency: "EGP" | "SAR" = active?.line_brand === "sanad" ? "EGP" : "SAR";
  const saleSymbol = saleCurrency === "SAR" ? (isAr ? "ر.س" : "SAR") : isAr ? "ج.م" : "EGP";
  const saleSource = teamScope === "moderation" ? "moderation" : "call_center";
  // Device/product options for the sale (Birdie/Melsya catalog).
  const saleProducts = productsForBrand(active?.line_brand || defaultBrand);

  async function recordSale() {
    if (!active) return;
    const amount = Number(String(saleAmount).replace(/[^\d.]/g, ""));
    if (!amount || amount <= 0) {
      setSaleMsg(t("اكتب مبلغ صحيح", "Enter a valid amount"));
      return;
    }
    setSavingSale(true);
    setSaleMsg("");
    try {
      const product = findProduct(saleProductId);
      const res = await fetch("/api/crm/opportunities/from-call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          currency: saleCurrency,
          customerName: active.customer_name || "",
          phone: active.phone,
          agentUsername: me?.username,
          source: saleSource,
          productId: product?.id || null,
          productName: product ? (isAr ? product.ar : product.en) : null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.message || t("تعذّر تسجيل البيع", "Could not record the sale"));
      // Birdie sales target tracker: log this sale as PENDING (counts once its
      // installation is confirmed) and refresh the agent's counter. Fire-and-forget
      // so it never blocks or fails the CRM record above.
      if (isBirdieSalesAgentView) {
        void fetch("/api/sales-targets/record", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone: active.phone,
            customerName: active.customer_name || "",
            productId: product?.id || null,
            productName: product ? (isAr ? product.ar : product.en) : null,
            amount,
            currency: saleCurrency,
            source: saleSource,
          }),
        }).catch(() => {});
        try {
          window.dispatchEvent(new Event("birdie-sale-recorded"));
        } catch {
          /* non-browser / event unsupported — ignore */
        }
      }
      setSaleMsg(t("💰 تم تسجيل البيع في الـ CRM", "💰 Sale recorded in the CRM"));
      setSaleAmount("");
      setSaleProductId("");
      setSaleOpen(false);
      window.setTimeout(() => setSaleMsg(""), 6000);
    } catch (e) {
      setSaleMsg(e instanceof Error ? e.message : t("تعذّر تسجيل البيع", "Could not record the sale"));
    } finally {
      setSavingSale(false);
    }
  }

  /* ---------------------------- data loading ---------------------------- */

  // List-load bookkeeping (2026-11-19):
  // - in flight: a POLL never starts while another list request is still
  //   running. A slow server used to receive a fresh 500-row request from every
  //   tab every 12 s on top of the ones it had not answered yet.
  // - latest wins: only the newest request's answer is applied, so a poll that
  //   lands after an action's own reload cannot put the older list back.
  // - unchanged: an answer identical to the last one, applied to a list nobody
  //   has touched since, keeps the very same array, so React skips re-rendering
  //   hundreds of rows for nothing. Most polls change nothing.
  const listInFlightRef = useRef(0);
  const listRequestIdRef = useRef(0);
  // True while a sidebar workspace (dashboard, campaigns, agents, Snapchat leads)
  // fills the screen instead of the chat: the list and thread polls rest then,
  // and catch up the moment the chat comes back (see the effect next to navItems).
  const extraShownRef = useRef(false);
  const lastListRef = useRef<{ key: string; text: string; open: string | null; applied: InboxConversation[] | null }>({
    key: "",
    text: "",
    open: null,
    applied: null,
  });

  const loadConversations = useCallback(async (opts?: { poll?: boolean }) => {
    if (!me) return;
    if (opts?.poll && listInFlightRef.current > 0) return;
    const params = new URLSearchParams();
    if (me.seeAll) params.set("all", "1");
    else params.set("agent", me.username);
    if (teamScope) params.set("team", teamScope);
    if (searchQuery.trim()) params.set("search", searchQuery.trim());
    if (isHudaLight) params.set("excludeGroups", "1");
    const key = params.toString();
    const requestId = ++listRequestIdRef.current;
    listInFlightRef.current += 1;
    // A list request that never answers must not hold back the polls behind it
    // (they wait for it, above): it is given up after 30 s.
    const controller = new AbortController();
    const abortTimer = window.setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetch(`/api/whatsapp/inbox?${key}`, { signal: controller.signal });
      const text = await res.text();
      if (requestId !== listRequestIdRef.current) return;
      // The chat on screen is being read: a list answer that was already on its
      // way when it was opened must not bring its unread badge back.
      const openPhone = activePhoneRef.current;
      const unchanged =
        key === lastListRef.current.key && text === lastListRef.current.text && openPhone === lastListRef.current.open;
      const json = JSON.parse(text);
      if (json.ok) {
        // Pick up any runtime line marks (moderation backup lines) so their chips
        // draw in their own colour. Static brand tags are unaffected.
        if (json.lineTags) registerNumberTags(json.lineTags);
        // This always asks for page 0 (no offset) — the 12s poll and every other
        // caller of this function never paginate. Replacing the array outright
        // would therefore drop whatever "Load more" had appended beyond page 0,
        // so merge instead: the fresh page wins for every phone it contains, and
        // any phone "Load more" added that isn't in THIS fresh page is kept,
        // appended after it (same approach the server's own merge uses).
        const answer: InboxConversation[] = json.conversations || [];
        const fresh = openPhone
          ? answer.map((c) => (c.phone === openPhone && c.unread_count ? { ...c, unread_count: 0 } : c))
          : answer;
        setConversations((prev) => {
          if (unchanged && prev === lastListRef.current.applied) return prev;
          const freshPhones = new Set(fresh.map((c) => c.phone));
          const extras = prev.filter((c) => loadMorePhonesRef.current.has(c.phone) && !freshPhones.has(c.phone));
          const next = extras.length ? fresh.concat(extras) : fresh;
          lastListRef.current.applied = next;
          return next;
        });
        lastListRef.current.key = key;
        lastListRef.current.text = text;
        lastListRef.current.open = openPhone;
        setHasMore(Boolean(json.hasMore));
      }
    } catch {
      /* ignore (an abort after 30 s lands here too) */
    } finally {
      window.clearTimeout(abortTimer);
      listInFlightRef.current = Math.max(0, listInFlightRef.current - 1);
      setLoadingList(false);
    }
  }, [me, searchQuery, teamScope, isHudaLight]);

  // "Load more": the agent's book can hold more conversations than the page-0
  // window above ever returns, so this asks the SAME inbox query for the page
  // right after what's already loaded, and appends it. The 12s poll is left
  // untouched and keeps asking for page 0 only.
  const loadMoreConversations = useCallback(async () => {
    if (!me || loadingMore) return;
    setLoadingMore(true);
    const params = new URLSearchParams();
    if (me.seeAll) params.set("all", "1");
    else params.set("agent", me.username);
    if (teamScope) params.set("team", teamScope);
    if (searchQuery.trim()) params.set("search", searchQuery.trim());
    if (isHudaLight) params.set("excludeGroups", "1");
    params.set("offset", String(conversations.length));
    try {
      const res = await fetch(`/api/whatsapp/inbox?${params.toString()}`);
      const json = await res.json();
      if (json.ok) {
        const extra: InboxConversation[] = json.conversations || [];
        setConversations((prev) => {
          const existing = new Set(prev.map((c) => c.phone));
          const newOnes = extra.filter((c) => !existing.has(c.phone));
          for (const c of newOnes) loadMorePhonesRef.current.add(c.phone);
          return newOnes.length ? prev.concat(newOnes) : prev;
        });
        setHasMore(Boolean(json.hasMore));
      }
    } catch {
      /* ignore */
    } finally {
      setLoadingMore(false);
    }
  }, [me, searchQuery, teamScope, conversations.length, loadingMore, isHudaLight]);

  // Bumped on every loadThread call so a reply that lands out of order can tell
  // it is stale. Without this, a background poll fired just before a send could
  // resolve just AFTER that send's own post-send reload and overwrite the fresh
  // list with the old one — the just-sent message would vanish until the next
  // 12s poll caught up and put it back. Only the response matching the latest
  // dispatched call is ever applied.
  const threadRequestIdRef = useRef(0);
  // The last thread answer applied, so a background refresh that brings nothing
  // new keeps the same messages array and the thread does not re-render.
  const lastThreadRef = useRef<{ phone: string; text: string; applied: ThreadMessage[] | null }>({
    phone: "",
    text: "",
    applied: null,
  });

  const loadThread = useCallback(async (phone: string, background = false) => {
    const requestId = ++threadRequestIdRef.current;
    if (!background) {
      setLoadingThread(true);
      // A freshly opened chat starts locked until the server says its reply line
      // has no 24h rule — never carry the previous chat's answer over.
      setReplyLineFree(false);
      // Agent opened the chat -> (1) send a WhatsApp read receipt so the customer
      // sees the blue ✓✓, and (2) mark our conversation read so its inbound popup
      // never fires again for a chat the agent already opened. Fire-and-forget.
      void fetch("/api/whatsapp/mark-read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      }).catch(() => null);
      void fetch("/api/whatsapp/conversations/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      }).catch(() => null);
    }
    try {
      // Ask for the support half of the thread when we ARE the support workspace;
      // the server still verifies the session before honouring it.
      const scope = teamScope === "birdie_support" ? "&scope=birdie_support" : "";
      const res = await fetch(
        `/api/whatsapp/history/messages?phone=${encodeURIComponent(phone)}${scope}`,
      );
      const text = await res.text();
      const sameThread =
        background && lastThreadRef.current.phone === phone && lastThreadRef.current.text === text;
      const json = JSON.parse(text);
      if (json.ok && activePhoneRef.current === phone && requestId === threadRequestIdRef.current) {
        // Was the agent already at the bottom BEFORE we swapped the messages in?
        // Measure first: once React re-renders, the old scroll position is gone.
        //
        // The thread refreshes itself every few seconds. It used to jump to the
        // newest message on every one of those refreshes, which yanked the view
        // away from whoever had scrolled up to read something — mid-sentence, with
        // no way to stop it. Now a refresh only follows the conversation down when
        // the agent is already standing at the bottom; opening a conversation still
        // lands on the newest message, as it should.
        const el = threadRef.current;
        const atBottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        setMessages((prev) => {
          if (sameThread && prev === lastThreadRef.current.applied) return prev;
          const next = json.messages || [];
          lastThreadRef.current.applied = next;
          return next;
        });
        lastThreadRef.current.phone = phone;
        lastThreadRef.current.text = text;
        // null = the server could not tell; keep the current state.
        if (json.replyLine) setReplyLineFree(Boolean(json.replyLine.freeReply));
        if (!background || atBottom) {
          requestAnimationFrame(() => {
            threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight });
          });
        }
      }
    } catch {
      /* ignore */
    } finally {
      if (!background) setLoadingThread(false);
    }
  }, [teamScope]);

  // managementOnly: the page shows its management workspace only, so the inbox list is
  // never loaded at all (the 12 s poll already rests while an extra is on screen).
  useEffect(() => {
    if (me && !managementOnly) loadConversations();
  }, [me, loadConversations, managementOnly]);

  // Snapchat lead feed. One call decides whether this user may see the tab at all
  // (the route answers 403 for everyone below monitor), and the same call fills it.
  const loadSnapLeads = useCallback(async (background = false) => {
    if (!background) setSnapLoading(true);
    try {
      const res = await fetch("/api/snapchat/leads", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        setCanSeeSnapLeads(false);
        return;
      }
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || "failed");
      setCanSeeSnapLeads(true);
      setSnapLeads(json.leads || []);
      setSnapError(null);
    } catch {
      setSnapError("load_failed");
    } finally {
      if (!background) setSnapLoading(false);
    }
  }, []);

  useEffect(() => {
    if (me && !managementOnly) void loadSnapLeads();
  }, [me, loadSnapLeads, managementOnly]);

  // Refresh while the tab is open, so leads appear as Snap delivers them.
  useEffect(() => {
    if (view !== "snapchat" || !canSeeSnapLeads) return;
    const id = setInterval(() => void loadSnapLeads(true), 20000);
    return () => clearInterval(id);
  }, [view, canSeeSnapLeads, loadSnapLeads]);

  // Restore the admin's view-only hidden conversations.
  useEffect(() => {
    try {
      const raw = localStorage.getItem("megachat_hidden_phones");
      if (raw) setHiddenPhones(new Set(JSON.parse(raw) as string[]));
    } catch {
      /* ignore */
    }
  }, []);

  // Registered agents (for the assign + agent-filter dropdowns). In a team-scoped
  // inbox (e.g. moderation), only that team's agents are listed.
  useEffect(() => {
    if (managementOnly) return;
    const url = `/api/call-center/agents?activeOnly=1${teamScope ? `&team=${teamScope}` : ""}`;
    fetch(url)
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) {
          setAgents(
            (j.agents || [])
              .filter((a: { role?: string }) => a.role !== "manager")
              .map((a: { username: string; display_name: string; brand: string | null }) => ({
                username: a.username,
                display_name: a.display_name,
                brand: a.brand,
              })),
          );
        }
      })
      .catch(() => {});
  }, [teamScope, managementOnly]);

  async function assignTo(username: string | null) {
    if (!active || !me) return;
    setAssigning(true);
    try {
      const res = await fetch("/api/whatsapp/inbox/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: active.phone,
          agentUsername: username,
          assignedBy: me.username,
          customerName: active.customer_name || undefined,
        }),
      });
      const json = await res.json();
      if (json.ok) {
        const owner = json.owner as { owner_username?: string; owner_name?: string; line_brand?: string } | null;
        setConversations((prev) =>
          prev.map((c) =>
            c.phone === active.phone
              ? {
                  ...c,
                  owner_username: owner?.owner_username ?? null,
                  owner_name: owner?.owner_name ?? null,
                  line_brand: owner?.line_brand ?? c.line_brand,
                }
              : c,
          ),
        );
      }
    } catch {
      /* ignore */
    } finally {
      setAssigning(false);
    }
  }

  // Poll every 12s for new conversations + refresh the open thread.
  //
  // 2026-11-19, to take load off the server and off the agents' own machines:
  // - A hidden tab (another tab in front, window minimised) polls nothing and
  //   catches up the moment it is shown again. The lock heartbeat has its own
  //   timer and keeps running, so a chat the agent has open stays theirs.
  // - With a chat open, an AGENT's list refreshes every third tick (~36 s) while
  //   the open THREAD keeps its 12 s; their new messages still show up straight
  //   away through the inbound alerts, which poll on their own. Managers and the
  //   monitor get no such alerts for team or unassigned arrivals, so their list
  //   keeps refreshing every tick. Neither does the Technical Support team (a
  //   shared queue, nobody owns its customers), so since 2 Dec 2026 its list keeps
  //   every tick too: a customer writing again while the agent is in another chat
  //   shows as unread within 12 s, not 36. A handful of agents, so little load.
  // - Coming back to the tab catches up at once, but not more than once per 12 s,
  //   so switching back and forth does not multiply the requests.
  useEffect(() => {
    if (!me) return;
    let tick = 0;
    let lastRefreshAt = 0;
    const listEveryTick = Boolean(me.seeAll) || readOnly || teamScope === "birdie_support";
    const refresh = (withList: boolean) => {
      lastRefreshAt = Date.now();
      if (withList || listEveryTick || !activePhoneRef.current) void loadConversations({ poll: true });
      if (activePhoneRef.current) {
        loadThread(activePhoneRef.current, true);
        // Keep this conversation marked read for as long as it stays open.
        // mark-read (the initial click) only fires once, but new inbound
        // messages keep bumping unread_count server-side even while the agent
        // is actively looking at them — nothing ever cleared it again, so a
        // manager/monitor reading the raw count (not this agent's own screen)
        // saw a chat as "unread" that the agent had been replying to the whole
        // time. The WhatsApp read-receipt (the customer's blue ✓✓) stays a
        // one-time thing on open — repeating it here would be pure extra API
        // calls for no visible change on their side.
        void fetch("/api/whatsapp/conversations/read", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: activePhoneRef.current }),
        }).catch(() => null);
      }
    };
    const timer = window.setInterval(() => {
      if (document.hidden || extraShownRef.current) return;
      tick += 1;
      refresh(tick % 3 === 0);
    }, 12_000);
    const onVisibility = () => {
      if (document.hidden || extraShownRef.current || Date.now() - lastRefreshAt < 12_000) return;
      tick = 0;
      refresh(true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [me, loadConversations, loadThread, readOnly, teamScope]);

  // The line a conversation belongs to — the lock key alongside the phone.
  function instanceForPhone(phone: string): string {
    const c = conversations.find((x) => x.phone === phone);
    return (c?.instance || "").toLowerCase();
  }

  async function callLock(phone: string, action: "acquire" | "heartbeat" | "release") {
    try {
      const res = await fetch("/api/whatsapp/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, instance: instanceForPhone(phone), action }),
      });
      return (await res.json()) as { ok: boolean; held?: boolean; lockedByName?: string | null };
    } catch {
      return { ok: false };
    }
  }

  function openConversation(phone: string) {
    // Leaving the previous conversation frees its lock for the other agent.
    const prev = activePhoneRef.current;
    if (prev && prev !== phone) void callLock(prev, "release");

    setActivePhone(phone);
    setMessages([]);
    setSendError("");
    setLock(null);
    setEditingName(false);
    // An edit in progress belongs to the chat it was started in.
    if (editing) setComposer("");
    setEditing(null);
    setReactPicker(null);
    setForwardMsg(null);
    setQuickOpen(false);
    loadThread(phone);
    setConversations((prevList) => prevList.map((c) => (c.phone === phone ? { ...c, unread_count: 0 } : c)));

    // Reverse sync: if this chat shows no name, pull one entered in Odoo (or saved
    // earlier) so WhatsApp mirrors the CRM. Fills only when empty — never overrides.
    void (async () => {
      try {
        const r = await fetch(`/api/whatsapp/customer-name?phone=${encodeURIComponent(phone)}`);
        const j = await r.json();
        if (j.ok && j.name) {
          setConversations((prev) =>
            prev.map((c) => (c.phone === phone && !c.customer_name ? { ...c, customer_name: j.name } : c)),
          );
        }
      } catch {
        /* best-effort */
      }
    })();

    void callLock(phone, "acquire").then((r) => {
      if (activePhoneRef.current === phone && r.ok) {
        setLock({ held: Boolean(r.held), byName: r.lockedByName ?? null });
      }
    });
  }

  // Global message search — look up a keyword across every stored message body.
  async function runMessageSearch() {
    const q = msgSearch.trim();
    if (q.length < 2) {
      setMsgResults(null);
      return;
    }
    setMsgSearching(true);
    try {
      const res = await fetch(`/api/whatsapp/history/search?q=${encodeURIComponent(q)}`);
      const j = await res.json();
      setMsgResults(j.ok ? (j.results as MessageSearchHit[]) : []);
    } catch {
      setMsgResults([]);
    } finally {
      setMsgSearching(false);
    }
  }

  // Open a chat from a search hit — inject it into the list first so its name/line
  // show even if it isn't in the currently loaded page, then open the thread.
  function openSearchHit(hit: MessageSearchHit) {
    setConversations((prev) =>
      prev.some((c) => c.phone === hit.phone)
        ? prev
        : [
            {
              phone: hit.phone,
              customer_name: hit.customer_name,
              last_message: hit.snippet,
              last_message_at: hit.matched_at,
              unread_count: 0,
              status: "open",
              owner_username: null,
              owner_name: null,
              line_brand: hit.line_brand,
              instance: null,
              is_group: false,
              locked_by: null,
              locked_by_name: null,
              hot_lead: false,
            },
            ...prev,
          ],
    );
    setView("inbox");
    openConversation(hit.phone);
    setMsgResults(null);
    setMsgSearch("");
  }

  /**
   * Open a chat from the list's own word search. The search text stays, like
   * WhatsApp, so the agent can go through the hits one after another; the chat
   * opens on the matching message.
   */
  function openWordHit(hit: MessageSearchHit) {
    setConversations((prev) =>
      prev.some((c) => c.phone === hit.phone)
        ? prev
        : [
            {
              phone: hit.phone,
              customer_name: hit.customer_name,
              last_message: hit.snippet,
              last_message_at: hit.matched_at,
              unread_count: 0,
              status: "open",
              owner_username: null,
              owner_name: null,
              line_brand: hit.line_brand,
              instance: hit.instance ?? null,
              is_group: false,
              locked_by: null,
              locked_by_name: null,
              hot_lead: false,
            },
            ...prev,
          ],
    );
    openConversation(hit.phone);
    setPendingJump({ phone: hit.phone, q: searchQuery || search, messageId: hit.message_id });
  }

  /** Leave the open chat (its lock goes to whoever opens it next). */
  function closeConversation() {
    const prev = activePhoneRef.current;
    if (prev) void callLock(prev, "release");
    activePhoneRef.current = null;
    setActivePhone(null);
    setMessages([]);
    setReplyTo(null);
    if (editing) setComposer("");
    setEditing(null);
    setReactPicker(null);
  }

  /**
   * Technical Support: "Mark as unread", in the system only — WhatsApp is not
   * told. The chat closes (an open chat keeps marking itself read) and waits in
   * the Unread tab; opening it again reads it as usual.
   */
  async function markConversationUnread(phone: string) {
    setRowMenu(null);
    if (activePhoneRef.current === phone) closeConversation();
    setConversations((prev) =>
      prev.map((c) => (c.phone === phone ? { ...c, unread_count: Math.max(1, Number(c.unread_count) || 0) } : c)),
    );
    try {
      const res = await fetch("/api/whatsapp/conversations/unread", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.ok === false) {
        setSendError(errorText(json?.error, t("تعذّر تعليم المحادثة كغير مقروءة", "Could not mark the chat as unread")));
        await loadConversations();
      }
    } catch {
      setSendError(t("تعذّر تعليم المحادثة كغير مقروءة", "Could not mark the chat as unread"));
      await loadConversations();
    }
  }

  /** The other way round, without opening the chat (no read receipt to the customer). */
  async function markConversationRead(phone: string) {
    setRowMenu(null);
    setConversations((prev) => prev.map((c) => (c.phone === phone ? { ...c, unread_count: 0 } : c)));
    try {
      await fetch("/api/whatsapp/conversations/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
    } catch {
      /* the next refresh shows what the server holds */
    }
  }

  // Heartbeat while a conversation is open: keeps our hold alive (or tells us the
  // moment we win/lose it). The lock expires server-side ~45s after the last beat,
  // so a closed tab never keeps a conversation locked.
  useEffect(() => {
    if (!activePhone) return;
    const id = window.setInterval(async () => {
      const r = await callLock(activePhone, "heartbeat");
      if (activePhoneRef.current === activePhone && r.ok) {
        setLock({ held: Boolean(r.held), byName: r.lockedByName ?? null });
      }
    }, 20000);
    // Release on unmount / conversation switch / tab close.
    const release = () => {
      navigator.sendBeacon?.(
        "/api/whatsapp/lock",
        new Blob(
          [JSON.stringify({ phone: activePhone, instance: instanceForPhone(activePhone), action: "release" })],
          { type: "application/json" },
        ),
      );
    };
    window.addEventListener("beforeunload", release);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("beforeunload", release);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePhone]);

  /* ------------------------------- sending ------------------------------ */

  async function handleSend() {
    if (editing) {
      await saveEdit();
      return;
    }
    const text = composer.trim();
    if ((!text && !attachment) || !active || !me) return;
    // Someone else is on this conversation — don't even try (the server refuses too).
    if (lockedByOther && mode === "reply") {
      setSendError(
        t(
          `المحادثة مفتوحة حالياً مع ${lock?.byName || "موظف آخر"}`,
          `Conversation is open with ${lock?.byName || "another agent"}`,
        ),
      );
      return;
    }

    if (mode === "note") {
      if (!text) return;
      const note: LocalNote = {
        id: `n-${Date.now()}`,
        body: text,
        at: new Date().toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }),
        author: me.displayName,
      };
      setLocalNotes((prev) => ({ ...prev, [active.phone]: [...(prev[active.phone] || []), note] }));
      setComposer("");
      return;
    }

    setSending(true);
    setSendError("");
    const sentAttachment = attachment;
    // optimistic bubble
    const quoted = replyTo;
    const optimistic: ThreadMessage = {
      id: `tmp-${Date.now()}`,
      body: text || (sentAttachment ? `📎 ${sentAttachment.filename}` : ""),
      created_at: new Date().toISOString(),
      direction: "outbound",
      status: "sending",
      raw_payload: quoted?.wa_message_id ? { context: { id: quoted.wa_message_id } } : undefined,
    };
    setMessages((prev) => [...prev, optimistic]);
    setComposer("");
    setReplyTo(null);
    setAttachment(null);
    requestAnimationFrame(() => threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" }));

    try {
      const res = await fetch("/api/whatsapp/manual-send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: active.phone,
          message: text || undefined,
          mediaBase64: sentAttachment?.base64,
          mimeType: sentAttachment?.mimeType,
          filename: sentAttachment?.filename,
          agentId: me.username,
          agentName: me.displayName,
          customerName: active.customer_name || undefined,
          // Support always sends as "birdie_support", full stop — never the
          // conversation's own stored line_brand. Old/merged threads on this
          // line can carry a stale brand (e.g. "birdie") from before this
          // number existed, and trusting that would route the reply through
          // the general Cloud number instead of the support line, which has
          // no 24h window because it is not Cloud at all. See whatsapp-send.ts.
          brand: teamScope === "birdie_support" ? "birdie_support" : sendFromBrand || active.line_brand || defaultBrand || undefined,
          conversationInstance: active.instance || undefined,
          // WhatsApp quotes the original message when we pass its id; the API
          // already forwards this to the Cloud API as context.message_id.
          replyToWaMessageId: quoted?.wa_message_id || undefined,
        }),
      });
      const json = await res.json();
      if (res.status === 423) {
        // Lost the race between opening and sending — reflect the lock and stop.
        setLock({ held: false, byName: json.lockedByName ?? null });
        setSendError(errorText(json.error, t("المحادثة مفتوحة مع موظف آخر", "Conversation is open with another agent")));
        setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
        setComposer(text);
      } else if (!res.ok || json.ok === false) {
        setSendError(errorText(json.error, t("فشل الإرسال — تأكد إن رقم الواتساب متصل", "Send failed — check the WhatsApp number is connected")));
        setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? { ...m, status: "failed" } : m)));
      } else {
        await loadThread(active.phone, true);
        await loadConversations();
      }
    } catch (err) {
      setSendError(err instanceof Error ? err.message : t("خطأ في الإرسال", "Send error"));
      setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? { ...m, status: "failed" } : m)));
    } finally {
      setSending(false);
    }
  }

  /** Copy a message's text. navigator.clipboard needs a secure context; the
   *  textarea fallback keeps it working on plain HTTP and older mobile browsers. */
  async function copyMessage(m: ThreadMessage) {
    const text = (m.body || "").trim();
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopiedId(m.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === m.id ? null : cur)), 1400);
    } catch {
      setSendError(t("تعذّر النسخ", "Copy failed"));
    }
  }

  /* ------------------------- edit (WhatsApp's "Edit") ------------------------ */

  /**
   * Our own text message, sent from the system by this agent, on an Evolution
   * line, under 15 minutes old. Meta's Cloud API cannot edit a message at all.
   * The server checks every one of these again.
   */
  function canEditMessage(m: ThreadMessage): boolean {
    if (readOnly || !me || lockedByOther) return false;
    if (String(m.direction || "").toLowerCase() === "inbound") return false;
    if (!m.wa_message_id || m.status === "failed" || m.status === "sending") return false;
    const rp = m.raw_payload || {};
    if (rp.media || rp.media_kind || rp.location) return false;
    if (rp.provider !== "evolution") return false;
    if (String(rp.sent_by || "").toLowerCase() !== me.username.toLowerCase()) return false;
    return nowTick - new Date(m.created_at).getTime() < EDIT_WINDOW_MS;
  }

  function startEdit(m: ThreadMessage) {
    setMode("reply");
    setReplyTo(null);
    setAttachment(null);
    setSendError("");
    setEditing(m);
    setComposer(m.body || "");
    requestAnimationFrame(() => {
      const box = composerRef.current;
      if (box) {
        box.focus();
        box.setSelectionRange(box.value.length, box.value.length);
      }
    });
  }

  function cancelEdit() {
    setEditing(null);
    setComposer("");
  }

  async function saveEdit() {
    const target = editing;
    const text = composer.trim();
    if (!target || !text || !active) return;
    if (text === (target.body || "").trim()) {
      cancelEdit();
      return;
    }
    if (Date.now() - new Date(target.created_at).getTime() >= EDIT_WINDOW_MS) {
      setSendError(t("عدّت 15 دقيقة على الرسالة — واتساب مبيسمحش بتعديلها", "More than 15 minutes have passed — WhatsApp no longer allows editing it"));
      return;
    }
    setSending(true);
    setSendError("");
    // Show it straight away, as WhatsApp does; put it back if the edit is refused.
    const before = target;
    const editedAt = new Date().toISOString();
    setMessages((prev) =>
      prev.map((m) =>
        m.id === target.id
          ? {
              ...m,
              body: text,
              raw_payload: {
                ...(m.raw_payload || {}),
                edited_at: editedAt,
                original_body: m.raw_payload?.original_body ?? m.body,
              },
            }
          : m,
      ),
    );
    setEditing(null);
    setComposer("");
    try {
      const res = await fetch("/api/whatsapp/message/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: target.id, text }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.ok === false) {
        setMessages((prev) => prev.map((m) => (m.id === before.id ? before : m)));
        setSendError(errorText(json?.error, t("تعذّر تعديل الرسالة", "Could not edit the message")));
      } else if (json?.message?.id) {
        const saved = json.message as ThreadMessage;
        setMessages((prev) => prev.map((m) => (m.id === saved.id ? { ...m, ...saved } : m)));
      }
    } catch {
      setMessages((prev) => prev.map((m) => (m.id === before.id ? before : m)));
      setSendError(t("تعذّر تعديل الرسالة", "Could not edit the message"));
    } finally {
      setSending(false);
    }
  }

  /* ------------------------------- reactions ------------------------------- */

  /** A real WhatsApp message on a known line, inside the window the composer obeys. */
  function canReactTo(m: ThreadMessage): boolean {
    if (readOnly || !me || lockedByOther) return false;
    if (!m.wa_message_id || m.status === "failed" || m.status === "sending") return false;
    if (!m.raw_payload?.instance) return false;
    return replyLineFree || serviceWindow(messages).open;
  }

  /** Send a reaction; the one we already put there takes it back (WhatsApp's toggle). */
  async function sendReaction(m: ThreadMessage, emoji: string) {
    setReactPicker(null);
    const previous = m.raw_payload?.agent_reaction || "";
    const next = previous === emoji ? "" : emoji;
    const paint = (value: string) =>
      setMessages((prev) =>
        prev.map((x) => {
          if (x.id !== m.id) return x;
          const rp = { ...(x.raw_payload || {}) };
          if (value) {
            rp.agent_reaction = value;
            rp.agent_reaction_by = me?.username ?? null;
          } else {
            delete rp.agent_reaction;
            delete rp.agent_reaction_by;
          }
          return { ...x, raw_payload: rp };
        }),
      );
    paint(next);
    try {
      const res = await fetch("/api/whatsapp/message/react", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: m.id, emoji: next }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.ok === false) {
        paint(previous);
        setSendError(errorText(json?.error, t("تعذّر إرسال الريأكشن", "Could not send the reaction")));
      }
    } catch {
      paint(previous);
      setSendError(t("تعذّر إرسال الريأكشن", "Could not send the reaction"));
    }
  }

  /* ---------------------- quick replies (support only) ---------------------- */

  const canQuickReply = teamScope === "birdie_support" && !readOnly;
  // "/" at the start of the message, on one line, opens the list filtered by what follows.
  const slashMode = canQuickReply && mode === "reply" && !editing && /^\/[^\n]*$/.test(composer) && composer !== slashDismissed;
  const quickPanelOpen = canQuickReply && mode === "reply" && !editing && (quickOpen || slashMode);
  const quickList: QuickReply[] = quickPanelOpen ? searchQuickReplies(slashMode ? composer.slice(1) : quickQuery) : [];

  /** Write the chosen reply into the composer; the agent can still edit it before sending. */
  function pickQuickReply(r: QuickReply) {
    const current = composer;
    const next = !current.trim() || /^\/[^\n]*$/.test(current) ? r.text : `${current.replace(/\s+$/, "")}\n${r.text}`;
    setComposer(next);
    setQuickOpen(false);
    setQuickQuery("");
    setQuickIndex(0);
    setSlashDismissed(null);
    requestAnimationFrame(() => {
      const box = composerRef.current;
      if (box) {
        box.focus();
        box.setSelectionRange(next.length, next.length);
      }
    });
  }

  // The list opened from its button closes on a click anywhere else.
  useEffect(() => {
    if (!quickOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (quickPanelRef.current?.contains(target) || quickButtonRef.current?.contains(target)) return;
      setQuickOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [quickOpen]);

  // The composer grows with its text (up to its max height, then scrolls), so a
  // reply of several lines - a quick reply, a pasted address - is read whole
  // before it is sent.
  useEffect(() => {
    const box = composerRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 112)}px`;
  }, [composer]);

  /* ------------------------- forward (WhatsApp's) -------------------------- */

  /** Anything with content: a text, a photo, a video, a file, a voice note. */
  function canForward(m: ThreadMessage): boolean {
    if (readOnly || !me || m.id.startsWith("tmp-") || m.status === "failed" || m.status === "sending") return false;
    const rp = m.raw_payload || {};
    if (rp.media || (rp.media_kind === "audio" && rp.media_data_url)) return true;
    const body = (m.body || "").trim();
    return Boolean(body) && body !== "(no text)" && !/^\[.+\]$/.test(body);
  }

  /** The one line the forward dialog shows for what is being sent. */
  function forwardPreview(m: ThreadMessage): string {
    const rp = m.raw_payload || {};
    const caption = /^\[.+\]$/.test((m.body || "").trim()) ? "" : (m.body || "").trim();
    const kind = String(rp.media?.kind || (rp.media_kind === "audio" ? "audio" : "")).toLowerCase();
    const label =
      kind === "image" || kind === "sticker" ? t("📷 صورة", "📷 Photo")
      : kind === "video" ? t("🎬 فيديو", "🎬 Video")
      : kind === "audio" ? t("🎤 رسالة صوتية", "🎤 Voice message")
      : kind ? `📄 ${rp.media?.filename || t("ملف", "File")}`
      : "";
    return [label, caption].filter(Boolean).join(" — ") || t("رسالة", "Message");
  }

  /** The line a forward stays on: this chat's own, else the message's. */
  const forwardLine = (forwardMsg ? (active?.instance || forwardMsg.raw_payload?.instance || "") : "").toLowerCase();

  /** The other customers of the same line, newest first (groups and hidden chats left out). */
  const forwardCandidates = (() => {
    if (!forwardMsg) return [];
    const seen = new Set<string>();
    return conversations.filter((c) => {
      if (c.is_group || c.phone === active?.phone || hiddenPhones.has(c.phone) || seen.has(c.phone)) return false;
      if (forwardLine && String(c.instance || "").toLowerCase() !== forwardLine) return false;
      seen.add(c.phone);
      return true;
    });
  })();

  /** A file as base64, without the "data:...;base64," head. */
  function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  /**
   * Send the message on to each chosen chat through manual-send, one by one -
   * the same route a typed reply takes, so every rule it applies (the customer's
   * own line, the 24-hour window, the lock, the cooldown, the daily cap) applies
   * to a forward too. A file is fetched once from the media store and re-sent.
   */
  async function forwardMessage(
    m: ThreadMessage,
    phones: string[],
    report: (phone: string, status: ForwardStatus) => void,
  ): Promise<string | null> {
    if (!me) return t("سجّل دخول الأول", "Sign in first");
    const rp = m.raw_payload || {};
    const body = (m.body || "").trim();
    const caption = body && !/^\[.+\]$/.test(body) && body !== "(no text)" ? body : undefined;
    let payload: Record<string, unknown>;
    try {
      if (rp.media_kind === "audio" && rp.media_data_url) {
        const [head, data] = String(rp.media_data_url).split(",");
        payload = { mediaBase64: data, mimeType: head.replace(/^data:/, "").replace(/;base64$/, "") || "audio/ogg", voiceNote: true };
      } else if (rp.media && m.wa_message_id) {
        const res = await fetch(`/api/whatsapp/media/${encodeURIComponent(m.wa_message_id)}`);
        if (!res.ok) return t("الملف ده مبقاش متاح، فمينفعش يتحول", "This file is no longer available, so it cannot be forwarded");
        const blob = await res.blob();
        const mime = String(rp.media.mimetype || blob.type || "application/octet-stream").split(";")[0].trim();
        const limit = whatsAppMediaLimit(mime);
        if (blob.size > limit) {
          return t(`الملف حجمه ${formatBytes(blob.size)} وواتساب أقصى حد عنده ${formatBytes(limit)}`, `The file is ${formatBytes(blob.size)}; WhatsApp allows ${formatBytes(limit)}`);
        }
        const base64 = await blobToBase64(blob);
        const isVoice = String(rp.media.kind || "").toLowerCase() === "audio" && mime.includes("ogg");
        const ext = (mime.split("/")[1] || "bin").replace("jpeg", "jpg").replace("quicktime", "mov");
        payload = isVoice
          ? { mediaBase64: base64, mimeType: mime, voiceNote: true }
          : { mediaBase64: base64, mimeType: mime, filename: rp.media.filename || `file.${ext}`, message: caption };
      } else if (caption) {
        payload = { message: caption };
      } else {
        return t("مفيش حاجة في الرسالة دي تتحول", "There is nothing in this message to forward");
      }
    } catch {
      return t("تعذّر تجهيز الرسالة للتحويل", "Could not prepare the message for forwarding");
    }

    for (const phone of phones) {
      const target = conversations.find((c) => c.phone === phone);
      report(phone, { state: "sending" });
      try {
        const res = await fetch("/api/whatsapp/manual-send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone,
            ...payload,
            agentId: me.username,
            agentName: me.displayName,
            customerName: target?.customer_name || undefined,
            // The same choice handleSend makes: support always sends as support.
            brand: teamScope === "birdie_support" ? "birdie_support" : sendFromBrand || target?.line_brand || defaultBrand || undefined,
            conversationInstance: target?.instance || undefined,
            forwarded: true,
          }),
        });
        const json = await res.json().catch(() => null);
        report(
          phone,
          res.ok && json?.ok !== false
            ? { state: "ok" }
            : { state: "error", error: errorText(json?.error, t("موصلتش", "Not sent")) },
        );
      } catch {
        report(phone, { state: "error", error: t("خطأ في الاتصال", "Connection error") });
      }
    }
    void loadConversations();
    return null;
  }

  /* --------------------- attachments: pick, paste, drop --------------------- */

  /** Whether a file may be attached right now (the same rule as the paperclip). */
  function attachAllowed(): boolean {
    return (
      mode === "reply" &&
      !editing &&
      !lockedByOther &&
      (replyLineFree || serviceWindow(messages).open)
    );
  }

  /** Check, shrink and stage one file for sending — from the paperclip, a paste or a drop. */
  async function attachFile(file: File) {
    try {
      // A phone photo is usually 8-12 MB and WhatsApp refuses anything over 5, so
      // shrink it here rather than let the send fail after the agent thinks it went.
      const prepared = await shrinkImageIfNeeded(file);
      const check = validateWhatsAppMediaFile(prepared);
      if (!check.ok) {
        if (check.error === "unsupported_type") {
          setSendError(t("نوع الملف ده مش مدعوم على واتساب", "WhatsApp does not support this file type"));
        } else {
          const kind = whatsAppMediaKind(prepared.type);
          const label = { image: t("الصورة", "image"), video: t("الفيديو", "video"), audio: t("الملف الصوتى", "audio file"), document: t("الملف", "file"), sticker: t("الملصق", "sticker") }[kind];
          setSendError(
            t(
              `${label} حجمه ${formatBytes(prepared.size)} وواتساب أقصى حد عنده ${formatBytes(whatsAppMediaLimit(prepared.type))}. اضغطه وجرّب تانى.`,
              `This ${kind} is ${formatBytes(prepared.size)} — WhatsApp's limit is ${formatBytes(whatsAppMediaLimit(prepared.type))}. Compress it and try again.`,
            ),
          );
        }
        return;
      }
      setAttachment(await buildWhatsAppMediaAttachment(prepared));
      setSendError(
        prepared !== file
          ? t(`تم ضغط الصورة من ${formatBytes(file.size)} إلى ${formatBytes(prepared.size)} لتناسب واتساب`, `Photo compressed from ${formatBytes(file.size)} to ${formatBytes(prepared.size)} to fit WhatsApp`)
          : "",
      );
      composerRef.current?.focus();
    } catch {
      setSendError(t("تعذّر تجهيز الملف", "Could not prepare the file"));
    }
  }

  /** The files a paste or drop carries (a screenshot arrives as an item, not a file). */
  function filesIn(data: DataTransfer | null): File[] {
    if (!data) return [];
    const files = Array.from(data.files || []);
    if (files.length) return files;
    return Array.from(data.items || [])
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((f): f is File => Boolean(f));
  }

  /** Stage the first file, and say so when more than one came. */
  function attachFirstOf(files: File[]) {
    if (!files.length) return;
    if (!attachAllowed()) {
      setSendError(
        editing
          ? t("خلّص التعديل الأول وبعدين الصق الملف", "Finish the edit before pasting a file")
          : t("مينفعش تبعت ملف دلوقتي — برّا الـ24 ساعة أو المحادثة مع موظف تاني", "A file cannot be sent right now — outside the 24-hour window, or another agent has this chat"),
      );
      return;
    }
    void attachFile(files[0]).then(() => {
      if (files.length > 1) {
        setSendError(t(`اتلزق أول ملف بس من ${files.length} — ابعته وبعدين الصق اللي بعده`, `Only the first of ${files.length} files was added — send it, then add the next`));
      }
    });
  }

  /**
   * Paste a photo, video or file copied on the computer (WhatsApp Web's paste).
   * Text that is also on the clipboard wins: Excel and Word put a picture of the
   * copied cells there next to the text, and the agent meant the text.
   */
  function onComposerPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const files = filesIn(e.clipboardData);
    if (!files.length) return;
    if ((e.clipboardData.getData("text/plain") || "").trim()) return;
    e.preventDefault();
    attachFirstOf(files);
  }

  function onThreadDragOver(e: React.DragEvent<HTMLDivElement>) {
    if (readOnly || !Array.from(e.dataTransfer.types || []).includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!dragOver) setDragOver(true);
  }

  function onThreadDrop(e: React.DragEvent<HTMLDivElement>) {
    if (readOnly) return;
    const files = filesIn(e.dataTransfer);
    setDragOver(false);
    if (!files.length) return;
    e.preventDefault();
    attachFirstOf(files);
  }

  /** The message a reply quotes, if it is still loaded in this thread. */
  function quotedOf(m: ThreadMessage): ThreadMessage | null {
    const id = m.raw_payload?.context?.id;
    if (!id) return null;
    return messages.find((x) => x.wa_message_id === id) || null;
  }

  /** One line of preview for a quoted bubble — media has no body worth showing. */
  function previewOf(m: ThreadMessage): string {
    const body = (m.body || "").trim();
    if (body) return body.length > 90 ? body.slice(0, 90) + "…" : body;
    if (m.raw_payload?.location) return t("📍 موقع", "📍 Location");
    if (m.raw_payload?.media || m.raw_payload?.media_kind) return t("📎 مرفق", "📎 Attachment");
    return t("رسالة", "Message");
  }

  async function sendVoiceNote(base64: string, mime: string) {
    if (!active || !me) return;
    setSendError("");
    const optimistic: ThreadMessage = {
      id: `tmp-${Date.now()}`,
      body: t("🎤 رسالة صوتية", "🎤 Voice message"),
      created_at: new Date().toISOString(),
      direction: "outbound",
      status: "sending",
    };
    setMessages((prev) => [...prev, optimistic]);
    requestAnimationFrame(() => threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" }));
    try {
      const res = await fetch("/api/whatsapp/manual-send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: active.phone,
          mediaBase64: base64,
          mimeType: mime,
          voiceNote: true,
          agentId: me.username,
          agentName: me.displayName,
          customerName: active.customer_name || undefined,
          // Support always sends as "birdie_support", full stop — never the
          // conversation's own stored line_brand. Old/merged threads on this
          // line can carry a stale brand (e.g. "birdie") from before this
          // number existed, and trusting that would route the reply through
          // the general Cloud number instead of the support line, which has
          // no 24h window because it is not Cloud at all. See whatsapp-send.ts.
          brand: teamScope === "birdie_support" ? "birdie_support" : sendFromBrand || active.line_brand || defaultBrand || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || json.ok === false) {
        setSendError(errorText(json.error, t("فشل إرسال الصوت", "Voice send failed")));
        setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? { ...m, status: "failed" } : m)));
      } else {
        await loadThread(active.phone, true);
        await loadConversations();
      }
    } catch (err) {
      setSendError(err instanceof Error ? err.message : t("خطأ في الإرسال", "Send error"));
      setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? { ...m, status: "failed" } : m)));
    }
  }

  /* ------------------------------ filtering ----------------------------- */

  // Individuals vs groups — applied before the ownership tabs below so the
  // All/Unassigned/Mine counts always reflect the currently selected kind.
  const kindMatch = (c: InboxConversation) =>
    kind === "all"
      ? true
      : kind === "hot"
        ? Boolean(c.hot_lead)
        : kind === "groups"
          ? Boolean(c.is_group)
          : !c.is_group;

  const seenPhones = new Set<string>();
  const filtered = conversations.filter((c) => {
    if (hiddenPhones.has(c.phone)) return false; // admin-hidden (view only)
    if (!kindMatch(c)) return false;
    if (phoneFilter && !phoneFilter(c.phone)) return false; // support lifecycle tab
    if (tab === "unassigned" && c.owner_username) return false;
    if (tab === "mine" && (c.owner_username || "").toLowerCase() !== me?.username) return false;
    if (tab === "unread" && !(Number(c.unread_count) > 0)) return false;
    if (tab === "hot" && !c.hot_lead) return false;
    if (leadClassFilter === "new" && c.lead_status) return false;
    if (leadClassFilter === "customer" && c.lead_status !== "purchased") return false;
    // Admin brand/agent filters. The dropdowns only render for a manager (seeAll),
    // so a non-manager keeps both at "all" and these are no-ops — no seeAll gate is
    // needed here, and leaving it off keeps the filter honest even if seeAll ever
    // resolves late on the first render.
    if (brandFilter !== "all" && conversationBrand(c) !== brandFilter) return false;
    if (agentFilter !== "all" && (c.owner_username || "").toLowerCase() !== agentFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (
        !c.phone.toLowerCase().includes(q) &&
        !(c.customer_name || "").toLowerCase().includes(q) &&
        !(c.last_message || "").toLowerCase().includes(q)
      )
        return false;
    }
    // Collapse duplicate rows for the same number (the inbox API can return a phone
    // more than once). Keep the first — the list is already newest-first.
    if (seenPhones.has(c.phone)) return false;
    seenPhones.add(c.phone);
    return true;
  })
    // UNREAD FIRST, for agents. A conversation waiting for a reply is the only thing
    // that needs finding, so it sits at the top until it is opened — which is what
    // "a new chat is lost among the old ones" was really about.
    //
    // Hot leads are NOT pinned any more. Pinning them pushed genuinely waiting
    // customers below chats the agent had already handled, which is the opposite of
    // what the badge is for: 🔥 marks a lead in place, it does not reorder the list.
    //
    // sort() is stable and the list arrives newest-first, so within "unread" and
    // within "read" the newest still comes first.
    //
    // The read-only campaign monitor keeps the plain receipt-time order — she is
    // watching arrivals, not working a queue.
    //
    // The redesigned Birdie/Melsya/Support view asked for plain WhatsApp-style
    // ordering instead: a conversation never jumps anywhere just because it was
    // opened or is unread — only a genuinely new message (a real last_message_at
    // change, already how the server orders this list) moves it. Everyone else
    // keeps the unread-first behavior above, unchanged.
    .sort((a, b) => {
      if (readOnly || useNewTheme) return 0;
      // The conversation currently open counts as "unread" for ordering only, so it
      // does not slide down the list the moment it is marked read while the agent is
      // still reading it.
      const rank = (c: InboxConversation) =>
        Number(c.unread_count) > 0 || c.phone === activePhone ? 1 : 0;
      return rank(b) - rank(a);
    });

  // Ownership counts are scoped to the selected kind (customers/groups/all) so
  // the chips never promise conversations the kind filter is hiding.
  const kindScoped = conversations.filter((c) => !hiddenPhones.has(c.phone) && kindMatch(c));
  const counts = {
    all: kindScoped.length,
    unassigned: kindScoped.filter((c) => !c.owner_username).length,
    mine: kindScoped.filter((c) => (c.owner_username || "").toLowerCase() === me?.username).length,
    unread: kindScoped.filter((c) => Number(c.unread_count) > 0).length,
    hot: kindScoped.filter((c) => Boolean(c.hot_lead)).length,
  };

  const kindCounts = {
    customers: conversations.filter((c) => !c.is_group).length,
    groups: conversations.filter((c) => c.is_group).length,
    hot: conversations.filter((c) => Boolean(c.hot_lead)).length,
    // Sidebar-nav redesign only: these two need to stay stable regardless of
    // whichever `kind` happens to be selected, unlike `counts` above (which is
    // deliberately kind-scoped for the chip row's own badges) — the nav list's
    // "Mine"/"Unread" rows mean "across everything", not "within this kind".
    mine: conversations.filter((c) => !hiddenPhones.has(c.phone) && (c.owner_username || "").toLowerCase() === me?.username).length,
    unread: conversations.filter((c) => !hiddenPhones.has(c.phone) && Number(c.unread_count) > 0).length,
    // Managers' "Unassigned" row (redesign): customers nobody owns yet.
    unassigned: conversations.filter((c) => !hiddenPhones.has(c.phone) && !c.owner_username).length,
  };

  // Sidebar-nav redesign only: real lead_status counts for the "lead
  // classification" section (new = never triaged, customer = purchased) —
  // also unscoped by `kind`, same reasoning as kindCounts.mine/unread above.
  const leadClassCounts = {
    new: conversations.filter((c) => !hiddenPhones.has(c.phone) && !c.lead_status).length,
    customer: conversations.filter((c) => !hiddenPhones.has(c.phone) && c.lead_status === "purchased").length,
  };

  // Sidebar-nav redesign only — lives in its own column (see the grid below).
  // One flat primary list (All/Mine/Unread/Customers/Groups) plus a real
  // lead-classification group (New/Hot/Customer, from the existing
  // lead_status + hot_lead fields) — every item sets the SAME kind/tab/
  // leadClassFilter state the original chips did, just reorganized and
  // reset-together so exactly one reads as "selected" at a time.
  // The sidebar workspace on screen (redesign), or null for the chat itself.
  // Always null in the original look, so its polls and layout stay as they were.
  const shownExtra: string | null = !useNewTheme
    ? null
    : view === "dashboard" && readOnly
      ? "dashboard"
      : view === "snapchat" && canSeeSnapLeads
        ? "snapchat"
        : activeExtra || null;
  // Tell the polls whether a workspace covers the chat, and catch the list up
  // at once when the chat comes back.
  const prevShownExtraRef = useRef<string | null>(null);
  useEffect(() => {
    extraShownRef.current = Boolean(shownExtra);
    const was = prevShownExtraRef.current;
    prevShownExtraRef.current = shownExtra;
    if (was && !shownExtra && me) {
      void loadConversations();
      if (activePhoneRef.current) loadThread(activePhoneRef.current, true);
    }
  }, [shownExtra, me, loadConversations, loadThread]);
  function selectNav(opts: {
    kind?: "customers" | "groups" | "all" | "hot";
    tab?: FilterTab;
    leadClass?: "all" | "new" | "customer";
  }) {
    setKind(opts.kind ?? "all");
    setTab(opts.tab ?? "all");
    setLeadClassFilter(opts.leadClass ?? "all");
    statusNav?.onSelect(null);
    // Any inbox filter means "back to the chat" when a sidebar workspace is open.
    if (view !== "inbox") setView("inbox");
    if (activeExtra) onSelectExtra?.(null);
  }
  // Redesign sidebar "Management" entries: the page's own workspaces
  // (sideNavExtras) plus, for the campaign monitor, the views this component
  // already has (dashboard, Snapchat leads) and Toqa's campaigns launcher.
  // Everything new in this sidebar is limited to the pages that pass
  // forceRedesign; the agents' pages keep their sidebar exactly as it was.
  type NavExtra = { key: string; label: string; icon: React.ComponentType<{ className?: string }>; href?: string };
  const navExtras: NavExtra[] = [
    ...(sideNavExtras || []),
    ...(useNewTheme && forceRedesign && readOnly
      ? [
          { key: "dashboard", label: t("داشبورد ميجا شات", "MegaChat dashboard"), icon: BarChart3 },
          ...(canSeeSnapLeads ? [{ key: "snapchat", label: t("ليدز سناب شات", "Snapchat leads"), icon: SnapchatIcon }] : []),
          ...(me?.username === "m_44077"
            ? [{ key: "campaigns-link", label: t("الحملات", "Campaigns"), icon: Rocket, href: "/dashboard/crm/campaigns" }]
            : []),
        ]
      : []),
  ];
  function selectExtra(key: string) {
    if (key === "dashboard" || key === "snapchat") {
      if (activeExtra) onSelectExtra?.(null);
      setView(key);
      return;
    }
    if (view !== "inbox") setView("inbox");
    onSelectExtra?.(key);
  }
  const onChat = !shownExtra;
  const navIdle = leadClassFilter === "all" && !statusNav?.active;
  const navTotalCount = conversations.filter((c) => !hiddenPhones.has(c.phone)).length;
  type NavItem = { key: string; label: string; icon: React.ComponentType<{ className?: string }>; count: number; active: boolean; onClick: () => void };
  const navAll: NavItem = { key: "all", label: t("الكل", "All"), icon: MessageCircle, count: navTotalCount, active: onChat && navIdle && kind === "all" && tab === "all", onClick: () => selectNav({}) };
  const navMine: NavItem = { key: "mine", label: t("محادثاتي", "Mine"), icon: User2, count: kindCounts.mine, active: onChat && navIdle && tab === "mine", onClick: () => selectNav({ tab: "mine" }) };
  const navUnassigned: NavItem = { key: "unassigned", label: t("غير موزعة", "Unassigned"), icon: UserX, count: kindCounts.unassigned, active: onChat && navIdle && tab === "unassigned", onClick: () => selectNav({ tab: "unassigned" }) };
  const navUnread: NavItem = { key: "unread", label: t("غير مقروءة", "Unread"), icon: Clock, count: kindCounts.unread, active: onChat && navIdle && tab === "unread", onClick: () => selectNav({ tab: "unread" }) };
  const navCustomers: NavItem = { key: "customers", label: t("العملاء", "Customers"), icon: UserCheck, count: kindCounts.customers, active: onChat && navIdle && kind === "customers" && tab === "all", onClick: () => selectNav({ kind: "customers" }) };
  const navGroups: NavItem = { key: "groups", label: t("الجروبات", "Groups"), icon: Users2, count: kindCounts.groups, active: onChat && navIdle && kind === "groups", onClick: () => selectNav({ kind: "groups" }) };
  // Agents: their own chats. A manager owns none, so "Unassigned" takes that
  // place (who still needs an agent); the monitor owns nothing and assigns
  // nothing, so she gets neither. Groups only where groups are fetched at all.
  const navItems: NavItem[] =
    forceRedesign && readOnly
      ? [navAll, navUnread, navCustomers]
      : forceRedesign && me?.seeAll
        ? [navAll, navUnassigned, navUnread, navCustomers, ...(isHudaLight ? [] : [navGroups])]
        : [navAll, navMine, navUnread, navCustomers, navGroups];
  const navLeadItems = [
    { key: "new", label: t("عميل جديد", "New lead"), dot: "#6E8CA0", count: leadClassCounts.new, active: onChat && leadClassFilter === "new", onClick: () => selectNav({ leadClass: "new" }) },
    { key: "hot", label: t("هوت ليد", "Hot lead"), dot: "var(--mc-terracotta, #CC7A5C)", count: kindCounts.hot, active: onChat && navIdle && tab === "hot", onClick: () => selectNav({ tab: "hot" }) },
    { key: "customer", label: t("عميل حالي", "Customer"), dot: "#93AC79", count: leadClassCounts.customer, active: onChat && leadClassFilter === "customer", onClick: () => selectNav({ leadClass: "customer" }) },
  ] as const;
  const navSidebarContent = (
    <>
      {!managementOnly && (<>
      <nav className="flex flex-col gap-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              onClick={item.onClick}
              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-bold text-slate-600 transition"
              style={item.active ? { background: "var(--mc-amber-soft)", color: "var(--mc-amber)" } : undefined}
            >
              <Icon className="h-4 w-4" />
              <span className="flex-1 text-start">{item.label}</span>
              <span className="text-xs font-black">{item.count}</span>
            </button>
          );
        })}
      </nav>
      {statusNav ? (
        <>
          <div className="my-2 flex items-center justify-between px-2.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">{statusNav.title}</span>
            <button onClick={() => loadConversations()} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" title={t("تحديث", "Refresh")}>
              <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? "animate-spin" : ""}`} />
            </button>
          </div>
          <nav className="flex flex-col gap-0.5">
            {statusNav.items.map((item) => {
              const on = onChat && statusNav.active === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => {
                    selectNav({});
                    statusNav.onSelect(on ? null : item.key);
                  }}
                  className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-bold text-slate-600 transition"
                  style={on ? { background: "var(--mc-amber-soft)", color: "var(--mc-amber)" } : undefined}
                >
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: item.dot }} />
                  <span className="flex-1 text-start">{item.label}</span>
                  <span className="text-xs font-black">{item.count}</span>
                </button>
              );
            })}
          </nav>
        </>
      ) : (<>
      <div className="my-2 flex items-center justify-between px-2.5">
        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">{t("تصنيف الليد", "Lead status")}</span>
        <button onClick={() => loadConversations()} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" title={t("تحديث", "Refresh")}>
          <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? "animate-spin" : ""}`} />
        </button>
      </div>
      <nav className="flex flex-col gap-0.5">
        {navLeadItems.map((item) => (
          <button
            key={item.key}
            onClick={item.onClick}
            className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-bold text-slate-600 transition"
            style={item.active ? { background: "var(--mc-amber-soft)", color: "var(--mc-amber)" } : undefined}
          >
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: item.dot }} />
            <span className="flex-1 text-start">{item.label}</span>
            <span className="text-xs font-black">{item.count}</span>
          </button>
        ))}
      </nav>
      </>)}
      </>)}
      {navExtras.length > 0 && (
        <>
          <div className={managementOnly ? "mb-2 px-2.5" : "my-2 px-2.5"}>
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">{t("الإدارة", "Management")}</span>
          </div>
          <nav className="flex flex-col gap-0.5">
            {navExtras.map((item) => {
              const Icon = item.icon;
              const isActive = shownExtra === item.key;
              const cls = "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-bold text-slate-600 transition";
              const style = isActive ? { background: "var(--mc-amber-soft)", color: "var(--mc-amber)" } : undefined;
              return item.href ? (
                <Link key={item.key} href={item.href} className={cls} style={style}>
                  <Icon className="h-4 w-4" />
                  <span className="flex-1 text-start">{item.label}</span>
                </Link>
              ) : (
                <button key={item.key} type="button" onClick={() => selectExtra(item.key)} className={cls} style={style} aria-current={isActive ? "page" : undefined}>
                  <Icon className="h-4 w-4" />
                  <span className="flex-1 text-start">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </>
      )}
      {!managementOnly && (
      <div className="mt-2 flex flex-wrap gap-1.5 px-2.5">
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold"
          style={{ background: "var(--mc-amber-soft)", color: "var(--mc-amber)" }}
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: "var(--mc-amber)" }} />
          {t("واتساب", "WhatsApp")}
        </span>
        {[t("سناب شات", "Snapchat"), t("ماسنجر", "Messenger"), t("تيليجرام", "Telegram")].map((label) => (
          <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-400">
            <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
            {label}
          </span>
        ))}
      </div>
      )}
    </>
  );

  // The monitor (Toqa) has no groups, so her middle tab is "Hot" — one click filters
  // the list down to the hot-flagged chats. Agents keep the usual "Groups" tab,
  // except Birdie/Melsya sales agents (who never work WhatsApp groups) and Huda
  // (m_518, the call-center manager — groups dropped from her view, see isHudaLight).
  const kindTabs: { key: "customers" | "groups" | "all" | "hot"; label: string; count: number | null }[] =
    readOnly
      ? [
          { key: "customers", label: t("العملاء", "Customers"), count: kindCounts.customers },
          { key: "hot", label: t("الهوت", "Hot"), count: kindCounts.hot },
          { key: "all", label: t("الكل", "All"), count: null },
        ]
      : isBirdieSalesAgentView || isHudaLight
        ? [
            { key: "customers", label: t("العملاء", "Customers"), count: kindCounts.customers },
            { key: "all", label: t("الكل", "All"), count: null },
          ]
        : [
            { key: "customers", label: t("العملاء", "Customers"), count: kindCounts.customers },
            { key: "groups", label: t("الجروبات", "Groups"), count: kindCounts.groups },
            { key: "all", label: t("الكل", "All"), count: null },
          ];

  // The tabs answer the only two questions an agent asks of this list: who is waiting
  // for a reply, and which lead is worth calling first. "Unassigned"/"Mine" answered
  // neither — every agent sees their own conversations anyway, so "Mine" was the whole
  // list and "Unassigned" was permanently 0.
  //
  // The read-only campaign monitor owns nothing and works no queue, so she keeps the
  // plain pair: everything, and what has not been opened yet.
  const filterTabs: { key: FilterTab; label: string; count: number }[] = readOnly
    ? [
        { key: "all", label: t("الكل", "All"), count: counts.all },
        { key: "unread", label: t("غير مقروءة", "Unread"), count: counts.unread },
      ]
    : [
        { key: "all", label: t("الكل", "All"), count: counts.all },
        { key: "hot", label: t("هوت ليدز", "Hot leads"), count: counts.hot },
        { key: "unread", label: t("غير مقروءة", "Unread"), count: counts.unread },
      ];

  const activeNotes = active ? localNotes[active.phone] || [] : [];

  // The list's word search (the debounced text, which is what the hits are for).
  const wordSearchOn = !readOnly && searchQuery.trim().length >= 2 && search.trim().length >= 2;
  const showWordSection = wordSearchOn && (wordSearching || (wordHits?.length ?? 0) > 0);
  // "Mark as unread" is Technical Support's only.
  const canMarkUnread = teamScope === "birdie_support" && !readOnly;

  // The monitor-only message search, drawn in the tab row (original look) or
  // above the conversation list (redesign).
  const renderMessageSearch = (wrapperClass: string) => (
    <div className={wrapperClass}>
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-sm focus-within:border-violet-300">
        <Search className="h-4 w-4 shrink-0 text-slate-400" />
        <input
          value={msgSearch}
          onChange={(e) => setMsgSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void runMessageSearch();
            if (e.key === "Escape") {
              setMsgResults(null);
              setMsgSearch("");
            }
          }}
          placeholder={t("ابحث بكلمة داخل كل الرسائل…", "Search a word across all messages…")}
          className="w-full bg-transparent text-sm text-slate-700 outline-none placeholder:text-slate-400"
        />
        {(msgSearch || msgResults) && (
          <button
            onClick={() => {
              setMsgSearch("");
              setMsgResults(null);
            }}
            className="shrink-0 text-slate-400 hover:text-slate-600"
            title={t("مسح", "Clear")}
          >
            ✕
          </button>
        )}
        <button
          onClick={() => void runMessageSearch()}
          disabled={msgSearching || msgSearch.trim().length < 2}
          className="shrink-0 rounded-lg bg-violet-600 px-3 py-1 text-xs font-bold text-white transition hover:bg-violet-700 disabled:opacity-50"
        >
          {t("بحث", "Search")}
        </button>
      </div>

      {(msgSearching || msgResults) && (
        <div className="absolute z-40 mt-2 max-h-[60vh] w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
          {msgSearching ? (
            <p className="p-4 text-center text-sm text-slate-500">{t("جاري البحث…", "Searching…")}</p>
          ) : msgResults && msgResults.length === 0 ? (
            <p className="p-4 text-center text-sm text-slate-500">
              {t("لا توجد رسائل تحتوي على هذه الكلمة", "No messages contain this word")}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              <li className="bg-slate-50 px-3 py-1.5 text-[11px] font-bold text-slate-500">
                {t(`${msgResults!.length} محادثة`, `${msgResults!.length} chats`)}
              </li>
              {msgResults!.map((h) => (
                <li key={h.phone}>
                  <button
                    onClick={() => openSearchHit(h)}
                    className="flex w-full items-start gap-3 p-3 text-start transition hover:bg-violet-50"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-100 text-sm font-black text-violet-700">
                      {(h.customer_name || h.phone).slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-bold text-slate-800" dir="ltr">
                          {h.customer_name || h.phone}
                        </p>
                        {h.count > 1 && (
                          <span className="shrink-0 rounded-full bg-violet-100 px-2 text-[11px] font-bold text-violet-700">
                            {h.count}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-slate-500">{h.snippet}</p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );

  // Snapchat leads, drawn above the inbox (original look) or in the main area
  // beside the sidebar (redesign).
  const snapchatPane = (
      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-yellow-50/60 px-4 py-3">
          <div className="flex items-center gap-2">
            <SnapchatIcon className="h-4 w-4 text-yellow-600" />
            <div>
              <h2 className="text-sm font-black text-slate-900">{t("ليدز سناب شات", "Snapchat leads")}</h2>
              <p className="text-[11px] font-semibold text-slate-500">
                {t(
                  "كل ليد بيوصل من نماذج سناب شات وبيتوزّع على الفريق تلقائياً.",
                  "Every lead arriving from Snapchat forms, distributed to the team automatically.",
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {snapLeads && (
              <span className="rounded-full border border-yellow-300 bg-yellow-50 px-2.5 py-1 text-[11px] font-bold text-yellow-800">
                {snapLeads.length} {t("ليد", "leads")}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadSnapLeads()}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
            >
              {t("تحديث", "Refresh")}
            </button>
          </div>
        </div>

        <div className="max-h-[72vh] overflow-auto">
          {snapLoading && !snapLeads ? (
            <p className="p-6 text-center text-sm font-semibold text-slate-400">{t("بيحمّل…", "Loading…")}</p>
          ) : snapError && !snapLeads ? (
            <p className="p-6 text-center text-sm font-semibold text-rose-500">
              {t("تعذّر تحميل الليدز.", "Could not load the leads.")}
            </p>
          ) : !snapLeads?.length ? (
            <p className="p-6 text-center text-sm font-semibold text-slate-400">
              {t("مفيش ليدز لسه.", "No leads yet.")}
            </p>
          ) : (
            <table className="w-full text-start text-[12px]">
              <thead className="sticky top-0 bg-slate-50 text-[11px] font-black text-slate-500">
                <tr>
                  {[
                    t("الوقت", "Time"),
                    t("الاسم", "Name"),
                    t("الرقم", "Phone"),
                    t("الفورم / الحملة", "Form / Campaign"),
                    t("الموظف", "Agent"),
                    t("الحالة", "Status"),
                  ].map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2 text-start font-black">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {snapLeads.map((l) => (
                  <tr key={l.lead_id} className="border-t border-slate-100 align-top hover:bg-slate-50/60">
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">
                      {new Date(l.received_at).toLocaleString(isAr ? "ar-EG" : "en-GB")}
                    </td>
                    <td className="px-3 py-2 font-bold text-slate-800">{l.name || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-700" dir="ltr">
                      {l.phone || "—"}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-bold text-slate-700">{l.form_name}</div>
                      {l.campaign_name && (
                        <div className="text-[11px] font-semibold text-slate-400">{l.campaign_name}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono font-bold text-slate-700">
                      {l.owner || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {l.status === "distributed" ? (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                          {t("اتوزّع", "Distributed")}
                        </span>
                      ) : l.status === "existing_owner" ? (
                        <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700">
                          {t("عميل موجود — فضل مع نفس الموظف", "Existing customer — kept with the same agent")}
                        </span>
                      ) : (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                          {t("بدون رقم", "No phone")}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
  );

  /* -------------------------------- render ------------------------------ */

  return (
    <div
      className={`space-y-4${useNewTheme ? " mc-redesign" : ""}`}
      dir={isAr ? "rtl" : "ltr"}
      data-mc-theme={useNewTheme ? theme : undefined}
    >
      <TransferRequestsPanel />
      {/* Birdie/Melsya sales agents only ever have WhatsApp here (Snapchat leads are
          monitor+ only, the rest are "coming soon" chips) — the branding bar is pure
          clutter for them, so it's skipped entirely rather than shown inert. Same for
          Huda (m_518, the call-center manager): a lighter page per her own request. */}
      {!embedded && !isBirdieSalesAgentView && !isHudaLight && !useNewTheme && (
        <section className="rounded-2xl border border-violet-200 bg-violet-50/80 px-4 py-2.5 shadow-[0_10px_30px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-violet-200 bg-violet-100 text-violet-900">
                <Sparkles className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h1 className="text-base font-black leading-tight text-slate-950 sm:text-lg">
                  MegaChat
                </h1>
                <p className="truncate text-[11px] font-semibold text-slate-500">
                  {t(
                    "كل محادثات العملاء في مكان واحد — ردّ مباشرة.",
                    "Every customer conversation in one place — reply directly.",
                  )}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(channelMeta) as Channel[]).map((ch) => {
                const M = channelMeta[ch];
                const Icon = M.icon;
                const connected = ch === "whatsapp" || ch === "snapchat";
                // WhatsApp and Snapchat are real views you can switch between; the rest
                // stay inert chips until those channels actually exist.
                const clickable = connected && (ch === "whatsapp" || canSeeSnapLeads);
                const active = (ch === "snapchat" && view === "snapchat") || (ch === "whatsapp" && view !== "snapchat");
                const body = (
                  <>
                    <Icon className="h-3 w-3" />
                    {M.label}
                    <span className={`h-1.5 w-1.5 rounded-full ${connected ? M.dot : "bg-slate-300"}`} />
                  </>
                );
                const base = `inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${connected ? M.badge : "border-slate-200 bg-white/70 text-slate-400"}`;
                if (!clickable) {
                  return (
                    <span key={ch} className={base} title={connected ? t("متصل", "Connected") : t("قريباً", "Coming soon")}>
                      {body}
                    </span>
                  );
                }
                return (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setView(ch === "snapchat" ? "snapchat" : "inbox")}
                    className={`${base} transition hover:brightness-95 ${active ? "ring-2 ring-offset-1 ring-violet-400" : ""}`}
                    title={t("متصل — اضغط للعرض", "Connected — click to open")}
                  >
                    {body}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Monitor-only tabs: the live inbox vs the campaign analytics dashboard.
          In the redesign these live in the sidebar's "Management" section. */}
      {readOnly && !useNewTheme && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setView("inbox")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-black transition ${view === "inbox" ? "bg-violet-600 text-white shadow-sm" : "bg-white text-slate-600 hover:bg-slate-100"}`}
          >
            <MessageCircle className="h-4 w-4" />{t("المحادثات", "Conversations")}
          </button>
          <button
            onClick={() => setView("dashboard")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-black transition ${view === "dashboard" ? "bg-violet-600 text-white shadow-sm" : "bg-white text-slate-600 hover:bg-slate-100"}`}
          >
            <BarChart3 className="h-4 w-4" />{t("داش بورد", "Dashboard")}
          </button>

          {/* Toqa (m_44077) only: she may also LAUNCH campaigns, not just watch
              them. Every other monitor account never sees this tab. */}
          {me?.username === "m_44077" && (
            <Link
              href="/dashboard/crm/campaigns"
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-black text-slate-600 shadow-sm transition hover:bg-slate-100"
            >
              <Rocket className="h-4 w-4" />{t("الحملات", "Campaigns")}
            </Link>
          )}

          {/* WhatsApp-style search across the CONTENT of every message. */}
          {renderMessageSearch("relative w-full sm:ms-auto sm:w-[420px]")}
        </div>
      )}

      {readOnly && !useNewTheme && view === "dashboard" && (
        <div className="h-[78vh] overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <CampaignDashboard />
        </div>
      )}

      {!useNewTheme && view === "snapchat" && canSeeSnapLeads && snapchatPane}

      {/* The Snapchat pane only renders when the caller may see it, so the inbox is
          hidden on the same condition — otherwise losing access blanks the page. */}
      <section
        className={`grid ${
          useNewTheme
            ? shownExtra
              ? "gap-0 lg:grid-cols-[260px_minmax(0,1fr)]"
              : "gap-0 lg:grid-cols-[260px_320px_minmax(0,1fr)_290px]"
            : "gap-4 lg:grid-cols-[320px_minmax(0,1fr)_290px]"
        } ${
          !useNewTheme && ((readOnly && view === "dashboard") || (view === "snapchat" && canSeeSnapLeads)) ? "hidden" : ""
        }`}
      >
        {/* -------- NEW: nav sidebar (redesign only) -------- */}
        {useNewTheme && (
          <div className="flex h-[calc(100vh-130px)] flex-col overflow-hidden border border-slate-200 bg-white p-3">
            <div className="flex items-center gap-2.5">
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{ background: "var(--mc-amber-soft)" }}
              >
                <MessagesSquare className="h-4.5 w-4.5" style={{ color: "var(--mc-amber)" }} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-black leading-tight text-slate-900">{t("ميجا شات", "MegaChat")}</p>
                <p className="truncate text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {me?.username === "asmaa.ahmed"
                    ? t("إدارة الأوبريشن", "OPERATIONS")
                    : forceRedesign && readOnly
                    ? t("متابعة الحملات", "CAMPAIGN MONITOR")
                    : forceRedesign && me?.seeAll
                      ? t("إدارة الكول سنتر", "CALL CENTER")
                      : teamScope === "birdie_support"
                        ? t("الدعم الفني", "SUPPORT")
                        : teamScope === "moderation"
                          ? t("الموديريشن", "MODERATION")
                          : t("مبيعات بيردي", "BIRDIE SALES")}
                </p>
              </div>
              {onToggleTheme && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  aria-label={t("تبديل الوضع الداكن والفاتح", "Toggle dark and light mode")}
                  title={t("تبديل الوضع", "Toggle theme")}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 transition hover:bg-slate-100"
                  style={{ color: "var(--mc-amber)" }}
                >
                  {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
              )}
            </div>
            <div className="mt-2 flex-1 overflow-y-auto">{navSidebarContent}</div>
            <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-black"
                style={{ background: "var(--mc-amber-soft)", color: "var(--mc-amber)" }}
              >
                {(me?.displayName || "?").slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-black text-slate-800">{me?.displayName || ""}</p>
                <p className="truncate text-[10px] font-semibold text-slate-400">
                  {me?.username === "reem.youssif" && me?.jobTitle
                    ? me.jobTitle
                    : me?.username === "asmaa.ahmed"
                    ? t("مديرة الأوبريشن والأخصائيات", "Operations & specialists manager")
                    : forceRedesign && readOnly
                    ? t("متابعة الحملات", "Campaign monitor")
                    : forceRedesign && me?.seeAll
                      ? t("مديرة الكول سنتر", "Call center manager")
                      : teamScope === "birdie_support"
                        ? t("إيجنت دعم فني", "Support agent")
                        : teamScope === "moderation"
                          ? t("إيجنت موديريشن", "Moderation agent")
                          : t("إيجنت مبيعات", "Sales agent")}
                </p>
              </div>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: "#93AC79" }} />
            </div>
          </div>
        )}
        {/* -------- Redesign: a sidebar workspace in place of the chat -------- */}
        {useNewTheme && shownExtra && (
          <div className="h-[calc(100vh-130px)] min-w-0 overflow-hidden border border-slate-200 bg-white">
            {shownExtra === "dashboard" ? (
              <CampaignDashboardRedesign inheritTheme />
            ) : shownExtra === "snapchat" ? (
              // The leads table was built for the light look (yellow header,
              // light status pills), so it keeps the light palette in dark mode.
              <div className="mc-redesign h-full overflow-auto p-3" data-mc-theme="light">
                {snapchatPane}
              </div>
            ) : (
              <div className="h-full overflow-auto">{extraContent}</div>
            )}
          </div>
        )}
        {/* -------- LEFT: conversation list -------- */}
        <div
          className={`flex flex-col overflow-hidden border border-slate-200 bg-white ${
            useNewTheme ? (shownExtra ? "hidden" : "h-[calc(100vh-130px)]") : "h-[72vh] rounded-2xl shadow-[0_18px_42px_rgba(15,23,42,0.07)]"
          }`}
        >
          <div className="border-b border-slate-100 p-3">
            <div className="relative">
              <Search className={`pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 ${isAr ? "right-3" : "left-3"}`} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setSearch("");
                }}
                placeholder={
                  readOnly
                    ? t("بحث برقم أو اسم...", "Search by number or name...")
                    : t("بحث برقم أو اسم أو كلمة...", "Search a number, name or word...")
                }
                className={`w-full rounded-xl border border-slate-200 bg-slate-50 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white ${isAr ? "pr-9 pl-8" : "pl-9 pr-8"}`}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  title={t("مسح البحث", "Clear search")}
                  aria-label={t("مسح البحث", "Clear search")}
                  className={`absolute top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 transition hover:bg-slate-200 hover:text-slate-600 ${isAr ? "left-2" : "right-2"}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* A new conversation: the line picker (official number = template, linked
                number = a normal message). The Sanad page keeps its own template dialog. */}
            {!readOnly && (
              <button
                onClick={allowColdStart ? openNewTemplateChat : () => setNewChatPhone("")}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-600 px-3 py-2 text-xs font-black text-white transition hover:bg-emerald-700"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {allowColdStart ? t("رسالة جديدة (قالب)", "New message (template)") : t("محادثة جديدة", "New conversation")}
              </button>
            )}

            {/* A number typed in the search that is not in the list: start a chat with it.
                Everyone but the read-only monitor, through the same dialog (who has the
                customer + the lines), except the Sanad page, which opens the number
                directly as before (cold outreach on its own line). */}
            {!readOnly && search.replace(/\D/g, "").length >= 8 && filtered.length === 0 && (
              <button
                onClick={allowColdStart ? startNewChatFromSearch : () => setNewChatPhone(search.replace(/\D/g, ""))}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-violet-300 bg-violet-600 px-3 py-2 text-xs font-black text-white transition hover:bg-violet-700"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {t("ابدأ محادثة مع", "Start chat with")} {search.replace(/\D/g, "")}
              </button>
            )}

            {/* Managers filter the whole inbox; a read-only campaign monitor gets the
                same brand + agent filters over its (pool-scoped) list. */}
            {(me?.seeAll || readOnly) && (
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                <select
                  value={brandFilter}
                  onChange={(e) => {
                    const nextBrand = e.target.value;
                    setBrandFilter(nextBrand);
                    // Only drop the chosen agent if they don't belong to the new brand —
                    // otherwise a brand tweak would silently reset the agent filter to
                    // "all" and quietly widen the list back to the whole team. "Belong"
                    // means real ownership (conversationBrand, instance-based) — her own
                    // static brand field would wrongly drop a shared-inbox agent (e.g.
                    // Birdie-brand, also owns Melsya leads) out of the Melsya filter.
                    if (agentFilter !== "all") {
                      const stillValid =
                        nextBrand === "all" ||
                        conversations.some(
                          (c) => (c.owner_username || "").toLowerCase() === agentFilter && conversationBrand(c) === nextBrand,
                        );
                      if (!stillValid) setAgentFilter("all");
                    }
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-violet-300"
                >
                  <option value="all">{t("كل البراندات", "All brands")}</option>
                  {brandOptions.map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.label}
                    </option>
                  ))}
                </select>
                <select
                  value={agentFilter}
                  onChange={(e) => {
                    const nextAgent = e.target.value;
                    setAgentFilter(nextAgent);
                    // Keep the two filters coherent: only widen the brand filter to "all"
                    // when it would otherwise hide every one of her conversations. Never
                    // snap to her static brand field — wrong for a shared-inbox agent
                    // (e.g. Birdie-brand, also owns Melsya leads), and would silently
                    // filter out her real Melsya conversations by instance.
                    if (nextAgent !== "all") {
                      const ownsUnderCurrentBrand =
                        brandFilter === "all" ||
                        conversations.some(
                          (c) => (c.owner_username || "").toLowerCase() === nextAgent && conversationBrand(c) === brandFilter,
                        );
                      if (!ownsUnderCurrentBrand) setBrandFilter("all");
                    }
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-violet-300"
                >
                  <option value="all">{t("كل الأجنتس", "All agents")}</option>
                  {agents
                    .filter((a) => {
                      if (brandFilter === "all") return true;
                      // Shared-inbox agents (e.g. Birdie-brand agents who also answer
                      // Melsya's own number) must still show up under that brand's
                      // filter, so prefer real ownership — does this agent actually
                      // own a conversation that resolves to this brand — over their
                      // own static brand field. The brand-field check stays as a
                      // fallback so an agent with zero conversations yet doesn't
                      // vanish from their own brand's dropdown.
                      const ownsSome = conversations.some(
                        (c) =>
                          (c.owner_username || "").toLowerCase() === a.username.toLowerCase() &&
                          conversationBrand(c) === brandFilter,
                      );
                      return ownsSome || String(a.brand || "").toLowerCase() === brandFilter;
                    })
                    .map((a) => (
                      <option key={a.username} value={a.username.toLowerCase()}>
                        {a.display_name}
                      </option>
                    ))}
                </select>
              </div>
            )}
            {/* Redesign: the monitor's search across every message sits here,
                above her list, instead of in the old tab row. */}
            {useNewTheme && readOnly && renderMessageSearch("relative mt-2 w-full")}
            {!useNewTheme && (
              <>
                {/* Individuals vs WhatsApp groups (same split as the mobile app). */}
                <div className="mt-3 flex items-center gap-1.5">
                  {kindTabs.map((k) => {
                    const activeKind = kind === k.key;
                    const Icon =
                      k.key === "hot"
                        ? Flame
                        : k.key === "groups"
                          ? Users2
                          : k.key === "customers"
                            ? User2
                            : MessageCircle;
                    return (
                      <button
                        key={k.key}
                        onClick={() => setKind(k.key)}
                        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-black transition ${activeKind ? "bg-slate-900 text-white shadow-sm" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                      >
                        <Icon className="h-3.5 w-3.5" />{k.label}
                        {k.count !== null && (
                          <span className={`rounded-full px-1.5 text-[10px] ${activeKind ? "bg-white/25" : "bg-white text-slate-500"}`}>{k.count}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  {filterTabs.map((f) => {
                    const activeTab = tab === f.key;
                    const FIcon = f.key === "hot" ? Flame : f.key === "unread" ? Clock : MessageCircle;
                    return (
                      <button
                        key={f.key}
                        onClick={() => setTab(f.key)}
                        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-bold transition ${activeTab ? "bg-violet-600 text-white shadow-sm" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                      >
                        <FIcon className="h-3.5 w-3.5" />
                        {f.label}
                        <span className={`rounded-full px-1.5 text-[10px] ${activeTab ? "bg-white/25" : "bg-white text-slate-500"}`}>{f.count}</span>
                      </button>
                    );
                  })}
                  <button onClick={() => loadConversations()} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600" title={t("تحديث", "Refresh")}>
                    <RefreshCw className={`h-4 w-4 ${loadingList ? "animate-spin" : ""}`} />
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="flex-1 overflow-y-auto">
            {loadingList && conversations.length === 0 ? (
              <div className="flex h-full items-center justify-center text-slate-400"><Loader2 className="h-6 w-6 animate-spin" /></div>
            ) : filtered.length === 0 && !showWordSection ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-slate-400">
                <Inbox className="h-8 w-8" />
                <p className="text-sm font-semibold">
                  {wordSearchOn && wordHits
                    ? t(`مفيش محادثات ولا رسائل فيها «${searchQuery.trim()}»`, `No chats or messages with “${searchQuery.trim()}”`)
                    : t("لا توجد محادثات", "No conversations")}
                </p>
              </div>
            ) : (
              <>
                {showWordSection && filtered.length > 0 && (
                  <p className="flex items-center gap-1.5 bg-slate-50 px-3 py-1.5 text-[11px] font-black text-slate-500">
                    <MessageCircle className="h-3 w-3" />
                    {t("المحادثات", "Chats")}
                    <span className="ms-auto rounded-full bg-white px-1.5 text-[10px]">{filtered.length}</span>
                  </p>
                )}
                {filtered.map((c) => {
                const activeRow = c.phone === activePhone;
                const title = c.customer_name || c.phone;
                // Someone else has it open right now (not me, not this open row).
                const busyBy =
                  c.locked_by && c.locked_by.toLowerCase() !== me?.username && !activeRow
                    ? c.locked_by_name || c.locked_by
                    : null;
                return (
                  <button
                    key={c.phone}
                    onClick={() => openConversation(c.phone)}
                    onContextMenu={
                      canMarkUnread && !c.is_group
                        ? (e) => {
                            e.preventDefault();
                            setRowMenu({ phone: c.phone, unread: Number(c.unread_count) > 0, x: e.clientX, y: e.clientY });
                          }
                        : undefined
                    }
                    className={`group relative flex w-full items-start gap-3 border-b border-slate-50 p-3 text-start transition ${activeRow ? "bg-violet-50" : c.hot_lead ? "bg-amber-50/70 hover:bg-amber-50" : "hover:bg-slate-50"} ${c.hot_lead ? "border-s-2 border-s-amber-400" : ""}`}
                  >
                    <div className="relative shrink-0">
                      <div className={`flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br ${c.is_group ? "from-slate-500 to-slate-700" : avatarTone(c.phone)} text-sm font-black text-white`}>
                        {c.is_group ? <Users2 className="h-5 w-5" /> : title.slice(0, 1).toUpperCase()}
                      </div>
                      <span className={`absolute -bottom-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white ${c.is_group ? "bg-slate-600" : "bg-emerald-500"} ${isAr ? "-left-0.5" : "-right-0.5"}`}>
                        {c.is_group ? <Users2 className="h-2.5 w-2.5 text-white" /> : <MessageCircle className="h-2.5 w-2.5 text-white" />}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1 truncate text-sm font-black text-slate-900" dir="ltr">
                            {c.owner_is_sales_customer && (
                              <UserCheck
                                className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                                aria-label={t("عميل مبيعات معروف", "Known sales customer")}
                              />
                            )}
                            <span className="truncate">{title}</span>
                            {rowBadge?.(c.phone)}
                          </p>
                          {rowLine?.(c.phone)}
                          {(() => {
                            const age = leadAgeLabel(c.first_contact_at, isAr, locale);
                            return age ? (
                              <p className="truncate text-[10px] font-bold text-slate-400" dir="auto">
                                🗓 {age}
                              </p>
                            ) : null;
                          })()}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {/* Hot-lead flame — inline next to the time (not overlapping it).
                              Clickable toggle for agents/moderation/managers; a read-only
                              indicator (shown only when hot) for the campaign monitor. */}
                          {!c.is_group && !readOnly && (
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => {
                                e.stopPropagation();
                                void toggleHot(c.phone, !c.hot_lead);
                              }}
                              title={c.hot_lead ? t("عميل مهم — مثبّت", "Hot lead — pinned") : t("تحديد كعميل مهم", "Mark as hot lead")}
                              className={`inline-flex h-5 w-5 items-center justify-center rounded-full transition ${c.hot_lead ? "text-amber-500" : "text-slate-300 hover:text-amber-400"}`}
                            >
                              <Flame className={`h-3.5 w-3.5 ${c.hot_lead ? "fill-amber-500" : ""}`} />
                            </span>
                          )}
                          {!c.is_group && readOnly && c.hot_lead && (
                            <Flame className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                          )}
                          {/* Technical Support: back to unread (or read) without
                              opening it — inside the system, WhatsApp is not told. */}
                          {canMarkUnread && !c.is_group && (
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => {
                                e.stopPropagation();
                                void (Number(c.unread_count) > 0 ? markConversationRead(c.phone) : markConversationUnread(c.phone));
                              }}
                              onKeyDown={(e) => {
                                if (e.key !== "Enter" && e.key !== " ") return;
                                e.preventDefault();
                                e.stopPropagation();
                                void (Number(c.unread_count) > 0 ? markConversationRead(c.phone) : markConversationUnread(c.phone));
                              }}
                              title={Number(c.unread_count) > 0 ? t("تعليم كمقروءة", "Mark as read") : t("تعليم كغير مقروءة", "Mark as unread")}
                              aria-label={Number(c.unread_count) > 0 ? t("تعليم كمقروءة", "Mark as read") : t("تعليم كغير مقروءة", "Mark as unread")}
                              className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 opacity-0 transition hover:bg-violet-100 hover:text-violet-700 focus:opacity-100 group-hover:opacity-100 max-md:opacity-100"
                            >
                              {Number(c.unread_count) > 0 ? <MailOpen className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />}
                            </span>
                          )}
                          <span className="text-[11px] font-semibold text-slate-400" title={fullStampLabel(c.last_message_at, locale)}>{timeLabel(c.last_message_at, locale)}</span>
                        </div>
                      </div>
                      <p className="mt-0.5 truncate text-xs font-medium text-slate-500">
                        <LastMessageTick
                          direction={c.last_message_direction}
                          status={c.last_message_status}
                        />
                        {c.last_message}
                      </p>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <NumberTagChip instance={c.instance} />
                        {c.owner_name ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                            <User2 className="h-2.5 w-2.5" />{c.owner_name.split(" ")[0]}
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">{t("غير مُعيّنة", "Unassigned")}</span>
                        )}
                        {/* Pending handoff to support — this chat is on loan and needs
                            the "Resolved" button pressed to go back to its real owner. */}
                        {c.previous_owner_username && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700"
                            title={t(
                              `🔀 من ${c.previous_owner_name || c.previous_owner_username} — محتاجة ترجع`,
                              `🔀 From ${c.previous_owner_name || c.previous_owner_username} — needs to go back`,
                            )}
                          >
                            {t(
                              `🔀 من ${c.previous_owner_name || c.previous_owner_username} — محتاجة ترجع`,
                              `🔀 From ${c.previous_owner_name || c.previous_owner_username} — needs to go back`,
                            )}
                          </span>
                        )}
                        {busyBy && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                            <Lock className="h-2.5 w-2.5" />{busyBy.split(" ")[0]}
                          </span>
                        )}
                        {c.source_campaign && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-700" title={t(`من كامبين: ${c.source_campaign}`, `From campaign: ${c.source_campaign}`)}>
                            <Sparkles className="h-2.5 w-2.5" />{t("كامبين", "Campaign")}
                          </span>
                        )}
                        {c.source_platform && sourcePlatformMeta[c.source_platform] && (() => {
                          const pm = sourcePlatformMeta[c.source_platform!];
                          const PIcon = pm.icon;
                          return (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${pm.badge}`}
                              title={t(`جاء من إعلان ${pm.label}`, `Came from a ${pm.label} ad`)}
                            >
                              <PIcon className="h-2.5 w-2.5" />{pm.label}
                            </span>
                          );
                        })()}
                        {(() => {
                          // The agent's verdict, beside the name where it is read
                          // without opening the chat. Managers and the campaign
                          // monitor see the same badge on the same row.
                          const ls = leadStatusOf(c.lead_status);
                          if (!ls) return null;
                          return (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${ls.chip}`}
                              title={[
                                isAr ? ls.ar : ls.en,
                                c.lead_note || "",
                                c.lead_status_by ? `— ${c.lead_status_by}` : "",
                              ].filter(Boolean).join(" · ")}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${ls.dot}`} />
                              {isAr ? ls.ar : ls.en}
                            </span>
                          );
                        })()}
                        {c.unread_count > 0 && (
                          <span className="ms-auto flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-violet-600 px-1 text-[10px] font-black text-white">{c.unread_count}</span>
                        )}
                      </div>
                      {/* The note itself, under the row — the one line that says why. */}
                      {c.lead_note ? (
                        <p className="mt-0.5 truncate text-[10.5px] font-semibold text-slate-500" dir="auto">
                          📝 {c.lead_note}
                        </p>
                      ) : null}
                    </div>
                  </button>
                );
              })}
                {/* Top-500 is a live page, not the whole book — this fetches the
                    page after it, once, only when asked; the poll above never
                    calls it. This list is shared by both the redesigned
                    (useNewTheme) and the original layout, so one affordance
                    here covers every brand. */}
                {hasMore && (
                  <div className="flex items-center justify-center border-t border-slate-50 p-3">
                    <button
                      type="button"
                      onClick={() => loadMoreConversations()}
                      disabled={loadingMore}
                      className="rounded-lg px-3 py-1.5 text-xs font-bold text-violet-600 transition hover:bg-violet-50 disabled:cursor-default disabled:opacity-60"
                    >
                      {loadingMore ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("تحميل المزيد", "Load more")}
                    </button>
                  </div>
                )}
                {/* WhatsApp's search: the chats whose MESSAGES hold the word,
                    under the chats whose name or number matched. */}
                {showWordSection && (
                  <div>
                    <p className="sticky top-0 z-10 flex items-center gap-1.5 border-y border-slate-100 bg-slate-50/95 px-3 py-1.5 text-[11px] font-black text-slate-500 backdrop-blur">
                      <Search className="h-3 w-3" />
                      <span className="truncate">
                        {t("رسائل فيها", "Messages with")} «{searchQuery.trim()}»
                      </span>
                      {wordSearching ? (
                        <Loader2 className="ms-auto h-3 w-3 shrink-0 animate-spin" />
                      ) : (
                        <span className="ms-auto shrink-0 rounded-full bg-white px-1.5 text-[10px]">{wordHits?.length ?? 0}</span>
                      )}
                    </p>
                    {(wordHits || []).map((h) => (
                      <button
                        key={`w-${h.phone}`}
                        type="button"
                        onClick={() => openWordHit(h)}
                        className={`flex w-full items-start gap-3 border-b border-slate-50 p-3 text-start transition hover:bg-slate-50 ${h.phone === activePhone ? "bg-violet-50" : ""}`}
                      >
                        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${avatarTone(h.phone)} text-xs font-black text-white`}>
                          {(h.customer_name || h.phone).slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-[13px] font-black text-slate-900" dir="ltr">{h.customer_name || h.phone}</p>
                            <span className="shrink-0 text-[10.5px] font-semibold text-slate-400">{timeLabel(h.matched_at, locale)}</span>
                          </div>
                          <p className="mt-0.5 truncate text-xs font-medium text-slate-600" dir="auto">
                            {String(h.direction || "").toLowerCase() === "outbound" ? (
                              <span className="font-bold text-slate-400">{t("انت: ", "You: ")}</span>
                            ) : null}
                            {highlightMatch(h.snippet, searchQuery)}
                          </p>
                          {h.count > 1 && (
                            <p className="mt-0.5 text-[10px] font-bold text-violet-600">
                              {t(`${h.count} رسائل فيها الكلمة`, `${h.count} matching messages`)}
                            </p>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Technical Support: right-click on a chat in the list. */}
        {rowMenu && (
          <div
            role="menu"
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: Math.min(rowMenu.y, (typeof window !== "undefined" ? window.innerHeight : 800) - 60),
              left: Math.min(rowMenu.x, (typeof window !== "undefined" ? window.innerWidth : 1200) - 210),
            }}
            className="z-[80] w-52 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-xl"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => void (rowMenu.unread ? markConversationRead(rowMenu.phone) : markConversationUnread(rowMenu.phone))}
              className="flex w-full items-center gap-2 px-3 py-2 text-start font-bold text-slate-700 transition hover:bg-violet-50 hover:text-violet-700"
            >
              {rowMenu.unread ? <MailOpen className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
              {rowMenu.unread ? t("تعليم كمقروءة", "Mark as read") : t("تعليم كغير مقروءة", "Mark as unread")}
            </button>
          </div>
        )}

        {/* -------- MIDDLE: thread -------- */}
        <div
          className={`relative flex flex-col overflow-hidden border border-slate-200 bg-slate-50 ${
            useNewTheme ? (shownExtra ? "hidden" : "h-[calc(100vh-130px)]") : "h-[72vh] rounded-2xl shadow-[0_18px_42px_rgba(15,23,42,0.07)]"
          }`}
          // Drop a photo, video or file anywhere on the chat (WhatsApp Web's drag & drop).
          onDragOver={active ? onThreadDragOver : undefined}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
          }}
          onDrop={active ? onThreadDrop : undefined}
        >
          {active && dragOver && (
            <div className="pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-violet-400 bg-violet-50/85">
              <p className="flex items-center gap-2 text-sm font-black text-violet-700">
                <Paperclip className="h-4 w-4" />
                {t("سيب الملف هنا عشان تبعته", "Drop the file here to send it")}
              </p>
            </div>
          )}
          {active ? (
            <>
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className={`flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br ${active.is_group ? "from-slate-500 to-slate-700" : avatarTone(active.phone)} text-sm font-black text-white`}>
                    {active.is_group ? <Users2 className="h-5 w-5" /> : (active.customer_name || active.phone).slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    {editingName && !active.is_group ? (
                      <div className="flex items-center gap-1">
                        <input
                          value={nameInput}
                          onChange={(e) => setNameInput(e.target.value)}
                          autoFocus
                          dir="auto"
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void saveCustomerName(active.phone, nameInput);
                            if (e.key === "Escape") setEditingName(false);
                          }}
                          placeholder={t("اسم العميل", "Customer name")}
                          className="w-44 rounded-lg border border-violet-300 px-2 py-1 text-sm font-bold text-slate-900 outline-none focus:border-violet-500"
                        />
                        <button onClick={() => void saveCustomerName(active.phone, nameInput)} disabled={savingName} className="rounded-md p-1 text-emerald-600 hover:bg-emerald-50" title={t("حفظ", "Save")}>
                          {savingName ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                        </button>
                        <button onClick={() => setEditingName(false)} className="rounded-md p-1 text-slate-400 hover:bg-slate-100" title={t("إلغاء", "Cancel")}>
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-black text-slate-900" dir="ltr">{active.customer_name || active.phone}</p>
                        {!readOnly && !active.is_group && (
                          <button
                            onClick={() => {
                              setNameInput(active.customer_name || "");
                              setEditingName(true);
                            }}
                            title={t("تسمية العميل (يتزامن مع أودو)", "Name the customer (syncs to Odoo)")}
                            className="rounded-md p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-violet-600"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-500" dir={active.is_group ? "rtl" : "ltr"}>
                      {active.is_group ? (
                        <><Users2 className="h-3 w-3" />{t("مجموعة واتساب", "WhatsApp group")}</>
                      ) : (
                        <><MessageCircle className="h-3 w-3" />{active.phone}</>
                      )}
                      <NumberTagChip instance={active.instance} />
                    </p>
                    {/* Pending handoff to support — mirrors the list row's chip, so it
                        reads the same way once the conversation is actually open. */}
                    {active.previous_owner_username && (
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-amber-700" dir="auto">
                        {t(
                          `🔀 من ${active.previous_owner_name || active.previous_owner_username} — محتاجة ترجع`,
                          `🔀 From ${active.previous_owner_name || active.previous_owner_username} — needs to go back`,
                        )}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {/* Technical Support: leave this chat as unread for later
                      (inside the system only — the customer sees nothing). */}
                  {canMarkUnread && !active.is_group && (
                    <button
                      onClick={() => void markConversationUnread(active.phone)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 transition hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700"
                      title={t("ترجع المحادثة غير مقروءة في السيستم بس — العميل مش هيشوف أي تغيير", "Back to unread in the system only — the customer sees no change")}
                    >
                      <Mail className="h-3.5 w-3.5" />
                      {t("غير مقروءة", "Unread")}
                    </button>
                  )}
                  {/* Sale/Call act on a single customer number — hidden for
                      groups, whose "phone" is a group id, not a reachable line. */}
                  {!readOnly && !active.is_group && (
                    <button
                      onClick={() => void toggleHot(active.phone, !active.hot_lead)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${active.hot_lead ? "border-amber-400 bg-amber-100 text-amber-700" : "border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100"}`}
                      title={active.hot_lead ? t("عميل مهم — مثبّت في الأعلى", "Hot lead — pinned on top") : t("تحديد كعميل مهم (يثبت في الأعلى)", "Mark as hot lead (pins to top)")}
                    >
                      <Flame className={`h-3.5 w-3.5 ${active.hot_lead ? "fill-amber-500" : ""}`} />
                      {active.hot_lead ? t("مهم", "Hot") : t("مهم؟", "Hot?")}
                    </button>
                  )}
                  {/* The agent's verdict on this lead. Opens the editor below with
                      whatever is already recorded, so re-opening it never wipes a
                      note someone wrote earlier. */}
                  {!readOnly && !active.is_group && (() => {
                    const ls = leadStatusOf(active.lead_status);
                    return (
                      <button
                        onClick={() => {
                          setStatusDraft({
                            key: (ls?.key as LeadStatusKey) || "",
                            note: active.lead_note || "",
                            product: active.purchase_product || "",
                            price: active.purchase_price != null ? String(active.purchase_price) : "",
                          });
                          setStatusOpen((v) => !v);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${ls ? ls.chip : "border-violet-300 bg-violet-50 text-violet-700 hover:bg-violet-100"}`}
                        title={t("تسجيل حالة الليد", "Record the lead status")}
                      >
                        {ls ? <span className={`h-2 w-2 rounded-full ${ls.dot}`} /> : <Tag className="h-3.5 w-3.5" />}
                        {ls ? (isAr ? ls.ar : ls.en) : t("حالة الليد", "Lead status")}
                      </button>
                    );
                  })()}
                  {!readOnly && !active.is_group && (
                    <button
                      onClick={() => {
                        setSaleOpen((v) => !v);
                        setSaleMsg("");
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100"
                      title={t("تسجيل بيع تم عبر الواتساب", "Record a sale made over WhatsApp")}
                    >
                      <BadgeDollarSign className="h-3.5 w-3.5" />
                      {t("بيع", "Sale")}
                    </button>
                  )}
                  {/* Hand this customer to Technical Support — opens a ticket and
                      moves them out of sales into support. Shown for moderation and
                      for the sales call center (product brands), hidden for Sanad
                      (charity) and inside the support workspace itself. */}
                  {!readOnly &&
                    !active.is_group &&
                    teamScope !== "birdie_support" &&
                    (teamScope === "moderation" ||
                      (active.line_brand || defaultBrand || "").toLowerCase() !== "sanad") && (
                    <button
                      onClick={handoffActiveToSupport}
                      disabled={handingOff}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700 transition hover:bg-amber-100 disabled:opacity-50"
                      title={t("تحويل العميل لإدارة الدعم الفني", "Hand this customer to Technical Support")}
                    >
                      {handingOff ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LifeBuoy className="h-3.5 w-3.5" />}
                      {t("تحويل للدعم", "To Support")}
                    </button>
                  )}
                  {/* The mirror of "To Support": support marks a ticket done and the
                      customer goes straight back to the sales/moderation agent who
                      handed them over — never any other agent, never unassigned.
                      Only on an actual pending handoff (previous_owner_username set) —
                      not on every conversation a support agent happens to have open. */}
                  {!readOnly && !active.is_group && teamScope === "birdie_support" && active.previous_owner_username && !hideLegacyResolve && (
                    <button
                      onClick={resolveActiveCase}
                      disabled={resolving}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
                      title={t("تم الحل — إرجاع المحادثة للإيجنت الأصلي", "Resolved — send back to the original agent")}
                    >
                      {resolving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      {t("تم الحل", "Resolved")}
                    </button>
                  )}
                  {/* Dropped on the redesigned MegaChat pages (Birdie/Melsya sales +
                      Birdie Support) per the agents' own request — leaves Hot?/Lead
                      status/Sale/To Support with the room to read clearly. Untouched
                      everywhere else (Sanad, UAE, moderation, managers) that still
                      relies on calling from here. */}
                  {!readOnly && enableCalling && !active.is_group && !useNewTheme && (
                    <button
                      onClick={callCustomer}
                      disabled={calling}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                      title={t("اتصال بالعميل", "Call customer")}
                    >
                      {calling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PhoneCall className="h-3.5 w-3.5" />}
                      {t("اتصال", "Call")}
                    </button>
                  )}
                  {me?.seeAll && (
                    <button
                      onClick={() => {
                        setDeleteOpen(true);
                        setDeletePw("");
                        setDeleteError("");
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                      title={t("حذف المحادثة من العرض (بباسورد الأدمن)", "Delete conversation from view (admin password)")}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {t("حذف", "Delete")}
                    </button>
                  )}
                  {loadingThread && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
                </div>
              </div>

              {/* Technical Support case bar (status, who sent it, actions) — support page only. */}
              {threadTop && active && !active.is_group && threadTop(active.phone, active)}

              {/* ---- lead status editor ------------------------------------- */}
              {statusOpen && active && !readOnly && (
                <div className="border-b border-violet-100 bg-violet-50/70 px-4 py-3">
                  <p className="mb-2 inline-flex items-center gap-1.5 text-xs font-black text-violet-800">
                    <Tag className="h-3.5 w-3.5" />
                    {t("ما الذي قاله العميل؟", "What did the customer say?")}
                  </p>

                  <div className="flex flex-wrap gap-1.5">
                    {LEAD_STATUS_KEYS.map((key) => {
                      const meta = LEAD_STATUS[key];
                      const picked = statusDraft.key === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() =>
                            setStatusDraft((d) => ({ ...d, key: picked ? "" : key }))
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                            picked ? meta.chip + " ring-2 ring-violet-300" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
                          {isAr ? meta.ar : meta.en}
                        </button>
                      );
                    })}
                  </div>

                  {/* Purchases carry what and for how much; the date is recorded for
                      them automatically, so there is nothing to type for it. */}
                  {statusDraft.key === "purchased" && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2">
                      <span className="text-[11px] font-black text-amber-800">
                        {t("تفاصيل الشراء", "Purchase details")}
                      </span>
                      <input
                        value={statusDraft.product}
                        onChange={(e) => setStatusDraft((d) => ({ ...d, product: e.target.value }))}
                        placeholder={t("المنتج (مثال: Mirror)", "Product (e.g. Mirror)")}
                        className="min-w-[150px] flex-1 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-amber-400"
                        dir="auto"
                      />
                      <input
                        value={statusDraft.price}
                        onChange={(e) =>
                          setStatusDraft((d) => ({ ...d, price: e.target.value.replace(/[^\d.]/g, "") }))
                        }
                        inputMode="decimal"
                        placeholder={t("السعر", "Price")}
                        className="w-28 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-amber-400"
                      />
                      <span className="text-[11px] font-bold text-amber-700">
                        {t("التاريخ يُسجَّل تلقائيًا", "Date is recorded automatically")}
                      </span>
                    </div>
                  )}

                  <input
                    value={statusDraft.note}
                    onChange={(e) => setStatusDraft((d) => ({ ...d, note: e.target.value.slice(0, 160) }))}
                    placeholder={t("وصف قصير يظهر جوار اسم العميل…", "A short note shown beside the customer's name…")}
                    className="mt-2 w-full rounded-lg border border-violet-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-violet-400"
                    dir="auto"
                    maxLength={160}
                  />

                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={savingStatus}
                      onClick={() =>
                        void saveLeadStatus(active.phone, statusDraft.key, statusDraft.note, statusDraft.product, statusDraft.price)
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-violet-700 disabled:opacity-50"
                    >
                      {savingStatus ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                      {t("حفظ", "Save")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatusOpen(false)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
                    >
                      {t("إلغاء", "Cancel")}
                    </button>
                    {active.lead_status && (
                      <button
                        type="button"
                        disabled={savingStatus}
                        onClick={() => void saveLeadStatus(active.phone, "", "")}
                        className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                      >
                        {t("مسح الحالة", "Clear")}
                      </button>
                    )}
                    {active.lead_status_by && (
                      <span className="text-[11px] font-semibold text-slate-500">
                        {t("آخر تحديث:", "Last set by:")} {active.lead_status_by}
                        {active.lead_status_at ? ` · ${timeLabel(active.lead_status_at, locale)}` : ""}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {saleOpen && (
                <div className="border-b border-emerald-100 bg-emerald-50/70 px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800">
                      <BadgeDollarSign className="h-3.5 w-3.5" />
                      {t("تم البيع؟ اختر الجهاز والمبلغ", "Made a sale? Pick the device & amount")}
                    </span>
                    {saleProducts.length > 0 && (
                      <select
                        value={saleProductId}
                        onChange={(e) => {
                          setSaleProductId(e.target.value);
                          const p = findProduct(e.target.value);
                          if (p) setSaleAmount(String(p.price));
                          if (saleMsg) setSaleMsg("");
                        }}
                        className="rounded-lg border border-emerald-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-emerald-400"
                      >
                        <option value="">{t("— الجهاز —", "— device —")}</option>
                        {saleProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {(isAr ? p.ar : p.en)} — {p.price}
                          </option>
                        ))}
                      </select>
                    )}
                    <div className="relative ms-auto">
                      <input
                        value={saleAmount}
                        onChange={(e) => {
                          setSaleAmount(e.target.value);
                          if (saleMsg) setSaleMsg("");
                        }}
                        inputMode="decimal"
                        placeholder={t("المبلغ", "Amount")}
                        className="w-32 rounded-lg border border-emerald-200 bg-white py-1.5 pe-10 ps-2 text-sm text-slate-800 outline-none focus:border-emerald-400"
                      />
                      <span className="pointer-events-none absolute inset-y-0 end-2 flex items-center text-[11px] font-black text-emerald-700">
                        {saleSymbol}
                      </span>
                    </div>
                    <button
                      onClick={() => void recordSale()}
                      disabled={savingSale}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-black text-white transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {savingSale ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BadgeDollarSign className="h-3.5 w-3.5" />}
                      {t("تسجيل", "Record")}
                    </button>
                  </div>
                </div>
              )}

              {saleMsg && (
                <div className="border-b border-emerald-100 bg-emerald-50 px-4 py-2 text-center text-xs font-bold text-emerald-800">
                  {saleMsg}
                </div>
              )}
              {enableCalling && callMsg && (
                <div className="border-b border-slate-100 bg-emerald-50 px-4 py-2 text-center text-xs font-bold text-emerald-800">
                  {callMsg}
                </div>
              )}

              <div
                ref={threadRef}
                className="flex-1 space-y-3 overflow-y-auto p-4"
                onScroll={reactPicker ? () => setReactPicker(null) : undefined}
              >
                {loadingThread && messages.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-slate-400"><Loader2 className="h-6 w-6 animate-spin" /></div>
                ) : messages.length === 0 && activeNotes.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-400">
                    <MessageCircle className="h-8 w-8" />
                    <p className="text-sm font-semibold">{t("لا توجد رسائل بعد", "No messages yet")}</p>
                  </div>
                ) : (
                  messages.map((m, i) => {
                    const out = String(m.direction || "").toLowerCase() !== "inbound";
                    // A date chip wherever a new day starts (and above the first message).
                    const dayKey = localDayKey(m.created_at);
                    const newDay = Boolean(dayKey) && dayKey !== localDayKey(messages[i - 1]?.created_at);
                    return (
                      <Fragment key={m.id}>
                      {newDay ? (
                        <div role="separator" className="flex justify-center py-0.5">
                          <span className="rounded-lg border border-slate-200 bg-white/95 px-3 py-1 text-[11px] font-bold text-slate-500 shadow-sm">
                            {dayChipLabel(m.created_at, locale, isAr)}
                          </span>
                        </div>
                      ) : null}
                      <div id={`msg-${m.id}`} className={`group flex items-center gap-1.5 ${out ? "justify-end" : "justify-start"}`}>
                        {/* Per-message actions. They sit outside the bubble and appear
                            on hover (always visible on touch, which has no hover). */}
                        <div className={`flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 max-md:opacity-100 ${out ? "order-first" : "order-last"}`}>
                          <button
                            type="button"
                            onClick={() => { setReplyTo(m); }}
                            title={t("رد على هذه الرسالة", "Reply to this message")}
                            aria-label={t("رد على هذه الرسالة", "Reply to this message")}
                            className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-violet-600"
                          >
                            <Reply className="h-3.5 w-3.5" />
                          </button>
                          {(m.body || "").trim() ? (
                            <button
                              type="button"
                              onClick={() => void copyMessage(m)}
                              title={t("نسخ النص", "Copy text")}
                              aria-label={t("نسخ النص", "Copy text")}
                              className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-violet-600"
                            >
                              {copiedId === m.id
                                ? <Check className="h-3.5 w-3.5 text-emerald-600" />
                                : <Copy className="h-3.5 w-3.5" />}
                            </button>
                          ) : null}
                          {canReactTo(m) ? (
                            <button
                              type="button"
                              // Keeps the picker's click-outside from closing it first,
                              // so this button toggles it.
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                const r = e.currentTarget.getBoundingClientRect();
                                setReactPicker((cur) =>
                                  cur?.message.id === m.id
                                    ? null
                                    : { message: m, rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right } },
                                );
                              }}
                              title={t("ريأكشن", "React")}
                              aria-label={t("ريأكشن", "React")}
                              className={`rounded-full p-1.5 transition hover:bg-slate-100 hover:text-violet-600 ${reactPicker?.message.id === m.id ? "bg-slate-100 text-violet-600" : "text-slate-400"}`}
                            >
                              <SmilePlus className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                          {canEditMessage(m) ? (
                            <button
                              type="button"
                              onClick={() => startEdit(m)}
                              title={t("تعديل الرسالة (لحد 15 دقيقة من إرسالها)", "Edit (up to 15 minutes after sending)")}
                              aria-label={t("تعديل الرسالة", "Edit message")}
                              className={`rounded-full p-1.5 transition hover:bg-slate-100 hover:text-violet-600 ${editing?.id === m.id ? "bg-slate-100 text-violet-600" : "text-slate-400"}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                          {canForward(m) ? (
                            <button
                              type="button"
                              onClick={() => setForwardMsg(m)}
                              title={t("تحويل لعميل تاني على نفس الخط", "Forward to another customer on this line")}
                              aria-label={t("تحويل الرسالة", "Forward message")}
                              className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-violet-600"
                            >
                              <Forward className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                        {(() => {
                          // Reactions under the bubble, WhatsApp-style: the customer's
                          // and ours side by side, one pill.
                          const theirs = m.raw_payload?.reaction || "";
                          const ours = m.raw_payload?.agent_reaction || "";
                          const pills = theirs && ours && theirs === ours ? [{ e: theirs, n: 2 }] : [theirs, ours].filter(Boolean).map((e) => ({ e, n: 1 }));
                          const hasReactions = pills.length > 0;
                          return (
                        <div
                          className={`relative max-w-[75%] rounded-2xl px-3.5 py-2 shadow-sm transition-shadow ${hasReactions ? "mb-3.5" : ""} ${
                            flashId === m.id ? "ring-2 ring-amber-400 ring-offset-2" : ""
                          } ${
                            out
                              ? useNewTheme
                                ? "rounded-br-md text-slate-800"
                                : "rounded-br-md bg-violet-600 text-white"
                              : "rounded-bl-md border border-slate-200 bg-white text-slate-800"
                          }`}
                          style={out && useNewTheme ? { background: "var(--mc-amber-soft)" } : undefined}
                        >
                          {hasReactions ? (
                            <button
                              type="button"
                              disabled={!canReactTo(m)}
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                const r = e.currentTarget.getBoundingClientRect();
                                setReactPicker({ message: m, rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right } });
                              }}
                              title={[
                                theirs ? `${active?.customer_name || t("العميل", "Customer")}: ${theirs}` : "",
                                ours
                                  ? `${m.raw_payload?.agent_reaction_by && m.raw_payload.agent_reaction_by !== me?.username ? m.raw_payload.agent_reaction_by : t("انت", "You")}: ${ours}`
                                  : "",
                              ].filter(Boolean).join(" · ")}
                              className={`absolute -bottom-3.5 z-10 flex items-center gap-0.5 rounded-full border border-slate-200 bg-white px-1.5 py-0.5 text-[13px] leading-none text-slate-700 shadow-sm transition enabled:hover:scale-105 disabled:cursor-default ${out ? "end-2" : "start-2"}`}
                            >
                              {pills.map((p) => (
                                <span key={p.e} className="inline-flex items-center gap-0.5">
                                  {p.e}
                                  {p.n > 1 ? <span className="text-[10px] font-bold text-slate-500">{p.n}</span> : null}
                                </span>
                              ))}
                            </button>
                          ) : null}
                          {m.raw_payload?.forwarded ? (
                            <p className={`mb-0.5 flex items-center gap-1 text-[10.5px] font-semibold italic ${out && !useNewTheme ? "text-violet-200" : "text-slate-400"}`}>
                              <Forward className="h-3 w-3" />
                              {t("محوّلة", "Forwarded")}
                            </p>
                          ) : null}
                          {/* The quoted message, when this one is a reply. Clicking it
                              scrolls to the original, the way WhatsApp does. */}
                          {m.raw_payload?.context?.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                const q = quotedOf(m);
                                if (q) document.getElementById(`msg-${q.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
                              }}
                              className={`mb-1.5 block w-full rounded-lg border-r-[3px] px-2 py-1 text-right text-[11px] leading-snug ${
                                out
                                  ? useNewTheme
                                    ? "border-amber-600/40 text-slate-600"
                                    : "border-violet-300 bg-violet-500/40 text-violet-50"
                                  : "border-violet-400 bg-slate-50 text-slate-500"
                              }`}
                              style={out && useNewTheme ? { background: "rgba(0,0,0,0.06)" } : undefined}
                            >
                              {(() => {
                                const q = quotedOf(m);
                                return q ? previewOf(q) : m.raw_payload?.context?.body || t("رسالة مقتبسة", "Quoted message");
                              })()}
                            </button>
                          ) : null}
                          {/* Inside a group, label each inbound message with the
                              participant who sent it (WhatsApp-style). */}
                          {!out && active?.is_group && m.raw_payload?.pushName && (
                            <p className="mb-0.5 text-[11px] font-black text-emerald-600" dir="auto">{m.raw_payload.pushName}</p>
                          )}
                          {m.raw_payload?.location ? (
                            // WhatsApp location pin → a tappable Google Maps link.
                            <a
                              href={`https://www.google.com/maps?q=${m.raw_payload.location.latitude},${m.raw_payload.location.longitude}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-bold underline ${out ? (useNewTheme ? "text-slate-800" : "text-white") : "text-violet-700"}`}
                            >
                              📍 {m.raw_payload.location.name || m.raw_payload.location.address || t("فتح الموقع على الخريطة", "Open location on map")}
                            </a>
                          ) : m.raw_payload?.media_kind === "audio" && m.raw_payload?.media_data_url ? (
                            // Voice notes we recorded in the composer carry their
                            // own inline data; everything from WhatsApp streams
                            // from the media store.
                            <audio
                              controls
                              src={m.raw_payload.media_data_url}
                              className="h-9 max-w-[220px]"
                            />
                          ) : m.raw_payload?.media ? (
                            <WhatsAppMessageMedia
                              waMessageId={m.wa_message_id}
                              media={m.raw_payload.media}
                              // The body is a placeholder like "[صورة]" when the
                              // customer sent no caption — don't repeat it.
                              caption={/^\[.+\]$/.test((m.body || "").trim()) ? undefined : m.body}
                              outbound={out}
                              isAr={isAr}
                            />
                          ) : (
                            <p className="whitespace-pre-wrap break-words text-sm font-medium leading-6">{linkify(m.body)}</p>
                          )}
                          {out && m.status === "failed" ? (
                            <p
                              title={m.raw_payload?.failure?.detail || undefined}
                              className="mt-1 rounded-lg bg-rose-50 px-2 py-1 text-[10.5px] font-bold leading-snug text-rose-700"
                            >
                              {t("لم تصل:", "Not delivered:")}{" "}
                              {m.raw_payload?.failure?.title
                                || t("رفضها واتساب", "WhatsApp refused it")}
                              {m.raw_payload?.failure?.code ? ` (${m.raw_payload.failure.code})` : ""}
                            </p>
                          ) : null}
                          {out && m.raw_payload?.sales_reply ? (
                            <p className="mt-1 rounded-lg bg-sky-50 px-2 py-1 text-[10.5px] font-bold leading-snug text-sky-700">
                              {t("اتبعتت من رقم الدعم الفني (العميل كان كاتب للدعم)", "Sent from the Technical Support number (the customer last wrote to support)")}
                            </p>
                          ) : null}
                          <p className={`mt-1 flex items-center gap-1 text-[10px] ${out ? `justify-end ${useNewTheme ? "text-slate-500" : "text-violet-200"}` : "text-slate-400"}`}>
                            <NumberTagChip instance={m.raw_payload?.instance} compact onDark={out && !useNewTheme} />
                            {/* WhatsApp's "Edited", before the time. A manager can
                                read what it said before (hover). */}
                            {m.raw_payload?.edited_at ? (
                              <span
                                className="font-semibold italic"
                                title={
                                  me?.seeAll && m.raw_payload.original_body
                                    ? `${t("قبل التعديل:", "Before the edit:")} ${m.raw_payload.original_body}`
                                    : undefined
                                }
                              >
                                {t("معدّلة", "Edited")}
                              </span>
                            ) : null}
                            <span title={fullStampLabel(m.created_at, locale)}>{clockLabel(m.created_at, locale)}</span>
                            {out && m.status === "sending" && <Loader2 className="h-3 w-3 animate-spin" />}
                            {out && m.status === "failed" && <span className={useNewTheme ? "text-rose-600" : "text-rose-200"}>✕</span>}
                            {/* sent = single ✓ · delivered = ✓✓ · read = blue ✓✓ */}
                            {out && m.status === "sent" && <Check className={`h-3 w-3 ${useNewTheme ? "text-slate-500" : "text-violet-200"}`} />}
                            {out && m.status === "delivered" && <CheckCheck className={`h-3 w-3 ${useNewTheme ? "text-slate-500" : "text-violet-200"}`} />}
                            {out && m.status === "read" && <CheckCheck className={`h-3 w-3 ${useNewTheme ? "text-sky-600" : "text-sky-300"}`} />}
                          </p>
                        </div>
                          );
                        })()}
                      </div>
                      </Fragment>
                    );
                  })
                )}
                {activeNotes.map((n) => (
                  <div key={n.id} className="mx-auto max-w-md rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center">
                    <p className="flex items-center justify-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-amber-700">
                      <StickyNote className="h-3 w-3" />{t("ملاحظة داخلية (محلية)", "Internal note (local)")}
                    </p>
                    <p className="mt-1 text-xs font-semibold text-amber-900">{n.body}</p>
                    <p className="mt-1 text-[10px] font-medium text-amber-500">{n.author} · {n.at}</p>
                  </div>
                ))}
              </div>

              {forwardMsg && (
                <ForwardDialog
                  preview={forwardPreview(forwardMsg)}
                  lineLabel={forwardLine ? (forwardLine === "birdie_support_2" ? t("خط الدعم الفني", "the Technical Support line") : numberTag(forwardLine)?.label || forwardLine) : null}
                  candidates={forwardCandidates}
                  isAr={isAr}
                  onForward={(phones, report) => forwardMessage(forwardMsg, phones, report)}
                  onClose={() => setForwardMsg(null)}
                />
              )}

              {reactPicker && (
                <ReactionPicker
                  anchor={reactPicker.rect}
                  current={reactPicker.message.raw_payload?.agent_reaction || ""}
                  isAr={isAr}
                  onPick={(emoji) => void sendReaction(reactPicker.message, emoji)}
                  onClose={() => setReactPicker(null)}
                />
              )}

              {readOnly ? (
                <div className="border-t border-slate-200 bg-white p-3">
                  <p className="flex items-center justify-center gap-2 rounded-lg bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-500">
                    <Eye className="h-4 w-4" />
                    {t("وضع المتابعة فقط — لا يمكنك الرد أو التعديل", "View-only monitor — you cannot reply or edit")}
                  </p>
                </div>
              ) : (
              <div className="border-t border-slate-200 bg-white p-3">
                {lockedByOther && (
                  <p className="mb-2 flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    {t(
                      `${lock?.byName || "موظف آخر"} بيشتغل على المحادثة دي دلوقتي — العرض فقط`,
                      `${lock?.byName || "Another agent"} is handling this conversation — view only`,
                    )}
                  </p>
                )}
                {sendError && (
                  <p className="mb-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700">{sendError}</p>
                )}
                {/* Editing one of our messages: WhatsApp's "Edit message" strip.
                    Enter saves, Esc (or ✕) leaves the message as it was. */}
                {editing ? (
                  <div className="mb-2 flex items-start gap-2 rounded-xl border-r-[3px] border-emerald-500 bg-emerald-50 px-3 py-2">
                    <Pencil className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-black uppercase tracking-wide text-emerald-700">
                        {t("تعديل الرسالة", "Editing the message")}
                        {(() => {
                          const left = EDIT_WINDOW_MS - (nowTick - new Date(editing.created_at).getTime());
                          const mins = Math.max(0, Math.ceil(left / 60000));
                          return ` · ${t(`فاضل ${mins} دقيقة`, `${mins} min left`)}`;
                        })()}
                      </p>
                      <p className="truncate text-xs font-semibold text-slate-600">{previewOf(editing)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={cancelEdit}
                      title={t("إلغاء التعديل", "Cancel edit")}
                      aria-label={t("إلغاء التعديل", "Cancel edit")}
                      className="shrink-0 rounded-full p-1 text-slate-400 transition hover:bg-white hover:text-rose-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
                {/* What we are replying to — mirrors WhatsApp's quoted strip, and is
                    the only way the agent can tell which message the reply attaches to. */}
                {replyTo && mode === "reply" && !editing ? (
                  <div className="mb-2 flex items-start gap-2 rounded-xl border-r-[3px] border-violet-500 bg-violet-50 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-black uppercase tracking-wide text-violet-600">
                        {t("ردًا على", "Replying to")}
                        {" · "}
                        {String(replyTo.direction || "").toLowerCase() === "inbound"
                          ? (active?.customer_name || t("العميل", "Customer"))
                          : t("أنت", "You")}
                      </p>
                      <p className="truncate text-xs font-semibold text-slate-600">{previewOf(replyTo)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      title={t("إلغاء الرد", "Cancel reply")}
                      aria-label={t("إلغاء الرد", "Cancel reply")}
                      className="shrink-0 rounded-full p-1 text-slate-400 transition hover:bg-white hover:text-rose-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
                {(() => {
                  // WhatsApp refuses free text more than 24h after the customer's
                  // last message (131047). The agent used to discover that only
                  // after writing a full reply and pressing send, so say it first.
                  if (mode !== "reply") return null;
                  const win = serviceWindow(messages);
                  if (win.open || replyLineFree) return null;
                  return (
                    <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2">
                      <Clock className="h-4 w-4 shrink-0 text-amber-600" />
                      <p className="min-w-0 flex-1 text-[11.5px] font-bold leading-snug text-amber-900">
                        {win.reason === "never_wrote"
                          ? t(
                              "العميل ده لسه مبعتش أى رسالة — واتساب مبيسمحش بنص حر، لازم قالب معتمد.",
                              "This customer has never written — WhatsApp allows only an approved template.",
                            )
                          : t(
                              `آخر رسالة من العميل من ${formatSince(win.lastInboundAt!, true)} — عدّت الـ24 ساعة، فواتساب هيرفض أى نص حر. استخدم قالب معتمد.`,
                              `The customer last wrote ${formatSince(win.lastInboundAt!, false)} ago — past the 24-hour window, so WhatsApp will refuse plain text. Use an approved template.`,
                            )}
                      </p>
                      {!readOnly && (
                        <button
                          onClick={() => {
                            setTplPhone(active.phone);
                            setTplName(active.customer_name || "");
                            // "Line (auto)" sends brand="", and the backend reads an
                            // empty brand as "not a Cloud brand at all" rather than
                            // "pick for me" — so with no line pre-filled, the official
                            // Birdie/Melsya number was never even tried and the send
                            // failed with "no number for this line" despite the
                            // templates being approved and live. The conversation
                            // already knows its own real line; use it instead of auto.
                            setTplBrand(realBrandForInstance(active.instance) || active.line_brand || "");
                            setTplSel("");
                            setTplErr("");
                            setTplOpen(true);
                            // Same as the "New message (template)" button: the dialog is
                            // useless without the approved-template list, and this banner
                            // path used to open it empty. Load them here too.
                            void loadTemplatesOnce();
                          }}
                          className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-black text-white transition hover:bg-amber-700"
                        >
                          {t("اختار قالب", "Pick a template")}
                        </button>
                      )}
                    </div>
                  );
                })()}
                <div className="mb-2 flex items-center gap-1">
                  <button onClick={() => setMode("reply")} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${mode === "reply" ? "bg-violet-100 text-violet-700" : "text-slate-500 hover:bg-slate-100"}`}>
                    <MessageCircle className="h-3.5 w-3.5" />{t("رد", "Reply")}
                  </button>
                  <button onClick={() => { if (editing) cancelEdit(); setMode("note"); }} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${mode === "note" ? "bg-amber-100 text-amber-700" : "text-slate-500 hover:bg-slate-100"}`}>
                    <StickyNote className="h-3.5 w-3.5" />{t("ملاحظة", "Note")}
                  </button>
                  {/* Technical Support: the team's ready-made replies ("/" in the message opens them too). */}
                  {canQuickReply && (
                    <button
                      ref={quickButtonRef}
                      onClick={() => {
                        if (editing) cancelEdit();
                        setMode("reply");
                        setQuickQuery("");
                        setQuickIndex(0);
                        setQuickOpen((v) => !v);
                      }}
                      title={t("ردود جاهزة — أو اكتب / في أول الرسالة", "Quick replies — or type / at the start of a message")}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${quickPanelOpen ? "bg-emerald-100 text-emerald-700" : "text-slate-500 hover:bg-slate-100"}`}
                    >
                      <Zap className="h-3.5 w-3.5" />{t("ردود جاهزة", "Quick replies")}
                    </button>
                  )}

                  {/* Admin: choose which of OUR WhatsApp numbers to send from. */}
                  {me?.seeAll && mode === "reply" && (
                    <label className="ms-auto inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
                      {t("الإرسال من:", "Send from:")}
                      <select
                        value={sendFromBrand}
                        onChange={(e) => setSendFromBrand(e.target.value)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 outline-none focus:border-violet-300"
                      >
                        <option value="">{t("تلقائي", "Auto")}</option>
                        <option value="sanad">{t("سند (مصر)", "Sanad (EG)")}</option>
                        <option value="birdie">{t("Birdie / Melsya (السعودية)", "Birdie / Melsya (KSA)")}</option>
                        <option value="uae">{t("الإمارات", "UAE")}</option>
                      </select>
                    </label>
                  )}
                </div>
                {attachment && mode === "reply" && (
                  <div className="mb-2 flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-2">
                    {attachment.previewUrl && attachment.mimeType.startsWith("video/") ? (
                      <video src={attachment.previewUrl} muted className="h-10 w-10 rounded-lg object-cover" />
                    ) : attachment.previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={attachment.previewUrl} alt="" className="h-10 w-10 rounded-lg object-cover" />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white text-[9px] font-black text-violet-700">
                        {attachment.mimeType.startsWith("audio/") ? "AUDIO" : "FILE"}
                      </div>
                    )}
                    <span className="min-w-0 flex-1 truncate text-xs font-bold text-slate-700">{attachment.filename}</span>
                    <button onClick={() => setAttachment(null)} className="rounded-full p-1 text-slate-400 hover:bg-white hover:text-rose-600">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
                <div className={`relative flex items-end gap-2 rounded-2xl border p-2 ${mode === "note" ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-slate-50"}`}>
                  {quickPanelOpen && (
                    <div
                      ref={quickPanelRef}
                      role="listbox"
                      aria-label={t("ردود جاهزة", "Quick replies")}
                      className="absolute inset-x-0 bottom-full z-30 mb-2 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
                    >
                      <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
                        <Zap className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        {slashMode ? (
                          <p className="flex-1 text-[11px] font-bold text-slate-500">
                            {t("ردود جاهزة — كمّل كتابة عشان تدوّر، و Enter عشان تختار", "Quick replies — keep typing to search, Enter to pick")}
                          </p>
                        ) : (
                          <input
                            value={quickQuery}
                            autoFocus
                            onChange={(e) => {
                              setQuickQuery(e.target.value);
                              setQuickIndex(0);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "ArrowDown") {
                                e.preventDefault();
                                setQuickIndex((i) => Math.min(i + 1, Math.max(quickList.length - 1, 0)));
                              } else if (e.key === "ArrowUp") {
                                e.preventDefault();
                                setQuickIndex((i) => Math.max(i - 1, 0));
                              } else if (e.key === "Enter") {
                                e.preventDefault();
                                const r = quickList[quickIndex];
                                if (r) pickQuickReply(r);
                              } else if (e.key === "Escape") {
                                setQuickOpen(false);
                                composerRef.current?.focus();
                              }
                            }}
                            placeholder={t("دوّر في الردود الجاهزة...", "Search the quick replies...")}
                            className="flex-1 bg-transparent text-sm font-semibold text-slate-800 outline-none placeholder:text-slate-400"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setQuickOpen(false);
                            if (slashMode) setSlashDismissed(composer);
                          }}
                          aria-label={t("قفل", "Close")}
                          className="shrink-0 rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="max-h-72 overflow-y-auto">
                        {quickList.length === 0 ? (
                          <p className="p-4 text-center text-xs font-semibold text-slate-400">
                            {t("مفيش رد جاهز بالكلمة دي", "No quick reply matches")}
                          </p>
                        ) : (
                          quickList.map((r, i) => (
                            <button
                              key={r.key}
                              type="button"
                              role="option"
                              aria-selected={i === quickIndex}
                              onMouseEnter={() => setQuickIndex(i)}
                              onClick={() => pickQuickReply(r)}
                              className={`block w-full border-b border-slate-50 px-3 py-2 text-start transition ${i === quickIndex ? "bg-emerald-50" : "hover:bg-slate-50"}`}
                            >
                              <span className="block text-[12.5px] font-black text-slate-900" dir="auto">{r.title}</span>
                              <span
                                className="mt-0.5 block whitespace-pre-line text-[11.5px] font-medium leading-5 text-slate-500"
                                dir="auto"
                                style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}
                              >
                                {r.text}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/mp4,video/3gpp,video/quicktime,video/webm,audio/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.rar,.csv,text/plain"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void attachFile(file);
                    }}
                  />
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={
                      mode === "note" ||
                      Boolean(editing) ||
                      (lockedByOther && mode === "reply") ||
                      !(replyLineFree || serviceWindow(messages).open)
                    }
                    title={t("إرفاق ملف / صورة / فيديو — أو الصقه هنا (Ctrl+V) أو اسحبه على الشات", "Attach a file / photo / video — or paste it (Ctrl+V), or drag it onto the chat")}
                    className="rounded-lg p-2 text-slate-400 transition hover:bg-white hover:text-violet-600 disabled:opacity-30"
                  >
                    <Paperclip className="h-4.5 w-4.5" />
                  </button>
                  {mode === "reply" && !editing && !lockedByOther && (replyLineFree || serviceWindow(messages).open) && (
                    <VoiceRecorderButton onRecorded={sendVoiceNote} isAr={isAr} />
                  )}
                  <textarea
                    ref={composerRef}
                    value={composer}
                    onChange={(e) => {
                      setComposer(e.target.value);
                      if (e.target.value.startsWith("/")) setQuickIndex(0);
                    }}
                    onPaste={mode === "reply" ? onComposerPaste : undefined}
                    onKeyDown={(e) => {
                      if (slashMode) {
                        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                          e.preventDefault();
                          setQuickIndex((i) =>
                            e.key === "ArrowDown" ? Math.min(i + 1, Math.max(quickList.length - 1, 0)) : Math.max(i - 1, 0),
                          );
                          return;
                        }
                        if (e.key === "Enter" && !e.shiftKey && quickList.length > 0) {
                          e.preventDefault();
                          pickQuickReply(quickList[Math.min(quickIndex, quickList.length - 1)]);
                          return;
                        }
                        if (e.key === "Escape") {
                          e.preventDefault();
                          setSlashDismissed(composer);
                          return;
                        }
                      }
                      if (e.key === "Escape" && editing) {
                        e.preventDefault();
                        cancelEdit();
                        return;
                      }
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    rows={1}
                    disabled={lockedByOther && mode === "reply"}
                    placeholder={
                      lockedByOther && mode === "reply"
                        ? t("المحادثة مقفولة — موظف آخر بيرد", "Locked — another agent is replying")
                        : mode === "note"
                          ? t("ملاحظة داخلية للفريق...", "Internal note...")
                          : editing
                            ? t("اكتب النص الجديد...", "Type the new text...")
                            : !(replyLineFree || serviceWindow(messages).open)
                              ? t("برّا الـ24 ساعة — لازم قالب معتمد", "Outside the 24-hour window — template required")
                              : t("اكتب رسالتك أو الصق صورة / فيديو...", "Type a message, or paste a photo / video...")
                    }
                    className="max-h-28 flex-1 resize-none bg-transparent py-2 text-sm font-medium text-slate-800 outline-none disabled:cursor-not-allowed"
                  />
                  <button
                    onClick={handleSend}
                    disabled={
                      editing
                        ? sending || !composer.trim()
                        : sending ||
                          (lockedByOther && mode === "reply") ||
                          // Closed window: the send would come back 131047. An internal
                          // note never leaves the system, so it stays available.
                          (mode === "reply" && !(replyLineFree || serviceWindow(messages).open)) ||
                          (mode === "note" ? !composer.trim() : !composer.trim() && !attachment)
                    }
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold text-white transition disabled:opacity-40 ${editing ? "bg-emerald-600 hover:bg-emerald-700" : mode === "note" ? "bg-amber-500 hover:bg-amber-600" : "bg-violet-600 hover:bg-violet-700"}`}
                  >
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : editing ? <Check className="h-4 w-4" /> : <Send className="h-4 w-4" />}
                    {editing ? t("حفظ التعديل", "Save edit") : t("إرسال", "Send")}
                  </button>
                </div>
              </div>
              )}
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <span
                className="flex h-16 w-16 items-center justify-center rounded-2xl"
                style={{ background: "var(--mc-amber-soft, transparent)" }}
              >
                <MessagesSquare className="h-8 w-8" style={{ color: "var(--mc-amber, #94a3b8)" }} />
              </span>
              <div>
                <p className="text-sm font-black text-slate-700">{t("اختر محادثة", "Select a conversation")}</p>
                <p className="mt-1 text-xs font-semibold text-slate-400">
                  {t("افتح أي محادثة من القائمة عشان تقدر ترد", "Open a chat on the list to start replying")}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* -------- RIGHT: contact panel -------- */}
        <div
          className={`flex flex-col overflow-y-auto border border-slate-200 bg-white p-4 ${
            useNewTheme ? (shownExtra ? "hidden" : "h-[calc(100vh-130px)]") : "h-[72vh] rounded-2xl shadow-[0_18px_42px_rgba(15,23,42,0.07)]"
          }`}
        >
          {active ? (
            <>
              <div className="flex flex-col items-center border-b border-slate-100 pb-4 text-center">
                <div className={`flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br ${avatarTone(active.phone)} text-xl font-black text-white`}>
                  {(active.customer_name || active.phone).slice(0, 1).toUpperCase()}
                </div>
                <p className="mt-2 text-base font-black text-slate-900" dir="ltr">{active.customer_name || active.phone}</p>
                <span className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">
                  <MessageCircle className="h-3 w-3" />WhatsApp
                </span>
              </div>

              <div className="space-y-3 border-b border-slate-100 py-4">
                <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">{t("بيانات الاتصال", "Contact info")}</p>
                <div className="flex items-center gap-2 text-sm" dir="ltr">
                  <Phone className="h-4 w-4 text-slate-400" />
                  <span className="font-semibold text-slate-700">{active.phone}</span>
                </div>
                {(() => {
                  // The conversation's OWN current instance says which brand's
                  // number the customer is actually on right now; the owner's
                  // line_brand only says which brand's agent was first assigned
                  // the lead, which can read stale once a shared-inbox customer
                  // writes to a different brand's number (e.g. Melsya's own
                  // number, answered by Birdie-brand agents too).
                  const currentBrand = realBrandForInstance(active.instance) || active.line_brand;
                  if (!currentBrand) return null;
                  return (
                    <div className="flex items-center gap-2 text-sm">
                      <Filter className="h-4 w-4 text-slate-400" />
                      <span className="font-semibold text-slate-700">{t("الخط", "Line")}: {currentBrand}</span>
                    </div>
                  );
                })()}
                {active.source_platform && sourcePlatformMeta[active.source_platform] && (() => {
                  const pm = sourcePlatformMeta[active.source_platform!];
                  const PIcon = pm.icon;
                  const ref = (active.source_referral || {}) as {
                    headline?: string; body?: string; source_url?: string; source_type?: string;
                    form_name?: string; campaign_name?: string; answers?: Record<string, string>;
                  };
                  return (
                    <div className={`space-y-1.5 rounded-lg border p-2.5 ${pm.badge}`}>
                      <div className="flex items-center gap-2 text-sm">
                        <PIcon className="h-4 w-4" />
                        <span className="font-black">{t(`جاء من إعلان ${pm.label}`, `From a ${pm.label} ad`)}</span>
                      </div>
                      {ref.form_name && (
                        <p className="text-xs font-bold">{t("الفورم", "Form")}: {ref.form_name}</p>
                      )}
                      {ref.campaign_name && (
                        <p className="text-[11px] opacity-80">{t("الحملة", "Campaign")}: {ref.campaign_name}</p>
                      )}
                      {ref.answers && Object.entries(ref.answers).map(([k, v]) => (
                        <p key={k} className="text-[11px]"><span className="opacity-70">{k}:</span> <b>{v}</b></p>
                      ))}
                      {ref.headline && <p className="text-xs font-bold">{ref.headline}</p>}
                      {ref.body && <p className="text-[11px] opacity-80">{ref.body}</p>}
                      {ref.source_url && (
                        <a href={ref.source_url} target="_blank" rel="noreferrer" className="block truncate text-[11px] font-black underline">
                          {t("فتح الإعلان ↗", "Open the ad ↗")}
                        </a>
                      )}
                    </div>
                  );
                })()}
              </div>

              {readOnly && (
                <div className="space-y-2 border-b border-slate-100 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">{t("تحليل الأداء بالـAI", "AI analysis")}</p>
                    <button
                      onClick={runAiAnalysis}
                      disabled={aiLoading}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-violet-700 disabled:opacity-50"
                    >
                      {aiLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                      {aiAnalysis ? t("إعادة تحليل", "Re-analyze") : t("حلّل المحادثة", "Analyze")}
                    </button>
                  </div>
                  {aiAnalysis ? (
                    <div className="space-y-2 rounded-xl bg-slate-50 p-2.5">
                      <div className="grid grid-cols-3 gap-1 text-center">
                        {[
                          { l: t("جودة", "Quality"), v: aiAnalysis.response_quality },
                          { l: t("رضا", "Satisf."), v: aiAnalysis.customer_satisfaction },
                          { l: t("بيع", "Sales"), v: aiAnalysis.sales_likelihood },
                        ].map((s) => (
                          <div key={s.l}>
                            <p className="text-[9px] font-bold text-slate-400">{s.l}</p>
                            <p className={`text-base font-black ${s.v >= 75 ? "text-emerald-600" : s.v >= 55 ? "text-amber-600" : "text-rose-600"}`}>{s.v}%</p>
                          </div>
                        ))}
                      </div>
                      {aiAnalysis.needs_training && (
                        <p className="rounded-lg bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-800">🎓 {t("محتاج تدريب", "Needs training")}: {aiAnalysis.training_areas}</p>
                      )}
                      {aiAnalysis.summary && <p className="text-[11px] font-medium leading-5 text-slate-600">{aiAnalysis.summary}</p>}
                      {aiAnalysis.tips?.length > 0 && (
                        <ul className="list-disc space-y-0.5 ps-4 text-[11px] font-medium text-slate-500">
                          {aiAnalysis.tips.map((tip, i) => (
                            <li key={i}>{tip}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] font-medium text-slate-400">{t('اضغط "حلّل المحادثة" لتقييم أداء الموظف بالذكاء الاصطناعي', "Click Analyze for an AI review of the agent")}</p>
                  )}
                </div>
              )}

              <div className="space-y-2 py-4">
                <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">{t("الموظف المسؤول", "Assignee")}</p>

                {active.owner_name ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2">
                    <span className="inline-flex items-center gap-2 text-sm font-bold text-emerald-800">
                      <User2 className="h-4 w-4" />{active.owner_name}
                    </span>
                    {/* In the support suite every move goes through the case bar (transfer
                        with a reason, logged) — no silent unassign/reassign here. */}
                    {(me?.seeAll || active.owner_username === me?.username) && !hideLegacyResolve && (
                      <button
                        onClick={() => assignTo(null)}
                        disabled={assigning}
                        className="text-xs font-bold text-slate-400 hover:text-rose-600 disabled:opacity-50"
                      >
                        {t("إلغاء", "Unassign")}
                      </button>
                    )}
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-2 rounded-lg border border-dashed border-amber-300 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-700">
                    <UserCheck className="h-4 w-4" />{t("غير مُعيّنة", "Unassigned")}
                  </span>
                )}

                {/* Admin / manager: assign to any registered agent */}
                {me?.seeAll && !hideLegacyResolve ? (
                  <div className="pt-1">
                    <label className="mb-1 block text-[11px] font-bold text-slate-400">
                      {active.owner_name ? t("إعادة التعيين إلى", "Reassign to") : t("تعيين إلى", "Assign to")}
                    </label>
                    <select
                      value={active.owner_username || ""}
                      onChange={(e) => assignTo(e.target.value || null)}
                      disabled={assigning}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white disabled:opacity-50"
                    >
                      <option value="">{t("— اختر موظف —", "— select agent —")}</option>
                      {agents.map((a) => (
                        <option key={a.username} value={a.username}>
                          {a.display_name}
                          {a.brand ? ` (${a.brand})` : ""}
                        </option>
                      ))}
                    </select>
                    {assigning && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-slate-400">
                        <Loader2 className="h-3 w-3 animate-spin" />{t("جاري الحفظ...", "Saving...")}
                      </p>
                    )}
                  </div>
                ) : (
                  !readOnly && active.owner_username !== me?.username && (
                    <button
                      onClick={() => assignTo(me?.username || null)}
                      disabled={assigning}
                      className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 py-2 text-sm font-bold text-white hover:bg-violet-700 disabled:opacity-50"
                    >
                      {assigning ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserCheck className="h-4 w-4" />}
                      {t("استلام العميل (كاتش)", "Catch this customer")}
                    </button>
                  )
                )}
              </div>
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <span
                className="flex h-14 w-14 items-center justify-center rounded-2xl"
                style={{ background: "var(--mc-amber-soft, transparent)" }}
              >
                <Users2 className="h-7 w-7" style={{ color: "var(--mc-amber, #94a3b8)" }} />
              </span>
              <p className="text-sm font-semibold text-slate-400">{t("لا يوجد عميل محدد", "No contact selected")}</p>
            </div>
          )}
        </div>
      </section>

      {/* Admin: delete-from-view confirmation (requires the admin delete password). */}
      {deleteOpen && active && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setDeleteOpen(false)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()} dir={isAr ? "rtl" : "ltr"}>
            <div className="mb-3 flex items-center gap-2 text-rose-700">
              <Trash2 className="h-5 w-5" />
              <h3 className="text-base font-black">{t("حذف المحادثة", "Delete conversation")}</h3>
            </div>
            <p className="mb-3 text-xs font-semibold leading-6 text-slate-600">
              {t(
                "هتختفي المحادثة من العرض فقط — البيانات تفضل محفوظة في قاعدة البيانات ولا تُحذف. اكتب باسورد الأدمن للتأكيد.",
                "The conversation is removed from the view only — the data stays in the database and is NOT deleted. Enter the admin password to confirm.",
              )}
            </p>
            <input
              type="password"
              value={deletePw}
              onChange={(e) => {
                setDeletePw(e.target.value);
                if (deleteError) setDeleteError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && deletePw && !deleting) void confirmDeleteConversation();
              }}
              placeholder={t("باسورد الأدمن", "Admin password")}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold outline-none focus:border-rose-300 focus:bg-white"
              autoFocus
            />
            {deleteError && <p className="mt-2 text-xs font-bold text-rose-600">{deleteError}</p>}
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => setDeleteOpen(false)}
                className="flex-1 rounded-xl border border-slate-200 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50"
              >
                {t("إلغاء", "Cancel")}
              </button>
              <button
                onClick={() => void confirmDeleteConversation()}
                disabled={!deletePw || deleting}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 py-2 text-sm font-black text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                {t("حذف من العرض", "Delete from view")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New-number template chat (any agent) */}
      {newChatPhone !== null && (
        <NewChatDialog
          initialPhone={newChatPhone}
          isAr={isAr}
          onClose={() => setNewChatPhone(null)}
          onStarted={(c) => {
            setNewChatPhone(null);
            setSearch("");
            void loadConversations().then(() => openConversation(c.phone));
          }}
        />
      )}

      {tplOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setTplOpen(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl" dir={isAr ? "rtl" : "ltr"} onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-1 text-lg font-black text-slate-800">{t("رسالة جديدة برقم جديد", "New message to a new number")}</h3>
            <p className="mb-3 text-xs text-slate-500">
              {t("الرقم الجديد لازم يبدأ بقالب معتمد (ضمن حد 250/يوم).", "A new number must be opened with an approved template (within the 250/day tier).")}
            </p>
            <input
              value={tplPhone}
              onChange={(e) => setTplPhone(e.target.value)}
              inputMode="tel"
              dir="ltr"
              placeholder={t("رقم العميل — 9665...", "Customer number — 9665...")}
              className="mb-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-emerald-300 focus:bg-white"
            />
            <input
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
              placeholder={t("اسم العميل (اختياري)", "Customer name (optional)")}
              className="mb-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-emerald-300 focus:bg-white"
            />
            <div className="mb-2 grid grid-cols-2 gap-2">
              <select value={tplBrand} onChange={(e) => setTplBrand(e.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800">
                <option value="">{t("الخط (تلقائي)", "Line (auto)")}</option>
                <option value="birdie">Birdie</option>
                <option value="melsya">Melsya</option>
              </select>
              <select value={tplSel} onChange={(e) => setTplSel(e.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800">
                <option value="">{t("اختر القالب", "Choose template")}</option>
                {tplList.map((x) => (
                  <option key={x.name} value={x.name}>{x.name}</option>
                ))}
              </select>
            </div>
            {tplList.length === 0 && (
              <p className="mb-2 text-xs font-semibold text-amber-600">
                {t("لا توجد قوالب معتمدة بعد (قيد المراجعة من ميتا).", "No approved templates yet (pending Meta review).")}
              </p>
            )}
            {tplErr && <p className="mb-2 text-xs font-bold text-rose-600">{tplErr}</p>}
            <div className="flex gap-2">
              <button
                onClick={() => void sendNewTemplateChat()}
                disabled={tplBusy}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2 text-sm font-black text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {tplBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
                {t("إرسال", "Send")}
              </button>
              <button onClick={() => setTplOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50">
                {t("إلغاء", "Cancel")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
