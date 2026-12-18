"use client";

import { useState } from "react";

export default function CopyLink({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(`${window.location.origin}/join/${token}`);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
      className="rounded-full border border-amber-600 px-4 py-1.5 text-sm text-amber-700 hover:bg-amber-50"
    >
      {copied ? "הקישור הועתק ✓" : "העתקת קישור למטופל/ת"}
    </button>
  );
}
