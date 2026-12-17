"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { newJoinToken } from "@/lib/participant";
import { createUserClient } from "@/lib/supabase/server";

export async function createSession(formData: FormData) {
  const supabase = await createUserClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login");

  const nickname = String(formData.get("nickname") ?? "").trim().slice(0, 40) || null;
  const { error } = await supabase.from("therapy_sessions").insert({
    therapist_id: auth.user.id,
    child_nickname: nickname,
    join_token: newJoinToken(),
  });
  if (error) {
    console.error("createSession failed", error);
    redirect(`/dashboard?error=${encodeURIComponent(error.code || "unknown")}`);
  }
  revalidatePath("/dashboard");
  redirect("/dashboard");
}

export async function deleteSession(formData: FormData) {
  const supabase = await createUserClient();
  // RLS makes sure a therapist can only delete their own sessions.
  await supabase.from("therapy_sessions").delete().eq("id", String(formData.get("id")));
  revalidatePath("/dashboard");
}

export async function signOut() {
  const supabase = await createUserClient();
  await supabase.auth.signOut();
  redirect("/");
}
