"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/session";
import { getDictionary } from "@/lib/i18n/server";

export type NameState = { error?: string; message?: string };
export type DeleteAccountState = { error?: string };

export async function updateName(_prev: NameState, formData: FormData): Promise<NameState> {
  const { d } = await getDictionary();
  const fullName = String(formData.get("fullName") ?? "").replace(/\s+/g, " ").trim();
  if (fullName.length < 2 || fullName.length > 80) return { error: d.account.nameTooShort };

  const { supabase, userId } = await requireSession();
  const { error } = await supabase
    .from("profiles")
    .update({ full_name: fullName, updated_at: new Date().toISOString() })
    .eq("id", userId);
  if (error) return { error: d.account.saveFailed };

  revalidatePath("/", "layout");
  return { message: d.account.savedMessage };
}

export async function deleteAccount(_prev: DeleteAccountState, formData: FormData): Promise<DeleteAccountState> {
  const { d } = await getDictionary();
  if (String(formData.get("confirmation") ?? "").trim() !== "DELETE") {
    return { error: d.account.typeDelete };
  }

  const { supabase, userId } = await requireSession();
  // Remove uploaded photos before the account row (and its cascade) disappears.
  const { data: files } = await supabase.storage.from("profile-images").list(userId);
  if (files?.length) {
    await supabase.storage
      .from("profile-images")
      .remove(files.map((file) => `${userId}/${file.name}`));
  }

  const { error } = await supabase.rpc("delete_my_account");
  if (error) return { error: d.account.deleteFailed };

  redirect("/login?deleted=1");
}
