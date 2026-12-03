"use client";

import { useState } from "react";
type Recipient = { id: string; email: string; vinShared: boolean };

export function RegistryVinControls({ carId, dark = false }: { carId: string; dark?: boolean }) {
  const [open, setOpen] = useState(false);
  const [hasVin, setHasVin] = useState(false);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const url = `/api/registry/${carId}/share/vin`;

  async function load() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(url, { cache: "no-store" });
      const payload = await response.json() as { hasVin?: boolean; recipients?: Recipient[]; error?: string };
      if (!response.ok) throw new Error(payload.error || "VIN sharing settings unavailable.");
      setHasVin(Boolean(payload.hasVin));
      setRecipients(payload.recipients || []);
      setOpen(true);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Couldn’t load VIN sharing."); }
    finally { setBusy(false); }
  }

  async function save(recipient: Recipient) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shareId: recipient.id, allow: !recipient.vinShared }) });
      const payload = await response.json() as { saved?: boolean; vinShared?: boolean; error?: string };
      if (!response.ok || !payload.saved) throw new Error(payload.error || "VIN sharing setting was not saved.");
      setRecipients(old => old.map(row => row.id === recipient.id ? { ...row, vinShared: Boolean(payload.vinShared) } : row));
      setMessage(payload.vinShared ? "VIN is now visible on this recipient’s private link." : "VIN is now hidden on this recipient’s private link.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Couldn’t save VIN sharing."); }
    finally { setBusy(false); }
  }

  return <section aria-label="VIN sharing" className={`w-full rounded-xl border p-4 ${dark ? "mt-3 border-white/15" : "border-black/15 bg-white"}`}>
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="min-h-10 rounded-lg bg-[#171918] px-4 text-sm font-semibold text-white ring-1 ring-white/30 disabled:opacity-65" disabled={busy} onClick={() => { if (open) setOpen(false); else void load(); }}>{open ? "Close VIN sharing" : "Manage VIN sharing"}</button>
      {open && <button type="button" disabled={busy} className="min-h-10 text-sm underline" onClick={() => void load()}>Refresh interested recipients</button>}
    </div>
    {open && <div className="mt-3">
      <p className="text-sm">Only recipients who confirmed interest are listed. The setting applies to one private link.</p>
      {!hasVin && <p className="mt-2 text-sm">No VIN is on file for this car.</p>}
      {!recipients.length && <p className="mt-3 text-sm">No recipients have confirmed interest yet.</p>}
      {recipients.map(recipient => <div key={recipient.id} className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="break-all text-sm">{recipient.email}</span>
        <button type="button" disabled={busy || (!hasVin && !recipient.vinShared)} className="min-h-10 rounded-lg border border-current px-3 text-sm font-semibold disabled:opacity-60" onClick={() => void save(recipient)}>{recipient.vinShared ? "Hide VIN" : "Share VIN"}<span className="sr-only"> for {recipient.email}</span></button>
      </div>)}
    </div>}
    {message && <p className="mt-2 text-sm" role="status">{message}</p>}
  </section>;
}
