export const WHATSAPP_MEDIA_MAX_BYTES = 16 * 1024 * 1024;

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

  if (file.size > WHATSAPP_MEDIA_MAX_BYTES) {
    return { ok: false as const, error: "too_large" as const };
  }

  return { ok: true as const };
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
