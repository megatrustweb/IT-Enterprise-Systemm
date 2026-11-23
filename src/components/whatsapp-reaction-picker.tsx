"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus } from "lucide-react";

/** WhatsApp's own quick row, in its order. */
const QUICK = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

/** The full library behind "+", grouped the way WhatsApp's picker groups them. */
const LIBRARY: { key: string; ar: string; en: string; icon: string; emojis: string[] }[] = [
  {
    key: "faces",
    ar: "وجوه",
    en: "Smileys",
    icon: "😀",
    emojis: [
      "😀", "😃", "😄", "😁", "😆", "😅", "🤣", "😂", "🙂", "😉", "😊", "😇", "🥰", "😍", "🤩", "😘",
      "😗", "😚", "😋", "😛", "😜", "🤪", "😝", "🤗", "🤭", "🤫", "🤔", "🤐", "🤨", "😐", "😑", "😶",
      "😏", "😒", "🙄", "😬", "😌", "😔", "😪", "😴", "😷", "🤒", "🤕", "🤢", "🥵", "🥶", "😵", "🤯",
      "🥳", "😎", "🤓", "🧐", "😕", "😟", "🙁", "😮", "😯", "😲", "😳", "🥺", "😦", "😧", "😨", "😰",
      "😥", "😢", "😭", "😱", "😖", "😣", "😞", "😓", "😩", "😫", "🥱", "😤", "😡", "😠", "🤬",
    ],
  },
  {
    key: "hands",
    ar: "إيدين",
    en: "Gestures",
    icon: "👍",
    emojis: [
      "👍", "👎", "👌", "🤌", "✌️", "🤞", "🤟", "🤘", "🤙", "👈", "👉", "👆", "👇", "☝️", "✋", "🤚",
      "🖐️", "🖖", "👋", "👏", "🙌", "👐", "🤲", "🤝", "🙏", "✍️", "💪",
    ],
  },
  {
    key: "hearts",
    ar: "قلوب",
    en: "Hearts",
    icon: "❤️",
    emojis: [
      "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "💔", "❣️", "💕", "💞", "💓", "💗", "💖",
      "💘", "💝", "💯", "✨", "🔥", "⭐", "🌟",
    ],
  },
  {
    key: "things",
    ar: "حاجات",
    en: "Objects",
    icon: "🎉",
    emojis: [
      "🎉", "🎊", "🎁", "🎈", "🏆", "🥇", "✅", "✔️", "❌", "❗", "❓", "⚠️", "💡", "📌", "📎", "📞",
      "📦", "🚚", "💰", "💵", "🛒", "⏰", "📅", "🌹", "🌸", "🌷", "💐", "☀️", "🌙", "☕", "🍰", "🍫",
    ],
  },
];

const RECENT_KEY = "wa_recent_reactions";

function readRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((e) => typeof e === "string").slice(0, 16) : [];
  } catch {
    return [];
  }
}

function rememberRecent(emoji: string) {
  try {
    const next = [emoji, ...readRecent().filter((e) => e !== emoji)].slice(0, 16);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* private window: no memory, nothing else changes */
  }
}

type Anchor = { top: number; bottom: number; left: number; right: number };

/**
 * WhatsApp's reaction picker: the six quick reactions, and "+" for the whole
 * library. Fixed to the screen next to the button that opened it, above it when
 * there is room. The reaction already ours is ringed; picking it again takes it
 * back (the caller does that). Closes on a click elsewhere or Esc.
 */
export function ReactionPicker({
  anchor,
  current,
  isAr,
  onPick,
  onClose,
}: {
  anchor: Anchor;
  current: string;
  isAr: boolean;
  onPick: (emoji: string) => void;
  onClose: () => void;
}) {
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const boxRef = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [tab, setTab] = useState<string>("recent");
  const [recent, setRecent] = useState<string[]>([]);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    const r = readRecent();
    setRecent(r);
    setTab(r.length ? "recent" : "faces");
  }, []);

  // Place it: above the button when it fits, else below; never off the screen.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const center = (anchor.left + anchor.right) / 2;
    const left = Math.min(Math.max(8, center - w / 2), vw - w - 8);
    const above = anchor.top - h - 8;
    const top = above >= 8 ? above : Math.min(anchor.bottom + 8, vh - h - 8);
    setPos({ top, left });
  }, [anchor, full]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  const pick = (emoji: string) => {
    if (emoji !== current) rememberRecent(emoji);
    onPick(emoji);
  };

  const emojiButton = (emoji: string, size: "lg" | "md") => (
    <button
      key={emoji}
      type="button"
      onClick={() => pick(emoji)}
      title={emoji === current ? t("شيل الريأكشن", "Remove reaction") : undefined}
      className={`flex items-center justify-center rounded-full leading-none transition hover:scale-125 hover:bg-slate-100 ${
        size === "lg" ? "h-9 w-9 text-[22px]" : "h-8 w-8 text-[20px]"
      } ${emoji === current ? "bg-violet-100 ring-2 ring-violet-400" : ""}`}
    >
      {emoji}
    </button>
  );

  const tabs = [
    ...(recent.length ? [{ key: "recent", label: t("الأخيرة", "Recent"), icon: "🕘", emojis: recent }] : []),
    ...LIBRARY.map((g) => ({ key: g.key, label: isAr ? g.ar : g.en, icon: g.icon, emojis: g.emojis })),
  ];
  const shown = tabs.find((x) => x.key === tab) || tabs[0];

  // On <body>, above the page's own header and any clipping column.
  return createPortal(
    <div
      ref={boxRef}
      role="dialog"
      aria-label={t("اختار ريأكشن", "Pick a reaction")}
      style={{ position: "fixed", top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
      className="z-[1000] rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl"
    >
      <div className="flex items-center gap-0.5" dir="ltr">
        {QUICK.map((e) => emojiButton(e, "lg"))}
        <button
          type="button"
          onClick={() => setFull((v) => !v)}
          title={t("كل الإيموجي", "All emoji")}
          aria-label={t("كل الإيموجي", "All emoji")}
          className={`ms-0.5 flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 ${full ? "bg-slate-100" : ""}`}
        >
          <Plus className="h-4.5 w-4.5" />
        </button>
      </div>

      {full && (
        <div className="mt-1.5 w-[300px] border-t border-slate-100 pt-1.5">
          <div className="mb-1 flex items-center gap-0.5" dir="ltr">
            {tabs.map((x) => (
              <button
                key={x.key}
                type="button"
                onClick={() => setTab(x.key)}
                title={x.label}
                aria-label={x.label}
                className={`flex h-8 flex-1 items-center justify-center rounded-lg text-base transition ${shown.key === x.key ? "bg-violet-100" : "hover:bg-slate-100"}`}
              >
                {x.icon}
              </button>
            ))}
          </div>
          <p className="px-1 pb-1 text-[10px] font-black text-slate-400">{shown.label}</p>
          <div className="grid max-h-[200px] grid-cols-8 gap-0.5 overflow-y-auto" dir="ltr">
            {shown.emojis.map((e) => emojiButton(e, "md"))}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

/** The same quick row and library, for the phone app's message sheet. */
export { QUICK as QUICK_REACTIONS, LIBRARY as REACTION_LIBRARY };
