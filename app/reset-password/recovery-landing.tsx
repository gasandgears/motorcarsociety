"use client";

import { useEffect } from "react";
import { invalidRecoveryPath } from "@/lib/password-recovery";

export default function RecoveryLanding() {
  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    // Old implicit links can carry bearer credentials in the hash. Never attach
    // those to a query or change the password of an existing unrelated session.
    if (fragment.get("type") === "recovery" || fragment.get("error_code") === "otp_expired") {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      window.location.replace(invalidRecoveryPath);
    }
  }, []);
  return null;
}
