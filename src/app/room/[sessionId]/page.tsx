import { notFound } from "next/navigation";
import Room from "@/components/Room";
import { createUserClient } from "@/lib/supabase/server";

// Therapist's view of a session. The proxy already requires a login;
// RLS makes sure the session belongs to this therapist.
export default async function TherapistRoom({ params }: PageProps<"/room/[sessionId]">) {
  const { sessionId } = await params;
  const supabase = await createUserClient();
  const { data } = await supabase
    .from("therapy_sessions")
    .select("id, child_nickname")
    .eq("id", sessionId)
    .maybeSingle();
  if (!data) notFound();

  return (
    <Room
      sessionId={data.id}
      names={{ therapist: "המטפל/ת", child: data.child_nickname || "מטופל/ת" }}
    />
  );
}
