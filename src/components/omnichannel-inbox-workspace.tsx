"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AtSign,
  BadgeDollarSign,
  BarChart3,
  Check,
  Clock,
  CheckCheck,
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
  Search,
  Send,
  Send as TelegramIcon,
  Sparkles,
  StickyNote,
  Trash2,
  User2,
  UserCheck,
  Users2,
  X,
  Ghost,
  Reply,
  Copy,
  Tag,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { TransferRequestsPanel } from "@/components/transfer-requests-panel";
import { CampaignDashboard } from "@/components/campaign-dashboard";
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
import { numberTag } from "@/lib/whatsapp-number-tags";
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
  return (
    <span
      title={tag.title}
      dir="auto"
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border font-bold ${
        onDark
          ? "border-white/40 bg-white/20 text-white"
          : "border-violet-200 bg-violet-100 text-violet-700"
      } ${compact ? "px-1.5 py-0 text-[9px]" : "px-1.5 py-0.5 text-[10px]"}`}
    >
      <Sparkles className={compact ? "h-2 w-2" : "h-2.5 w-2.5"} />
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
};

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
    /** A WhatsApp location pin the customer shared. */
    location?: { latitude: number; longitude: number; name?: string; address?: string };
    /** Set when this message is a reply: the id of the message it quotes. */
    context?: { id?: string } | null;
    /** Why WhatsApp refused to deliver this message, straight from Meta. */
    failure?: { code?: number | null; title?: string | null; detail?: string | null } | null;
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
  const date = started.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
  return isAr ? `من ${date}` : `Since ${date}`;
}

function leadStatusOf(value: string | null | undefined) {
  const key = String(value || "") as LeadStatusKey;
  return LEAD_STATUS[key] ? { key, ...LEAD_STATUS[key] } : null;
}

type LocalNote = { id: string; body: string; at: string; author: string };

type SessionUser = { username: string; displayName: string; seeAll: boolean; extension: string };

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
  if (sameDay) return d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString(locale, { day: "2-digit", month: "short" });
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
}: OmnichannelInboxWorkspaceProps) {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const locale = isAr ? "ar-EG" : "en-US";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [me, setMe] = useState<SessionUser | null>(null);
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
  const [search, setSearch] = useState("");
  // Admin/manager only: filter the whole inbox by brand (line) and/or a specific agent.
  const [brandFilter, setBrandFilter] = useState<string>("all");
  const [agentFilter, setAgentFilter] = useState<string>("all");
  // Admin/manager only: which of OUR WhatsApp numbers to send from ("" = auto).
  const [sendFromBrand, setSendFromBrand] = useState<string>("");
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
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [assigning, setAssigning] = useState(false);

  const threadRef = useRef<HTMLDivElement>(null);
  const activePhoneRef = useRef<string | null>(null);
  activePhoneRef.current = activePhone;

  const [calling, setCalling] = useState(false);
  const [handingOff, setHandingOff] = useState(false);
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
    const title = (localStorage.getItem("ops_matrix_display_title") || "").toLowerCase();
    const extension =
      localStorage.getItem("ops_matrix_sip_extension") ||
      localStorage.getItem("ops_matrix_cloud_extension") ||
      "";
    // Full-inbox oversight: the system admin, the CRM manager (m_518), and any
    // call-center MANAGER (by role or job title) see every conversation and get the
    // brand/agent filters + start-any-number chat.
    const isManager = role === "admin" || role === "manager" || username === "m_518" || title.includes("manager") || title.includes("مدير");
    const seeAll = !scopedAgentUsername && isManager;
    setMe({
      username: scopedAgentUsername || username,
      displayName,
      seeAll,
      extension,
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

  // Resolve a conversation's brand via its owning agent (fallback to stored line).
  function conversationBrand(c: InboxConversation): string {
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

  const loadConversations = useCallback(async () => {
    if (!me) return;
    const params = new URLSearchParams();
    if (me.seeAll) params.set("all", "1");
    else params.set("agent", me.username);
    if (teamScope) params.set("team", teamScope);
    if (search.trim()) params.set("search", search.trim());
    try {
      const res = await fetch(`/api/whatsapp/inbox?${params.toString()}`);
      const json = await res.json();
      if (json.ok) setConversations(json.conversations || []);
    } catch {
      /* ignore */
    } finally {
      setLoadingList(false);
    }
  }, [me, search, teamScope]);

  const loadThread = useCallback(async (phone: string, background = false) => {
    if (!background) {
      setLoadingThread(true);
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
      const json = await res.json();
      if (json.ok && activePhoneRef.current === phone) {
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
        setMessages(json.messages || []);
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

  useEffect(() => {
    if (me) loadConversations();
  }, [me, loadConversations]);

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
    if (me) void loadSnapLeads();
  }, [me, loadSnapLeads]);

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
  }, [teamScope]);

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
  useEffect(() => {
    if (!me) return;
    const timer = window.setInterval(() => {
      loadConversations();
      if (activePhoneRef.current) loadThread(activePhoneRef.current, true);
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [me, loadConversations, loadThread]);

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
          brand: sendFromBrand || active.line_brand || defaultBrand || undefined,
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
          brand: sendFromBrand || active.line_brand || defaultBrand || undefined,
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
    if (tab === "unassigned" && c.owner_username) return false;
    if (tab === "mine" && (c.owner_username || "").toLowerCase() !== me?.username) return false;
    if (tab === "unread" && !(Number(c.unread_count) > 0)) return false;
    if (tab === "hot" && !c.hot_lead) return false;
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
    .sort((a, b) => {
      if (readOnly) return 0;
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
  };

  // The monitor (Toqa) has no groups, so her middle tab is "Hot" — one click filters
  // the list down to the hot-flagged chats. Agents keep the usual "Groups" tab.
  const kindTabs: { key: "customers" | "groups" | "all" | "hot"; label: string; count: number | null }[] =
    readOnly
      ? [
          { key: "customers", label: t("العملاء", "Customers"), count: kindCounts.customers },
          { key: "hot", label: t("الهوت", "Hot"), count: kindCounts.hot },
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

  /* -------------------------------- render ------------------------------ */

  return (
    <div className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
      <TransferRequestsPanel />
      {!embedded && (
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

      {/* Monitor-only tabs: the live inbox vs the campaign analytics dashboard. */}
      {readOnly && (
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

          {/* WhatsApp-style search across the CONTENT of every message. */}
          <div className="relative w-full sm:ms-auto sm:w-[420px]">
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
        </div>
      )}

      {readOnly && view === "dashboard" && (
        <div className="h-[78vh] overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <CampaignDashboard />
        </div>
      )}

      {view === "snapchat" && canSeeSnapLeads && (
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
      )}

      {/* The Snapchat pane only renders when the caller may see it, so the inbox is
          hidden on the same condition — otherwise losing access blanks the page. */}
      <section className={`grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)_290px] ${(readOnly && view === "dashboard") || (view === "snapchat" && canSeeSnapLeads) ? "hidden" : ""}`}>
        {/* -------- LEFT: conversation list -------- */}
        <div className="flex h-[72vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_18px_42px_rgba(15,23,42,0.07)]">
          <div className="border-b border-slate-100 p-3">
            <div className="relative">
              <Search className={`pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 ${isAr ? "right-3" : "left-3"}`} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("بحث برقم أو اسم...", "Search by number or name...")}
                className={`w-full rounded-xl border border-slate-200 bg-slate-50 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white ${isAr ? "pr-9 pl-3" : "pl-9 pr-3"}`}
              />
            </div>

            {/* Any agent may open a chat with a brand-new number via an approved
                template (business-initiated, within the 250/day free tier). */}
            {!readOnly && (
              <button
                onClick={openNewTemplateChat}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-600 px-3 py-2 text-xs font-black text-white transition hover:bg-emerald-700"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {t("رسالة جديدة (قالب)", "New message (template)")}
              </button>
            )}

            {/* Start a brand-new chat with any number that isn't in the list.
                Admins always; Sanad agents when allowColdStart is on (cold outreach). */}
            {(me?.seeAll || allowColdStart) && search.replace(/\D/g, "").length >= 8 && filtered.length === 0 && (
              <button
                onClick={startNewChatFromSearch}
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
                    // "all" and quietly widen the list back to the whole team.
                    if (agentFilter !== "all") {
                      const stillValid = agents.some(
                        (a) =>
                          a.username.toLowerCase() === agentFilter &&
                          (nextBrand === "all" || String(a.brand || "").toLowerCase() === nextBrand),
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
                    // Keep the two filters coherent: picking an agent snaps the brand to
                    // that agent's brand, so the selected option always stays visible and
                    // the list can never show another agent's chats.
                    if (nextAgent !== "all") {
                      const ag = agents.find((a) => a.username.toLowerCase() === nextAgent);
                      const b = String(ag?.brand || "").toLowerCase();
                      if (b) setBrandFilter(b);
                    }
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-violet-300"
                >
                  <option value="all">{t("كل الأجنتس", "All agents")}</option>
                  {agents
                    .filter((a) => brandFilter === "all" || String(a.brand || "").toLowerCase() === brandFilter)
                    .map((a) => (
                      <option key={a.username} value={a.username.toLowerCase()}>
                        {a.display_name}
                      </option>
                    ))}
                </select>
              </div>
            )}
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
                return (
                  <button
                    key={f.key}
                    onClick={() => setTab(f.key)}
                    className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-bold transition ${activeTab ? "bg-violet-600 text-white shadow-sm" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                  >
                    {f.label}
                    <span className={`rounded-full px-1.5 text-[10px] ${activeTab ? "bg-white/25" : "bg-white text-slate-500"}`}>{f.count}</span>
                  </button>
                );
              })}
              <button onClick={() => loadConversations()} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600" title={t("تحديث", "Refresh")}>
                <RefreshCw className={`h-4 w-4 ${loadingList ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {loadingList && conversations.length === 0 ? (
              <div className="flex h-full items-center justify-center text-slate-400"><Loader2 className="h-6 w-6 animate-spin" /></div>
            ) : filtered.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-slate-400">
                <Inbox className="h-8 w-8" />
                <p className="text-sm font-semibold">{t("لا توجد محادثات", "No conversations")}</p>
              </div>
            ) : (
              filtered.map((c) => {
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
                    className={`relative flex w-full items-start gap-3 border-b border-slate-50 p-3 text-start transition ${activeRow ? "bg-violet-50" : c.hot_lead ? "bg-amber-50/70 hover:bg-amber-50" : "hover:bg-slate-50"} ${c.hot_lead ? "border-s-2 border-s-amber-400" : ""}`}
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
                          <p className="truncate text-sm font-black text-slate-900" dir="ltr">{title}</p>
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
                          <span className="text-[11px] font-semibold text-slate-400">{timeLabel(c.last_message_at, locale)}</span>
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
              })
            )}
          </div>
        </div>

        {/* -------- MIDDLE: thread -------- */}
        <div className="flex h-[72vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-[0_18px_42px_rgba(15,23,42,0.07)]">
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
                  </div>
                </div>
                <div className="flex items-center gap-2">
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
                  {!readOnly && enableCalling && !active.is_group && (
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

              <div ref={threadRef} className="flex-1 space-y-3 overflow-y-auto p-4">
                {loadingThread && messages.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-slate-400"><Loader2 className="h-6 w-6 animate-spin" /></div>
                ) : messages.length === 0 && activeNotes.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-400">
                    <MessageCircle className="h-8 w-8" />
                    <p className="text-sm font-semibold">{t("لا توجد رسائل بعد", "No messages yet")}</p>
                  </div>
                ) : (
                  messages.map((m) => {
                    const out = String(m.direction || "").toLowerCase() !== "inbound";
                    return (
                      <div key={m.id} id={`msg-${m.id}`} className={`group flex items-center gap-1.5 ${out ? "justify-end" : "justify-start"}`}>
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
                        </div>
                        <div className={`max-w-[75%] rounded-2xl px-3.5 py-2 shadow-sm ${out ? "rounded-br-md bg-violet-600 text-white" : "rounded-bl-md border border-slate-200 bg-white text-slate-800"}`}>
                          {/* The quoted message, when this one is a reply. Clicking it
                              scrolls to the original, the way WhatsApp does. */}
                          {m.raw_payload?.context?.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                const q = quotedOf(m);
                                if (q) document.getElementById(`msg-${q.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
                              }}
                              className={`mb-1.5 block w-full rounded-lg border-r-[3px] px-2 py-1 text-right text-[11px] leading-snug ${out ? "border-violet-300 bg-violet-500/40 text-violet-50" : "border-violet-400 bg-slate-50 text-slate-500"}`}
                            >
                              {(() => {
                                const q = quotedOf(m);
                                return q ? previewOf(q) : t("رسالة مقتبسة", "Quoted message");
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
                              className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-bold underline ${out ? "text-white" : "text-violet-700"}`}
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
                          {m.raw_payload?.reaction ? (
                            <div className={`mt-1 flex ${out ? "justify-end" : "justify-start"}`}>
                              <span className="inline-block rounded-full border border-slate-200 bg-white px-2 py-0.5 text-sm leading-none shadow-sm">
                                {m.raw_payload.reaction}
                              </span>
                            </div>
                          ) : null}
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
                          <p className={`mt-1 flex items-center gap-1 text-[10px] ${out ? "justify-end text-violet-200" : "text-slate-400"}`}>
                            <NumberTagChip instance={m.raw_payload?.instance} compact onDark={out} />
                            {timeLabel(m.created_at, locale)}
                            {out && m.status === "sending" && <Loader2 className="h-3 w-3 animate-spin" />}
                            {out && m.status === "failed" && <span className="text-rose-200">✕</span>}
                            {/* sent = single ✓ · delivered = ✓✓ · read = blue ✓✓ */}
                            {out && m.status === "sent" && <Check className="h-3 w-3 text-violet-200" />}
                            {out && m.status === "delivered" && <CheckCheck className="h-3 w-3 text-violet-200" />}
                            {out && m.status === "read" && <CheckCheck className="h-3 w-3 text-sky-300" />}
                          </p>
                        </div>
                      </div>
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
                {/* What we are replying to — mirrors WhatsApp's quoted strip, and is
                    the only way the agent can tell which message the reply attaches to. */}
                {replyTo && mode === "reply" ? (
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
                  if (win.open) return null;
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
                            setTplSel("");
                            setTplErr("");
                            setTplOpen(true);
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
                  <button onClick={() => setMode("note")} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${mode === "note" ? "bg-amber-100 text-amber-700" : "text-slate-500 hover:bg-slate-100"}`}>
                    <StickyNote className="h-3.5 w-3.5" />{t("ملاحظة", "Note")}
                  </button>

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
                <div className={`flex items-end gap-2 rounded-2xl border p-2 ${mode === "note" ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-slate-50"}`}>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/mp4,video/3gpp,video/quicktime,video/webm,audio/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.rar,.csv,text/plain"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      try {
                        // A phone photo is usually 8-12 MB and WhatsApp refuses
                        // anything over 5, so shrink it here rather than let the
                        // send fail after the agent thinks it went.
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
                      } catch {
                        setSendError(t("تعذّر تجهيز الملف", "Could not prepare the file"));
                      }
                    }}
                  />
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={
                      mode === "note" ||
                      (lockedByOther && mode === "reply") ||
                      !serviceWindow(messages).open
                    }
                    title={t("إرفاق ملف / صورة / فيديو", "Attach file / image / video")}
                    className="rounded-lg p-2 text-slate-400 transition hover:bg-white hover:text-violet-600 disabled:opacity-30"
                  >
                    <Paperclip className="h-4.5 w-4.5" />
                  </button>
                  {mode === "reply" && !lockedByOther && serviceWindow(messages).open && (
                    <VoiceRecorderButton onRecorded={sendVoiceNote} isAr={isAr} />
                  )}
                  <textarea
                    value={composer}
                    onChange={(e) => setComposer(e.target.value)}
                    onKeyDown={(e) => {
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
                          : !serviceWindow(messages).open
                            ? t("برّا الـ24 ساعة — لازم قالب معتمد", "Outside the 24-hour window — template required")
                            : t("اكتب رسالتك...", "Type your message...")
                    }
                    className="max-h-28 flex-1 resize-none bg-transparent py-2 text-sm font-medium text-slate-800 outline-none disabled:cursor-not-allowed"
                  />
                  <button
                    onClick={handleSend}
                    disabled={
                      sending ||
                      (lockedByOther && mode === "reply") ||
                      // Closed window: the send would come back 131047. An internal
                      // note never leaves the system, so it stays available.
                      (mode === "reply" && !serviceWindow(messages).open) ||
                      (mode === "note" ? !composer.trim() : !composer.trim() && !attachment)
                    }
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold text-white transition disabled:opacity-40 ${mode === "note" ? "bg-amber-500 hover:bg-amber-600" : "bg-violet-600 hover:bg-violet-700"}`}
                  >
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    {t("إرسال", "Send")}
                  </button>
                </div>
              </div>
              )}
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-slate-400">
              <MessagesSquare className="h-12 w-12" />
              <p className="text-sm font-semibold">{t("اختر محادثة", "Select a conversation")}</p>
            </div>
          )}
        </div>

        {/* -------- RIGHT: contact panel -------- */}
        <div className="flex h-[72vh] flex-col overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_18px_42px_rgba(15,23,42,0.07)]">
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
                {active.line_brand && (
                  <div className="flex items-center gap-2 text-sm">
                    <Filter className="h-4 w-4 text-slate-400" />
                    <span className="font-semibold text-slate-700">{t("الخط", "Line")}: {active.line_brand}</span>
                  </div>
                )}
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
                    {(me?.seeAll || active.owner_username === me?.username) && (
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
                {me?.seeAll ? (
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
            <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-400">
              <Users2 className="h-8 w-8" />
              <p className="text-sm font-semibold">{t("لا يوجد عميل محدد", "No contact selected")}</p>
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
