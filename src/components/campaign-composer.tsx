"use client";

/**
 * Campaigns page, "new campaign" view. The sending logic is the previous page's, unchanged:
 * the same endpoints (/api/whatsapp/campaign, /estimate, /preview, /audience, /upload-image)
 * with the same request bodies. Only the layout is new: four numbered steps, and a summary
 * beside them that shows the message as the customer will see it before anything is launched.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  BadgeCheck,
  Calculator,
  Check,
  Eye,
  FileCheck2,
  GalleryHorizontalEnd,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Send,
  Upload,
  Users2,
} from "lucide-react";
import { CarouselBubble, fillTemplate, spintaxCount, spintaxSample } from "@/components/campaign-monitor";
import { fmtNum, type T } from "@/components/campaign-ui";

export const COMPOSER_CSS = `
.cw .cw-compose{display:grid;grid-template-columns:minmax(0,1fr) minmax(300px,380px);gap:16px;align-items:start}
@media (max-width:1100px){.cw .cw-compose{grid-template-columns:minmax(0,1fr)}}
.cw .cw-steps{display:flex;flex-direction:column;gap:16px;min-width:0}
.cw .cw-stephead{display:flex;align-items:center;gap:10px;margin-bottom:14px}
.cw .cw-stepnum{width:28px;height:28px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;background:var(--cw-accent-soft);color:var(--cw-accent);flex:none}
.cw .cw-stepnum[data-done="true"]{background:var(--cw-good-soft);color:var(--cw-good-text)}
.cw .cw-choices{display:grid;gap:10px}
.cw .cw-choice{display:flex;align-items:flex-start;gap:12px;width:100%;text-align:start;padding:14px;border-radius:16px;border:1px solid var(--cw-border);background:var(--cw-surface);cursor:pointer;transition:border-color .15s,box-shadow .15s,background .15s}
.cw .cw-choice:hover{border-color:var(--cw-accent)}
.cw .cw-choice[aria-pressed="true"]{border-color:var(--cw-accent-fill);background:var(--cw-surface-2);box-shadow:0 0 0 3px var(--cw-accent-soft)}
.cw .cw-choice-icon{width:36px;height:36px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;background:var(--cw-sunken);color:var(--cw-text-2);flex:none}
.cw .cw-choice[aria-pressed="true"] .cw-choice-icon{background:var(--cw-accent-soft);color:var(--cw-accent)}
.cw .cw-choice-title{font-size:14px;font-weight:700}
.cw .cw-choice-desc{margin-top:2px;font-size:12.5px;font-weight:500;color:var(--cw-text-2);line-height:1.6}
.cw .cw-chips{display:flex;flex-wrap:wrap;gap:8px}
.cw .cw-chipbtn{height:34px;padding:0 14px;border-radius:999px;border:1px solid var(--cw-border);background:var(--cw-surface);color:var(--cw-text-2);font-size:12.5px;font-weight:700;cursor:pointer}
.cw .cw-chipbtn[aria-pressed="true"]{background:var(--cw-accent-fill);border-color:var(--cw-accent-fill);color:var(--cw-on-accent)}
.cw .cw-cardrow{display:flex;align-items:center;gap:12px;padding:10px;border-radius:14px;border:1px solid var(--cw-line);background:var(--cw-surface-2)}
.cw .cw-upload{position:relative;width:64px;height:64px;border-radius:12px;border:1px dashed var(--cw-border);background:var(--cw-surface);display:flex;align-items:center;justify-content:center;overflow:hidden;cursor:pointer;color:var(--cw-muted);flex:none}
.cw .cw-cost{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.cw .cw-cost > div{padding:10px;border-radius:12px;background:var(--cw-surface-2);border:1px solid var(--cw-line);text-align:center}
.cw .cw-cost b{display:block;font-size:18px;font-weight:700}
.cw .cw-aside{position:sticky;top:12px;display:flex;flex-direction:column;gap:12px}
.cw .cw-check{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0;border-top:1px solid var(--cw-line);font-size:13px}
.cw .cw-check:first-child{border-top:0}
.cw .cw-check span:first-child{display:inline-flex;align-items:center;gap:8px;color:var(--cw-text-2);font-weight:600}
.cw .cw-ok{color:var(--cw-good-text)}
.cw .cw-miss{color:var(--cw-muted)}
`;

type Brand = "birdie" | "melsya";
type Estimate = {
  total: number;
  newCount: number;
  existingCount: number;
  rateUsd: number;
  market: string;
  costUsd: number;
  costEgp: number;
  costSar: number;
};
export type TemplateInfo = { name: string; language: string; varCount: number; bodyText: string; category: string };

const CAROUSEL_TPL = "birdie_offers_carousel";

function scanRecipients(text: string) {
  const seen = new Set<string>();
  let valid = 0;
  let bad = 0;
  let dup = 0;
  for (const line of text.split("\n")) {
    const raw = line.trim();
    if (!raw) continue;
    const digits = raw.split(/[,\t]/)[0].replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15) {
      bad += 1;
      continue;
    }
    if (seen.has(digits)) {
      dup += 1;
      continue;
    }
    seen.add(digits);
    valid += 1;
  }
  return { valid, bad, dup };
}

export function CampaignComposer({
  t,
  isAr,
  templates,
  loadingTemplates,
  reloadTemplates,
  onLaunched,
}: {
  t: T;
  isAr: boolean;
  templates: TemplateInfo[];
  loadingTemplates: boolean;
  reloadTemplates: () => void;
  onLaunched: (id: string | null) => void;
}) {
  const [name, setName] = useState("");
  const [brand, setBrand] = useState<Brand>("birdie");
  const [strategy, setStrategy] = useState<"session_first" | "template_all">("session_first");
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [template, setTemplate] = useState("{مرحباً|أهلاً|السلام عليكم} {{name}} 👋 {معاك|بكلمك من} فريق المبيعات.");
  const [recipientsText, setRecipientsText] = useState("");
  const [preview, setPreview] = useState<{ totalVariations: number; samples: string[] } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [result, setResult] = useState<{ accepted: number; skipped: number } | null>(null);
  const [error, setError] = useState("");

  const [sendMode, setSendMode] = useState<"text" | "template" | "carousel">("text");
  const [templateName, setTemplateName] = useState("");
  const [templateLang, setTemplateLang] = useState("ar");

  const [audienceMode, setAudienceMode] = useState<"manual" | "birdie">("manual");
  const [channels, setChannels] = useState<string[]>(["all"]);
  const [audiencePhones, setAudiencePhones] = useState<Array<{ phone: string; name: string }>>([]);
  const [loadingAudience, setLoadingAudience] = useState(false);
  const [audienceLoaded, setAudienceLoaded] = useState(false);

  const [discount, setDiscount] = useState("15%");
  const [duration, setDuration] = useState("48 ساعة");
  const [coupon, setCoupon] = useState("BACK15");
  const [cards, setCards] = useState<Array<{ id: string; caption: string; preview: string; uploading: boolean }>>(
    Array.from({ length: 5 }, () => ({ id: "", caption: "", preview: "", uploading: false })),
  );

  async function uploadCard(idx: number, file: File) {
    const localPreview = URL.createObjectURL(file);
    setCards((prev) => prev.map((c, i) => (i === idx ? { ...c, uploading: true, preview: localPreview } : c)));
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("brand", brand);
      const res = await fetch("/api/whatsapp/campaign/upload-image", { method: "POST", body: fd });
      const json = await res.json();
      setCards((prev) => prev.map((c, i) => (i === idx ? { ...c, uploading: false, id: json.ok ? json.id : "" } : c)));
      if (!json.ok) setError(json.error || t("فشل رفع الصورة", "Image upload failed"));
    } catch {
      setCards((prev) => prev.map((c, i) => (i === idx ? { ...c, uploading: false } : c)));
    }
  }

  const toggleChannel = (c: string) => {
    setAudienceLoaded(false);
    setChannels((prev) => {
      if (c === "all") return ["all"];
      const next = prev.filter((x) => x !== "all");
      const toggled = next.includes(c) ? next.filter((x) => x !== c) : [...next, c];
      return toggled.length ? toggled : ["all"];
    });
  };

  const loadAudience = useCallback(async () => {
    setLoadingAudience(true);
    try {
      const res = await fetch("/api/whatsapp/campaign/audience", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brand, channels }),
      });
      const json = await res.json();
      if (json.ok) {
        setAudiencePhones(json.phones || []);
        setAudienceLoaded(true);
      }
    } catch {
      /* ignore */
    } finally {
      setLoadingAudience(false);
    }
  }, [brand, channels]);

  const selectedTemplate = templates.find((x) => `${x.name}::${x.language}` === `${templateName}::${templateLang}`);
  const carouselBody = templates.find((x) => x.name === CAROUSEL_TPL)?.bodyText;
  const scan = useMemo(() => scanRecipients(recipientsText), [recipientsText]);
  const audienceCount = audienceMode === "birdie" ? audiencePhones.length : scan.valid;

  // Live cost estimate at Meta's per-market rate (debounced) whenever the audience,
  // line, or strategy changes.
  useEffect(() => {
    const phones =
      audienceMode === "birdie"
        ? audiencePhones.map((a) => a.phone)
        : recipientsText
            .split("\n")
            .map((l) => l.split(/[,\t]/)[0].trim())
            .filter(Boolean);
    if (!phones.length) {
      setEstimate(null);
      return;
    }
    const handle = window.setTimeout(() => {
      setEstimating(true);
      fetch("/api/whatsapp/campaign/estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brand, recipients: phones, strategy }),
      })
        .then((r) => r.json())
        .then((j) => {
          if (j.ok) setEstimate(j);
        })
        .catch(() => {})
        .finally(() => setEstimating(false));
    }, 600);
    return () => window.clearTimeout(handle);
  }, [recipientsText, brand, strategy, audienceMode, audiencePhones]);

  async function doPreview() {
    setPreviewing(true);
    try {
      const res = await fetch("/api/whatsapp/campaign/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template, variables: { name: isAr ? "أحمد" : "Ahmed" }, count: 4 }),
      });
      const json = await res.json();
      if (json.ok) setPreview({ totalVariations: json.totalVariations, samples: json.samples });
    } finally {
      setPreviewing(false);
    }
  }

  function parseRecipients() {
    return recipientsText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [phone, ...rest] = line.split(/[,\t]/).map((s) => s.trim());
        const nm = rest.join(" ");
        return { phone, variables: nm ? { name: nm } : {} };
      });
  }

  async function launch() {
    setError("");
    setResult(null);
    if (!name.trim()) return setError(t("اكتب اسم الحملة", "Enter a campaign name"));
    if (sendMode === "template" && !templateName) return setError(t("اختر قالب معتمد", "Choose an approved template"));
    if (sendMode === "carousel" && cards.some((c) => !c.id))
      return setError(t("لازم ترفع صورة للكروت الـ٥ كلها", "Upload an image for all 5 cards"));
    const recipients =
      audienceMode === "birdie"
        ? audiencePhones.map((a) => ({ phone: a.phone, variables: a.name ? { name: a.name } : {} }))
        : parseRecipients();
    if (!recipients.length) return setError(t("أضف أرقام", "Add recipients"));

    setLaunching(true);
    try {
      const username = (localStorage.getItem("ops_matrix_username") || "").toLowerCase();
      const payload =
        sendMode === "carousel"
          ? {
              name: name.trim(),
              brand,
              createdBy: username,
              recipients,
              templateName: CAROUSEL_TPL,
              templateLang: "ar",
              carousel: {
                body: [discount.trim(), duration.trim(), coupon.trim()],
                cards: cards.map((c) => ({ id: c.id, cap: c.caption.trim() })),
              },
              strategy,
            }
          : sendMode === "template"
            ? { name: name.trim(), brand, createdBy: username, recipients, templateName, templateLang, strategy }
            : { name: name.trim(), brand, template, createdBy: username, recipients, strategy };
      const res = await fetch("/api/whatsapp/campaign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || t("فشل إنشاء الحملة", "Failed to create campaign"));
        return;
      }
      setResult({ accepted: json.accepted, skipped: json.skippedColdNumbers });
      setName("");
      setRecipientsText("");
      setAudiencePhones([]);
      setAudienceLoaded(false);
      onLaunched(json.campaign?.id ?? null);
    } finally {
      setLaunching(false);
    }
  }

  const sample = isAr ? "أحمد" : "Ahmed";
  const messageReady =
    sendMode === "text" ? Boolean(template.trim()) : sendMode === "template" ? Boolean(templateName) : cards.every((c) => c.id);
  const chooser = (
    key: "text" | "template" | "carousel",
    icon: ReactNode,
    title: string,
    desc: string,
    onPick?: () => void,
  ) => (
    <button
      type="button"
      className="cw-choice"
      aria-pressed={sendMode === key}
      onClick={() => {
        setSendMode(key);
        onPick?.();
      }}
    >
      <span className="cw-choice-icon">{icon}</span>
      <span>
        <span className="cw-choice-title" style={{ display: "block" }}>{title}</span>
        <span className="cw-choice-desc" style={{ display: "block" }}>{desc}</span>
      </span>
    </button>
  );

  return (
    <div className="cw-compose">
      <div className="cw-steps">
        {/* 1 — the basics */}
        <section className="cw-card" style={{ padding: 20 }}>
          <div className="cw-stephead">
            <span className="cw-stepnum" data-done={Boolean(name.trim())}>{name.trim() ? <Check size={15} /> : 1}</span>
            <div role="heading" aria-level={3} className="cw-h2">{t("اسم الحملة والخط", "Name and line")}</div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 12 }}>
            <label className="cw-field">
              <span className="cw-label">{t("اسم الحملة", "Campaign name")}</span>
              <input className="cw-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("مثلاً: عرض الجمعة البيضاء", "e.g. White Friday offer")} />
            </label>
            <label className="cw-field">
              <span className="cw-label">{t("هتتبعت من خط", "Send from")}</span>
              <select
                className="cw-input"
                value={brand}
                onChange={(e) => {
                  setBrand(e.target.value as Brand);
                  setAudiencePhones([]);
                  setAudienceLoaded(false);
                }}
              >
                <option value="birdie">{t("بيردي · السعودية", "Birdie · KSA")}</option>
                <option value="melsya">{t("ميلسا · السعودية", "Melsya · KSA")}</option>
              </select>
            </label>
          </div>
        </section>

        {/* 2 — the message */}
        <section className="cw-card" style={{ padding: 20 }}>
          <div className="cw-stephead">
            <span className="cw-stepnum" data-done={messageReady}>{messageReady ? <Check size={15} /> : 2}</span>
            <div role="heading" aria-level={3} className="cw-h2">{t("الرسالة", "The message")}</div>
          </div>
          <div className="cw-choices" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))" }}>
            {chooser(
              "text",
              <MessageSquareText size={18} />,
              t("رسالة عادية", "Free text"),
              t("مجانية، بس بتروح بس للي كلّمونا قبل كده. الأرقام الباردة بتتفلتر.", "Free, but only reaches people who messaged us. Cold numbers are filtered."),
            )}
            {chooser(
              "template",
              <FileCheck2 size={18} />,
              t("قالب معتمد", "Approved template"),
              t("قالب من ميتا، يوصل لأي رقم حتى الجديد. بتكلفة لكل رسالة.", "A Meta template that reaches any number, new ones too. Billed per message."),
            )}
            {chooser(
              "carousel",
              <GalleryHorizontalEnd size={18} />,
              t("عرض كروسيل", "Carousel offer"),
              t("رسالة خصم + 5 منتجات بصور يقلّب فيها العميل.", "A discount message plus 5 swipeable product cards."),
            )}
          </div>

          {sendMode === "text" && (
            <div style={{ marginTop: 16 }}>
              <label className="cw-field">
                <span className="cw-label">
                  <span>{t("النص · نوّع بـ {أهلاً|مرحباً} واكتب {{name}} لاسم العميل", "Text · vary with {Hi|Hello}, use {{name}} for the customer")}</span>
                  <button type="button" className="cw-btn cw-btn-sm" onClick={doPreview} disabled={previewing}>
                    {previewing ? <Loader2 size={13} className="animate-spin" /> : <Eye size={13} />}
                    {t("عيّنات", "Samples")}
                  </button>
                </span>
                <textarea className="cw-input" rows={4} dir="auto" value={template} onChange={(e) => setTemplate(e.target.value)} />
              </label>
              <div className="cw-cap" style={{ marginTop: 6 }}>
                {t(`${fmtNum(spintaxCount(template))} نسخة مختلفة ممكنة، عشان مفيش رسالتين شبه بعض بالظبط.`, `${fmtNum(spintaxCount(template))} possible variations, so no two messages are identical.`)}
              </div>
              {preview && (
                <ul style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "grid", gap: 6 }}>
                  {preview.samples.map((sm, i) => (
                    <li key={i} dir="auto" className="cw-note cw-note-plain" style={{ fontWeight: 500 }}>{sm}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {sendMode === "template" && (
            <div style={{ marginTop: 16, display: "grid", gap: 10 }}>
              <label className="cw-field">
                <span className="cw-label">
                  <span>{t("القالب المعتمد", "Approved template")}</span>
                  <button type="button" className="cw-btn cw-btn-sm" onClick={reloadTemplates}>
                    {loadingTemplates ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                    {t("تحديث", "Refresh")}
                  </button>
                </span>
                <select
                  className="cw-input"
                  value={`${templateName}::${templateLang}`}
                  onChange={(e) => {
                    const [n, l] = e.target.value.split("::");
                    setTemplateName(n);
                    setTemplateLang(l || "ar");
                  }}
                >
                  <option value="::">{t("— اختار قالب —", "— choose a template —")}</option>
                  {templates.map((tpl) => (
                    <option key={`${tpl.name}::${tpl.language}`} value={`${tpl.name}::${tpl.language}`}>
                      {tpl.name} ({tpl.language}) · {tpl.category}
                    </option>
                  ))}
                </select>
              </label>
              {!templates.length && !loadingTemplates && (
                <div className="cw-note cw-note-warn">
                  {t("مفيش قوالب معتمدة. وصّل الواتساب الرسمي واعتمد قالب من ميتا الأول.", "No approved templates. Connect the official API and approve a template in Meta first.")}
                </div>
              )}
              {selectedTemplate && (
                <div className="cw-cap">
                  {t(`القالب فيه ${selectedTemplate.varCount} متغير. أول متغير بياخد اسم العميل من الأرقام.`, `${selectedTemplate.varCount} variable(s); the first takes the customer's name.`)}
                </div>
              )}
            </div>
          )}

          {sendMode === "carousel" && (
            <div style={{ marginTop: 16, display: "grid", gap: 12 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10 }}>
                <label className="cw-field">
                  <span className="cw-label">{t("الخصم", "Discount")}</span>
                  <input className="cw-input" dir="auto" value={discount} onChange={(e) => setDiscount(e.target.value)} />
                </label>
                <label className="cw-field">
                  <span className="cw-label">{t("المدة", "Duration")}</span>
                  <input className="cw-input" dir="auto" value={duration} onChange={(e) => setDuration(e.target.value)} />
                </label>
                <label className="cw-field">
                  <span className="cw-label">{t("الكوبون", "Coupon")}</span>
                  <input className="cw-input" dir="auto" value={coupon} onChange={(e) => setCoupon(e.target.value)} />
                </label>
              </div>
              <div className="cw-label" style={{ marginBottom: 0 }}>
                <span>{t("المنتجات: 5 كروت، صورة ووصف لكل كارت", "Products: 5 cards, an image and a caption each")}</span>
                <span className="cw-num">{cards.filter((c) => c.id).length}/5</span>
              </div>
              {cards.map((c, i) => (
                <div key={i} className="cw-cardrow">
                  <label className="cw-upload">
                    {c.preview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.preview} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    ) : (
                      <Upload size={18} />
                    )}
                    {c.uploading && (
                      <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(255,255,255,.7)" }}>
                        <Loader2 size={16} className="animate-spin" />
                      </span>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void uploadCard(i, f);
                      }}
                    />
                  </label>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <input
                      className="cw-input"
                      dir="auto"
                      value={c.caption}
                      placeholder={t(`وصف المنتج ${i + 1}`, `Product ${i + 1} caption`)}
                      onChange={(e) => setCards((prev) => prev.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)))}
                    />
                    <div className="cw-cap" style={{ marginTop: 4, color: c.id ? "var(--cw-good-text)" : undefined }}>
                      {c.id ? t("✓ الصورة جاهزة", "✓ Image ready") : t("اضغط على المربع وارفع صورة", "Click the box to upload an image")}
                    </div>
                  </div>
                </div>
              ))}
              <div className="cw-note cw-note-warn">
                {t("كل الكروت بتفتح store.birdieksa.com. القالب لازم يكون معتمد من ميتا قبل الإطلاق.", "All cards open store.birdieksa.com. The template must be Meta-approved before launch.")}
              </div>
            </div>
          )}
        </section>

        {/* 3 — who gets it */}
        <section className="cw-card" style={{ padding: 20 }}>
          <div className="cw-stephead">
            <span className="cw-stepnum" data-done={audienceCount > 0}>{audienceCount > 0 ? <Check size={15} /> : 3}</span>
            <div role="heading" aria-level={3} className="cw-h2">{t("مين هيستلمها", "Who gets it")}</div>
            <div className="cw-seg" style={{ marginInlineStart: "auto" }}>
              <button type="button" aria-pressed={audienceMode === "manual"} onClick={() => setAudienceMode("manual")}>
                {t("أرقام بإيدي", "Paste numbers")}
              </button>
              <button
                type="button"
                aria-pressed={audienceMode === "birdie"}
                onClick={() => {
                  setAudienceMode("birdie");
                  if (!audienceLoaded && !loadingAudience) void loadAudience();
                }}
              >
                {t("من الليدز", "From leads")}
              </button>
            </div>
          </div>

          {audienceMode === "manual" ? (
            <label className="cw-field">
              <span className="cw-label">
                <span>{t("رقم في كل سطر · ولو عايز الاسم: رقم,الاسم", "One number per line · optional: number,name")}</span>
                <span className="cw-num" style={{ display: "inline-flex", gap: 10 }}>
                  <span className="cw-ok">{t(`${fmtNum(scan.valid)} رقم`, `${fmtNum(scan.valid)} numbers`)}</span>
                  {scan.dup ? <span style={{ color: "var(--cw-warn-text)" }}>{t(`${scan.dup} مكرر`, `${scan.dup} duplicate`)}</span> : null}
                  {scan.bad ? <span style={{ color: "var(--cw-crit-text)" }}>{t(`${scan.bad} مكتوب غلط`, `${scan.bad} invalid`)}</span> : null}
                </span>
              </span>
              <textarea
                className="cw-input cw-mono"
                rows={7}
                dir="ltr"
                value={recipientsText}
                onChange={(e) => setRecipientsText(e.target.value)}
                placeholder={isAr ? "966500000000,أحمد\n966511111111" : "966500000000,Ahmed\n966511111111"}
              />
            </label>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              <div className="cw-label" style={{ marginBottom: 0 }}>{t("الليدز اللي جت من", "Leads that came from")}</div>
              <div className="cw-chips">
                {[
                  { k: "all", ar: "الكل", en: "All" },
                  { k: "whatsapp", ar: "واتساب مباشر", en: "WhatsApp direct" },
                  { k: "instagram", ar: "إنستجرام", en: "Instagram" },
                  { k: "facebook", ar: "فيسبوك", en: "Facebook" },
                  { k: "snapchat", ar: "سناب شات", en: "Snapchat" },
                ].map((c) => (
                  <button key={c.k} type="button" className="cw-chipbtn" aria-pressed={channels.includes(c.k)} onClick={() => toggleChannel(c.k)}>
                    {t(c.ar, c.en)}
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <button type="button" className="cw-btn cw-btn-sm" onClick={() => void loadAudience()} disabled={loadingAudience}>
                  {loadingAudience ? <Loader2 size={13} className="animate-spin" /> : <Users2 size={13} />}
                  {t("هات الأرقام", "Load numbers")}
                </button>
                {audienceLoaded ? <b className="cw-num">{t(`${fmtNum(audiencePhones.length)} رقم`, `${fmtNum(audiencePhones.length)} numbers`)}</b> : null}
              </div>
              <div className="cw-cap">
                {t("«واتساب مباشر» يعني كلّمونا على الواتس من غير إعلان. الباقي حسب القناة اللي جه منها الليد.", "“WhatsApp direct” = wrote to us with no ad. The rest go by the lead's first channel.")}
              </div>
            </div>
          )}
        </section>

        {/* 4 — how it goes out, and what it costs */}
        <section className="cw-card" style={{ padding: 20 }}>
          <div className="cw-stephead">
            <span className="cw-stepnum">4</span>
            <div role="heading" aria-level={3} className="cw-h2">{t("طريقة الإرسال والتكلفة", "Sending and cost")}</div>
            {estimating ? <Loader2 size={15} className="animate-spin" style={{ marginInlineStart: "auto", color: "var(--cw-muted)" }} /> : null}
          </div>
          <div className="cw-choices" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
            <button type="button" className="cw-choice" aria-pressed={strategy === "session_first"} onClick={() => setStrategy("session_first")}>
              <span className="cw-choice-icon"><Calculator size={18} /></span>
              <span>
                <span className="cw-choice-title" style={{ display: "block" }}>{t("الأوفر", "Cheapest")}</span>
                <span className="cw-choice-desc" style={{ display: "block" }}>{t("اللي كلّمونا آخر 24 ساعة ببلاش، والباقي بقالب.", "Free for anyone who wrote in the last 24 h; a template for the rest.")}</span>
              </span>
            </button>
            <button type="button" className="cw-choice" aria-pressed={strategy === "template_all"} onClick={() => setStrategy("template_all")}>
              <span className="cw-choice-icon"><Send size={18} /></span>
              <span>
                <span className="cw-choice-title" style={{ display: "block" }}>{t("قالب للكل", "Template for all")}</span>
                <span className="cw-choice-desc" style={{ display: "block" }}>{t("أوسع وصول، وكل رسالة محسوبة بسعر ميتا.", "Widest reach; every message billed at Meta's rate.")}</span>
              </span>
            </button>
          </div>
          <div style={{ marginTop: 14 }}>
            {estimate ? (
              <>
                <div className="cw-cost">
                  <div><b className="cw-num">${estimate.costUsd.toLocaleString("en-US")}</b><span className="cw-cap">USD</span></div>
                  <div><b className="cw-num">{estimate.costSar.toLocaleString("en-US")}</b><span className="cw-cap">{t("ريال", "SAR")}</span></div>
                  <div><b className="cw-num">{estimate.costEgp.toLocaleString("en-US")}</b><span className="cw-cap">{t("جنيه", "EGP")}</span></div>
                </div>
                <div className="cw-sub" style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: 10, fontSize: 12.5 }}>
                  <span>{t("الإجمالي", "Total")}: <b className="cw-num" style={{ color: "var(--cw-text)" }}>{fmtNum(estimate.total)}</b></span>
                  <span className="cw-ok">{t("ببلاش", "Free")}: <b className="cw-num">{fmtNum(estimate.existingCount)}</b></span>
                  <span>{t("بفلوس", "Billed")}: <b className="cw-num" style={{ color: "var(--cw-text)" }}>{fmtNum(estimate.newCount)}</b></span>
                  <span style={{ marginInlineStart: "auto" }} className="cw-cap">{t(`سعر الرسالة عند ميتا $${estimate.rateUsd} (${estimate.market})`, `Meta per message $${estimate.rateUsd} (${estimate.market})`)}</span>
                </div>
              </>
            ) : (
              <div className="cw-note cw-note-plain">{t("ضيف الأرقام والتكلفة هتتحسب لوحدها قبل الإطلاق.", "Add numbers and the cost is worked out before launch.")}</div>
            )}
          </div>
        </section>
      </div>

      {/* The summary: what the customer will see, and what's still missing. */}
      <aside className="cw-aside">
        <section className="cw-card" style={{ padding: 18 }}>
          <div role="heading" aria-level={3} className="cw-h2" style={{ marginBottom: 10 }}>{t("هتوصل كده", "What they'll see")}</div>
          <div className="cw-chat">
            {sendMode === "carousel" ? (
              <CarouselBubble
                t={t}
                text={
                  carouselBody
                    ? fillTemplate(carouselBody, [sample, discount, duration, coupon])
                    : t(`أهلاً ${sample} 🤍 · خصم ${discount} · لمدة ${duration} · الكود ${coupon}`, `Hi ${sample} · ${discount} · ${duration} · ${coupon}`)
                }
                cards={cards.map((c) => ({ cap: c.caption, hasImage: Boolean(c.id), preview: c.preview }))}
              />
            ) : sendMode === "template" ? (
              <div className="cw-bubble" dir="auto">
                {selectedTemplate ? fillTemplate(selectedTemplate.bodyText, [sample]) : t("اختار قالب عشان تشوفه هنا", "Pick a template to see it here")}
                <small>{t("قالب", "Template")}</small>
              </div>
            ) : (
              <div className="cw-bubble" dir="auto">
                {template.trim() ? spintaxSample(template, sample) : t("اكتب الرسالة عشان تشوفها هنا", "Write the message to see it here")}
                <small>{t("نسخة من النسخ", "One variation")}</small>
              </div>
            )}
          </div>
        </section>

        <section className="cw-card" style={{ padding: 18 }}>
          <div className="cw-check">
            <span><Check size={15} className={name.trim() ? "cw-ok" : "cw-miss"} />{t("الاسم", "Name")}</span>
            <b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 180 }}>{name.trim() || "—"}</b>
          </div>
          <div className="cw-check">
            <span><Check size={15} className={messageReady ? "cw-ok" : "cw-miss"} />{t("الرسالة", "Message")}</span>
            <b>{sendMode === "text" ? t("رسالة عادية", "Free text") : sendMode === "template" ? templateName || "—" : t("كروسيل", "Carousel")}</b>
          </div>
          <div className="cw-check">
            <span><Check size={15} className={audienceCount > 0 ? "cw-ok" : "cw-miss"} />{t("الأرقام", "Numbers")}</span>
            <b className="cw-num">{fmtNum(audienceCount)}</b>
          </div>
          <div className="cw-check">
            <span><Calculator size={15} className="cw-miss" />{t("التكلفة التقريبية", "Estimated cost")}</span>
            <b className="cw-num">{estimate ? `${estimate.costSar.toLocaleString("en-US")} ${t("ريال", "SAR")}` : "—"}</b>
          </div>
          {sendMode === "text" ? (
            <div className="cw-note cw-note-plain" style={{ marginTop: 10, fontSize: 12 }}>
              {t("الأرقام اللي مكلّمتناش قبل كده هتتفلتر لوحدها عشان الخط مايتقفلش.", "Numbers that never wrote to us are filtered out to protect the line.")}
            </div>
          ) : null}

          {error ? <div className="cw-note cw-note-crit" style={{ marginTop: 10 }}>{error}</div> : null}
          {result ? (
            <div className="cw-note cw-note-good" style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 8 }}>
              <BadgeCheck size={16} />
              {t(`الحملة بدأت: ${fmtNum(result.accepted)} رقم في الطابور، و${fmtNum(result.skipped)} اتفلتروا.`, `Started: ${fmtNum(result.accepted)} queued, ${fmtNum(result.skipped)} filtered.`)}
            </div>
          ) : null}

          <button type="button" className="cw-btn cw-btn-primary" style={{ width: "100%", height: 46, marginTop: 12, fontSize: 14 }} onClick={launch} disabled={launching}>
            {launching ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            {t("ابدأ الحملة", "Launch campaign")}
          </button>
          <div className="cw-cap" style={{ marginTop: 8, textAlign: "center" }}>
            {t("الإرسال بيمشي بالتدريج وبيكمّل حتى لو قفلت الصفحة، وتقدر توقفه في أي وقت.", "Sending is paced, keeps going if you close the page, and can be paused any time.")}
          </div>
        </section>
      </aside>
    </div>
  );
}
