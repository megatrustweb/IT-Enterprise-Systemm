"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, Loader2, Lock, Trash2, Eye, EyeOff } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type Me = {
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
};

/** 2 MB, matching the bucket and the route; a face does not need more. */
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const MIN_PASSWORD = 6;

/**
 * An employee's own account: their picture and their password. Both are things
 * they used to have to ask IT for, which meant a shared inbox, a wait, and an
 * admin typing someone else's password into a form.
 */
export function AccountSettings() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [avatarMsg, setAvatarMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      const json = await res.json();
      if (json?.authenticated) {
        setMe({
          username: json.username,
          displayName: json.displayName ?? null,
          avatarUrl: json.avatarUrl ?? null,
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function uploadAvatar(file: File) {
    setAvatarMsg(null);
    if (!file.type.startsWith("image/")) {
      setAvatarMsg({ ok: false, text: t("اختر ملف صورة.", "Pick an image file.") });
      return;
    }
    setUploading(true);
    try {
      // Re-encode to a square 512px JPEG in the browser. A phone photo is several
      // megabytes and this is shown at 40 pixels, so uploading the original would
      // cost the agent their data for nothing.
      const prepared = await squareJpeg(file, 512);
      if (prepared.size > MAX_AVATAR_BYTES) {
        setAvatarMsg({ ok: false, text: t("الصورة كبيرة جدًا.", "That image is too large.") });
        return;
      }
      const base64 = await toBase64(prepared);
      const res = await fetch("/api/account/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: base64, mimeType: "image/jpeg" }),
      });
      const json = await res.json();
      if (!res.ok || json.ok === false) {
        setAvatarMsg({ ok: false, text: json.message || t("تعذّر رفع الصورة.", "Could not upload the picture.") });
        return;
      }
      setMe((prev) => (prev ? { ...prev, avatarUrl: json.avatar_url } : prev));
      setAvatarMsg({ ok: true, text: t("تم تحديث صورتك.", "Your picture is updated.") });
    } catch {
      setAvatarMsg({ ok: false, text: t("تعذّر رفع الصورة.", "Could not upload the picture.") });
    } finally {
      setUploading(false);
    }
  }

  async function removeAvatar() {
    setUploading(true);
    setAvatarMsg(null);
    try {
      const res = await fetch("/api/account/avatar", { method: "DELETE" });
      const json = await res.json();
      if (!res.ok || json.ok === false) {
        setAvatarMsg({ ok: false, text: json.error || t("تعذّر الحذف.", "Could not remove it.") });
        return;
      }
      setMe((prev) => (prev ? { ...prev, avatarUrl: null } : prev));
      setAvatarMsg({ ok: true, text: t("تم حذف الصورة.", "Picture removed.") });
    } finally {
      setUploading(false);
    }
  }

  async function changePassword() {
    setPwMsg(null);
    if (next !== confirm) {
      setPwMsg({ ok: false, text: t("الباسورد الجديد وتأكيده مش متطابقين.", "The two new passwords do not match.") });
      return;
    }
    if (next.length < MIN_PASSWORD) {
      setPwMsg({ ok: false, text: t(`الباسورد لازم يكون ${MIN_PASSWORD} حروف على الأقل.`, `At least ${MIN_PASSWORD} characters.`) });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current, next }),
      });
      const json = await res.json();
      if (!res.ok || json.ok === false) {
        setPwMsg({ ok: false, text: json.message || t("تعذّر تغيير الباسورد.", "Could not change the password.") });
        return;
      }
      setPwMsg({ ok: true, text: t("تم تغيير الباسورد بنجاح.", "Password changed.") });
      setCurrent("");
      setNext("");
      setConfirm("");
    } catch {
      setPwMsg({ ok: false, text: t("خطأ فى الاتصال.", "Connection error.") });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center text-slate-400">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (!me) {
    return (
      <p className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm font-bold text-slate-500">
        {t("سجّل الدخول أولًا.", "Sign in first.")}
      </p>
    );
  }

  const initial = (me.displayName || me.username || "?").trim().slice(0, 1).toUpperCase();

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* ---------------------------- picture ---------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-1 text-base font-black text-slate-900">{t("صورتك الشخصية", "Your picture")}</h2>
        <p className="mb-4 text-xs font-semibold text-slate-500">
          {t("بتظهر جنب اسمك فى النظام والتطبيق.", "Shown beside your name in the system and the app.")}
        </p>

        <div className="flex items-center gap-4">
          <div className="relative">
            {me.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={me.avatarUrl}
                alt={me.displayName || me.username}
                className="h-20 w-20 rounded-full object-cover ring-2 ring-violet-200"
              />
            ) : (
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-violet-700 text-2xl font-black text-white">
                {initial}
              </div>
            )}
            {uploading && (
              <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40">
                <Loader2 className="h-6 w-6 animate-spin text-white" />
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) await uploadAvatar(file);
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-violet-700 disabled:opacity-50"
            >
              <Camera className="h-4 w-4" />
              {me.avatarUrl ? t("تغيير الصورة", "Change picture") : t("رفع صورة", "Upload picture")}
            </button>
            {me.avatarUrl && (
              <button
                type="button"
                onClick={() => void removeAvatar()}
                disabled={uploading}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-200 px-4 py-2 text-sm font-bold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                {t("حذف", "Remove")}
              </button>
            )}
          </div>
        </div>

        {avatarMsg && (
          <p className={`mt-3 rounded-lg px-3 py-2 text-xs font-bold ${avatarMsg.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
            {avatarMsg.text}
          </p>
        )}
      </section>

      {/* --------------------------- password ---------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-1 flex items-center gap-2 text-base font-black text-slate-900">
          <Lock className="h-4 w-4 text-violet-600" />
          {t("تغيير الباسورد", "Change your password")}
        </h2>
        <p className="mb-4 text-xs font-semibold text-slate-500">
          {t("محدش غيرك يقدر يشوفه، ولا الإدارة.", "Nobody else can see it, not even IT.")}
        </p>

        <div className="grid gap-2.5">
          <Field
            label={t("الباسورد الحالى", "Current password")}
            value={current}
            onChange={setCurrent}
            show={showPw}
          />
          <Field
            label={t("الباسورد الجديد", "New password")}
            value={next}
            onChange={setNext}
            show={showPw}
          />
          <Field
            label={t("تأكيد الباسورد الجديد", "Confirm new password")}
            value={confirm}
            onChange={setConfirm}
            show={showPw}
          />

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-500">
            <input type="checkbox" checked={showPw} onChange={(e) => setShowPw(e.target.checked)} />
            {showPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {t("إظهار الباسوردات", "Show passwords")}
          </label>

          <button
            type="button"
            onClick={() => void changePassword()}
            disabled={saving || !current || !next || !confirm}
            className="mt-1 inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-violet-700 disabled:opacity-40"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {t("حفظ الباسورد الجديد", "Save new password")}
          </button>

          {pwMsg && (
            <p className={`rounded-lg px-3 py-2 text-xs font-bold ${pwMsg.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
              {pwMsg.text}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  show,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  show: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-black text-slate-500">{label}</span>
      <input
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        dir="ltr"
        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold outline-none transition focus:border-violet-400 focus:bg-white"
      />
    </label>
  );
}

/** Centre-crop to a square and re-encode as JPEG — a 40px avatar from a 9 MB photo. */
async function squareJpeg(file: File, size: number): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const edge = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.drawImage(
    bitmap,
    (bitmap.width - edge) / 2,
    (bitmap.height - edge) / 2,
    edge,
    edge,
    0,
    0,
    size,
    size,
  );
  bitmap.close?.();
  const blob: Blob | null = await new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/jpeg", 0.85),
  );
  if (!blob) return file;
  return new File([blob], "avatar.jpg", { type: "image/jpeg", lastModified: Date.now() });
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.includes(",") ? result.split(",")[1] : result);
    };
    reader.onerror = () => reject(new Error("read failed"));
    reader.readAsDataURL(file);
  });
}
