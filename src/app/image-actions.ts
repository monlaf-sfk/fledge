"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/session";
import { getDictionary } from "@/lib/i18n/server";

const BUCKET = "profile-images";
const MAX_BYTES = 2 * 1024 * 1024;
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export type ImageUploadResult = { url?: string; error?: string };
export type ImageRemoveResult = { error?: string };

const kindPrefix = (kind: string) => (kind === "avatar" || kind === "logo" ? kind : null);

type StorageClient = Awaited<ReturnType<typeof requireSession>>["supabase"];

// Keep one file per kind: after a successful upload, drop older files in the same folder.
async function cleanupOld(supabase: StorageClient, userId: string, prefix: string, keep?: string) {
  const { data } = await supabase.storage.from(BUCKET).list(userId);
  const stale = (data ?? [])
    .filter((file) => file.name.startsWith(`${prefix}-`) && file.name !== keep)
    .map((file) => `${userId}/${file.name}`);
  if (stale.length) await supabase.storage.from(BUCKET).remove(stale);
}

export async function uploadProfileImage(kind: string, formData: FormData): Promise<ImageUploadResult> {
  const { supabase, userId } = await requireSession();
  const { d } = await getDictionary();
  const prefix = kindPrefix(kind);
  if (!prefix) return { error: d.images.failed };

  const file = formData.get("image");
  if (!(file instanceof File) || file.size === 0) return { error: d.images.invalid };
  const extension = EXTENSIONS[file.type];
  if (!extension || file.size > MAX_BYTES) return { error: d.images.invalid };

  const name = `${prefix}-${Date.now()}.${extension}`;
  const path = `${userId}/${name}`;
  const bytes = await file.arrayBuffer();

  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, {
    contentType: file.type,
    cacheControl: "31536000",
    upsert: false,
  });
  if (error) return { error: d.images.failed };

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  const url = data.publicUrl;

  if (prefix === "avatar") {
    const { error: dbError } = await supabase
      .from("profiles")
      .update({ avatar_url: url, updated_at: new Date().toISOString() })
      .eq("id", userId);
    if (dbError) return { error: d.images.failed };
    // Only remove the old file after the profile points at the new one.
    await cleanupOld(supabase, userId, prefix, name);
    revalidatePath("/", "layout");
  }

  return { url };
}

export async function removeProfileImage(kind: string): Promise<ImageRemoveResult> {
  const { supabase, userId } = await requireSession();
  const { d } = await getDictionary();
  const prefix = kindPrefix(kind);
  if (!prefix) return { error: d.images.failed };

  if (prefix === "avatar") {
    const { error } = await supabase
      .from("profiles")
      .update({ avatar_url: "", updated_at: new Date().toISOString() })
      .eq("id", userId);
    if (error) return { error: d.images.failed };
    await cleanupOld(supabase, userId, prefix);
    revalidatePath("/", "layout");
  }

  return {};
}
