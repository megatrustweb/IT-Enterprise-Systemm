const MB = 1024 * 1024;

/**
 * WhatsApp's own ceiling per media type. These are Meta's numbers, not ours — a
 * file over them is refused by WhatsApp no matter what we do, so checking here
 * turns a confusing failure after sending into a clear message before it.
 *
 * One flat 16 MB limit used to cover everything, which was wrong in both
 * directions: a 9 MB photo sailed through and was then rejected by WhatsApp (the
 * agent saw a ✓ and the customer got nothing), while a 30 MB PDF catalogue was
 * blocked here even though WhatsApp accepts documents up to 100 MB.
 */
export const WHATSAPP_MEDIA_LIMITS = {
  image: 5 * MB,
  video: 16 * MB,
  audio: 16 * MB,
  document: 100 * MB,
  sticker: 512 * 1024,
} as const;

export type WhatsAppMediaKind = keyof typeof WHATSAPP_MEDIA_LIMITS;

/** The widest limit, for the one place that still needs a single number. */
export const WHATSAPP_MEDIA_MAX_BYTES = WHATSAPP_MEDIA_LIMITS.document;

export function whatsAppMediaKind(mimeType: string): WhatsAppMediaKind {
  const mime = String(mimeType || "").toLowerCase();
  if (mime === "image/webp") return "sticker";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "document";
}

export function whatsAppMediaLimit(mimeType: string): number {
  return WHATSAPP_MEDIA_LIMITS[whatsAppMediaKind(mimeType)];
}

export const WHATSAPP_ALLOWED_MIME_TYPES = new Set([
  // Images
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  // Video
  "video/mp4",
  "video/3gpp",
  "video/quicktime",
  "video/x-matroska",
  "video/webm",
  // Audio
  "audio/mpeg",
  "audio/mp4",
  "audio/aac",
  "audio/ogg",
  "audio/amr",
  "audio/wav",
  // Documents
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/zip",
  "application/x-rar-compressed",
  "text/plain",
  "text/csv",
]);

export type WhatsAppMediaAttachment = {
  base64: string;
  mimeType: string;
  filename: string;
  size: number;
  previewUrl?: string | null;
};

export function validateWhatsAppMediaFile(file: File) {
  if (!WHATSAPP_ALLOWED_MIME_TYPES.has(file.type)) {
    return { ok: false as const, error: "unsupported_type" as const };
  }

  const limit = whatsAppMediaLimit(file.type);
  if (file.size > limit) {
    return {
      ok: false as const,
      error: "too_large" as const,
      kind: whatsAppMediaKind(file.type),
      limit,
      size: file.size,
    };
  }

  return { ok: true as const };
}

/** "12.4 MB" — for telling the agent exactly how far over the line they are. */
export function formatBytes(bytes: number): string {
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Shrink an oversized photo in the browser, before it is ever uploaded.
 *
 * Phone cameras produce 8–12 MB photos and WhatsApp refuses anything over 5 MB,
 * so this is the single most common way a send fails. Re-encoding through a
 * canvas costs nothing to run (no library, no server) and a product photo at
 * 1600px/JPEG lands far under the limit while still looking right on a phone.
 *
 * Returns the original file untouched when it is already small enough, or when
 * the browser cannot decode it — a failed shrink must not block the send, it just
 * leaves the size check to catch it.
 */
export async function shrinkImageIfNeeded(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  if (file.size <= WHATSAPP_MEDIA_LIMITS.image) return file;

  try {
    const bitmap = await createImageBitmap(file);
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();

    // Step the quality down until it fits; stop at 0.5 so it never turns to mush.
    for (const quality of [0.82, 0.7, 0.6, 0.5]) {
      const blob: Blob | null = await new Promise((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/jpeg", quality),
      );
      if (blob && blob.size <= WHATSAPP_MEDIA_LIMITS.image) {
        const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
        return new File([blob], name, { type: "image/jpeg", lastModified: Date.now() });
      }
    }
    return file;
  } catch {
    return file;
  }
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const result = String(reader.result || "");
      const base64 = result.includes(",") ? result.split(",")[1] : result;
      resolve(base64);
    };

    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

export async function buildWhatsAppMediaAttachment(file: File): Promise<WhatsAppMediaAttachment> {
  const validation = validateWhatsAppMediaFile(file);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const base64 = await readFileAsBase64(file);
  const previewUrl =
    file.type.startsWith("image/") || file.type.startsWith("video/")
      ? URL.createObjectURL(file)
      : null;

  return {
    base64,
    mimeType: file.type,
    filename: file.name,
    size: file.size,
    previewUrl,
  };
}

export function formatMediaMessageBody(
  caption: string,
  attachment: Pick<WhatsAppMediaAttachment, "mimeType" | "filename">,
) {
  const trimmedCaption = caption.trim();
  if (trimmedCaption) return trimmedCaption;

  if (attachment.mimeType.startsWith("image/")) {
    return `[صورة: ${attachment.filename}]`;
  }

  return `[ملف: ${attachment.filename}]`;
}
