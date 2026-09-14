"use client";

import { useState } from "react";
import { LoaderCircle, Trash2 } from "lucide-react";

export function DeleteAccountButton() {
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function deleteAccount() {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/account", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmation }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Account deletion failed.");
      localStorage.removeItem("tablechoice-guest-events-v1");
      window.location.assign("/");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Account deletion failed.");
      setLoading(false);
    }
  }

  if (!open) return <button className="delete-account-open" type="button" onClick={() => setOpen(true)}><Trash2 size={17} />Delete my account and events</button>;
  return <div className="delete-account-box"><h2>Delete everything permanently?</h2><p>This removes your organiser account, every event, guest response, dietary note and uploaded menu. It cannot be undone.</p><label htmlFor="delete-confirmation">Type <strong>DELETE</strong> to confirm</label><input id="delete-confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" /><div><button type="button" onClick={() => { setOpen(false); setConfirmation(""); setError(""); }}>Cancel</button><button className="danger-confirm" type="button" onClick={() => void deleteAccount()} disabled={confirmation !== "DELETE" || loading}>{loading ? <LoaderCircle className="spin" size={17} /> : <Trash2 size={17} />}Permanently delete</button></div>{error && <p className="delete-error" role="alert">{error}</p>}</div>;
}

