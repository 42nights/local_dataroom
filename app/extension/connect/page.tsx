"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function ExtensionConnectPage() {
  const [code, setCode] = useState("");
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<string | null>(null);

  async function mint(): Promise<boolean> {
    const res = await fetch("/api/extension/connect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceLabel: navigator.userAgent.slice(0, 80) }),
    });
    if (res.status === 401) {
      setNeedsPasscode(true);
      return false;
    }
    if (!res.ok) {
      const b = await res.json().catch(() => ({}));
      throw new Error(b.error ?? "Failed to mint token");
    }
    const { token } = (await res.json()) as { token: string };
    setToken(token);
    return true;
  }

  async function onGenerate() {
    setBusy(true);
    try {
      await mint();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onUnlockThenMint(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const unlock = await fetch("/api/unlock", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!unlock.ok) throw new Error("Wrong passcode");
      await mint();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-6">
      <div className="max-w-md w-full">
        <div className="text-center">
          <div className="font-serif text-3xl tracking-tight">
            Web<span className="text-primary"> Brain</span>
          </div>
          <div className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground mt-1">
            Connect your extension
          </div>
        </div>

        {token ? (
          <div className="mt-10">
            <p className="text-sm text-muted-foreground">
              Copy this token and paste it into the Web Brain extension&rsquo;s
              Settings tab. It is shown only once.
            </p>
            <div className="mt-4 rounded-md border border-border bg-muted/40 p-3 font-mono text-xs break-all">
              {token}
            </div>
            <Button
              variant="primary"
              className="w-full mt-3"
              onClick={() => {
                navigator.clipboard.writeText(token);
                toast.success("Token copied");
              }}
            >
              Copy token
            </Button>
            <p className="text-[11px] text-muted-foreground mt-3">
              Lost it? Reload this page to mint a new one. Old tokens keep working
              until revoked.
            </p>
          </div>
        ) : needsPasscode ? (
          <form onSubmit={onUnlockThenMint} className="mt-10">
            <p className="text-sm text-muted-foreground mb-3">
              Enter the data room passcode to authorize this device.
            </p>
            <Input
              type="password"
              placeholder="Passcode"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoFocus
              required
            />
            <Button
              type="submit"
              variant="primary"
              className="w-full mt-3"
              disabled={busy || !code}
            >
              {busy ? "Connecting…" : "Connect"}
            </Button>
          </form>
        ) : (
          <div className="mt-10 text-center">
            <Button variant="primary" onClick={onGenerate} disabled={busy}>
              {busy ? "Generating…" : "Generate extension token"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
