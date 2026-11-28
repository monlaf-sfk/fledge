"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { removeProfileImage, uploadProfileImage } from "@/app/image-actions";
import { useI18n } from "@/lib/i18n/client";

const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("invalid image"));
    };
    image.src = url;
  });
}

// Resize in the browser before uploading: fast on mobile, and keeps the server action
// comfortably under its body limit.
async function shrink(file: File): Promise<File> {
  try {
    const image = await loadImage(file);
    const scale = Math.min(1, 512 / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.9),
    );
    if (!blob) return file;
    const extension = blob.type === "image/png" ? "png" : "webp";
    return new File([blob], `image.${extension}`, { type: blob.type });
  } catch {
    return file;
  }
}

type Props = {
  kind: "avatar" | "logo";
  label: string;
  hint?: string;
  initialUrl?: string | null;
  name?: string;
  shape?: "circle" | "square";
  onChange?: (url: string) => void;
};

export function ImageUploadField({
  kind,
  label,
  hint,
  initialUrl = "",
  name,
  shape = "square",
  onChange,
}: Props) {
  const { d } = useI18n();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(initialUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Drafts (onboarding) can load an earlier logo from localStorage after mount.
  useEffect(() => {
    setUrl(initialUrl ?? "");
  }, [initialUrl]);

  const pick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    if (!ACCEPTED.includes(file.type) || file.size > MAX_SOURCE_BYTES) {
      setError(d.images.invalid);
      return;
    }

    setBusy(true);
    try {
      const prepared = await shrink(file);
      if (prepared.size > MAX_UPLOAD_BYTES) {
        setError(d.images.invalid);
        return;
      }
      const data = new FormData();
      data.set("image", prepared);
      const result = await uploadProfileImage(kind, data);
      if (result.error || !result.url) {
        setError(result.error ?? d.images.failed);
        return;
      }
      setUrl(result.url);
      onChange?.(result.url);
      if (kind === "avatar") router.refresh();
    } catch {
      setError(d.images.failed);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setError(null);
    // A card logo is only detached here; the old file is cleaned up when the form is saved.
    if (kind === "logo") {
      setUrl("");
      onChange?.("");
      return;
    }
    setBusy(true);
    try {
      const result = await removeProfileImage(kind);
      if (result.error) {
        setError(result.error);
        return;
      }
      setUrl("");
      onChange?.("");
      if (kind === "avatar") router.refresh();
    } catch {
      setError(d.images.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div
        className={`relative grid size-20 shrink-0 place-items-center overflow-hidden border-2 border-dashed border-ink/20 bg-white/70 ${
          shape === "circle" ? "rounded-full" : "rounded-2xl"
        }`}
      >
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url}
            alt=""
            className={`size-full ${shape === "circle" ? "object-cover" : "object-contain p-1.5"}`}
          />
        ) : (
          <ImagePlus className="size-6 text-ink-soft" aria-hidden />
        )}
        {busy && (
          <span className="absolute inset-0 grid place-items-center bg-paper/80">
            <Loader2 className="size-5 animate-spin text-signal" aria-hidden />
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{label}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="rounded-full border border-ink/20 bg-white px-4 py-2 text-sm font-medium transition hover:border-ink disabled:opacity-60"
          >
            {url ? d.images.change : d.images.upload}
          </button>
          {url && (
            <button
              type="button"
              disabled={busy}
              onClick={remove}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-ink-soft transition hover:text-signal disabled:opacity-60"
            >
              <Trash2 className="size-4" aria-hidden />
              {d.images.remove}
            </button>
          )}
        </div>
        <p className={`mt-2 text-xs ${error ? "text-[#a8320a]" : "text-ink-soft"}`}>
          {busy ? d.images.uploading : (error ?? hint ?? d.images.hint)}
        </p>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        onChange={pick}
      />
      {name && <input type="hidden" name={name} value={url} />}
    </div>
  );
}
