import { useState, useEffect } from "react";
import type { Settings } from "../shared/types";
import { DEFAULT_SETTINGS } from "../shared/types";
import { isEngineReady } from "../webllm/local-compressor";

function sendBgMessage<T>(msg: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res: { ok: true; data: T } | { ok: false; error: string }) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message ?? "Unknown error" });
      } else {
        resolve(res);
      }
    });
  });
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  background: "#141011",
  border: "1px solid #2a2426",
  borderRadius: "8px",
  padding: "8px 12px",
  color: "#e8e3e0",
  fontSize: "13px",
  outline: "none",
};

const labelStyle: React.CSSProperties = {
  display: "block",
  color: "#9e8e8a",
  fontSize: "11px",
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  marginBottom: "5px",
};

const sectionStyle: React.CSSProperties = {
  marginBottom: "16px",
};

export function SettingsPanel({
  settings,
  onSave,
}: {
  settings: Settings | null;
  onSave: () => void;
}) {
  const [baseUrl, setBaseUrl] = useState(settings?.baseUrl ?? DEFAULT_SETTINGS.baseUrl);
  const [token, setToken] = useState("");
  const [denylistText, setDenylistText] = useState(
    (settings?.denylist ?? []).join("\n")
  );
  const [saved, setSaved] = useState(false);
  const [modelReady, setModelReady] = useState(false);

  useEffect(() => {
    if (settings) {
      setBaseUrl(settings.baseUrl);
      setDenylistText(settings.denylist.join("\n"));
    }
  }, [settings]);

  useEffect(() => {
    setModelReady(isEngineReady());
  }, []);

  function openConnect() {
    const url = `${baseUrl.replace(/\/$/, "")}/extension/connect`;
    chrome.tabs.create({ url });
  }

  async function pasteToken() {
    try {
      const text = await navigator.clipboard.readText();
      setToken(text.trim());
    } catch {
      // clipboard not available, user types it manually
    }
  }

  async function save() {
    const denylist = denylistText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    const partial: Partial<Settings> = { baseUrl, denylist };
    if (token) partial.token = token;

    await sendBgMessage({ type: "SET_SETTINGS", partial });
    setSaved(true);
    setToken("");
    onSave();
    setTimeout(() => setSaved(false), 2000);
  }

  const isLocal = settings?.mode === "local";

  return (
    <div style={{ padding: "14px 16px", overflowY: "auto", maxHeight: "460px" }}>
      {/* Backend URL */}
      <div style={sectionStyle}>
        <label htmlFor="wb-backend-url" style={labelStyle}>
          Backend URL
        </label>
        <input
          id="wb-backend-url"
          type="url"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          style={inputStyle}
          onFocus={(e) => { (e.target as HTMLInputElement).style.borderColor = "#ff6b5e"; }}
          onBlur={(e) => { (e.target as HTMLInputElement).style.borderColor = "#2a2426"; }}
        />
      </div>

      {/* Connect */}
      <div style={sectionStyle}>
        <p style={{ color: "#9e8e8a", fontSize: "11px", marginBottom: "8px" }}>
          1. Click <strong style={{ color: "#e8e3e0" }}>Connect</strong> — sign in on the page that opens.
          <br />
          2. Copy the token shown, then paste it below.
        </p>
        <div style={{ display: "flex", gap: "6px" }}>
          <button
            onClick={openConnect}
            style={{
              background: "#ff6b5e",
              border: "none",
              borderRadius: "8px",
              padding: "7px 14px",
              color: "#fff",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
              letterSpacing: "0.02em",
            }}
          >
            Connect
          </button>
        </div>
      </div>

      {/* Token paste */}
      <div style={sectionStyle}>
        <label htmlFor="wb-token" style={labelStyle}>
          Paste token
        </label>
        <div style={{ display: "flex", gap: "6px" }}>
          <input
            id="wb-token"
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Paste token here…"
            style={{ ...inputStyle, flex: 1 }}
            onFocus={(e) => { (e.target as HTMLInputElement).style.borderColor = "#ff6b5e"; }}
            onBlur={(e) => { (e.target as HTMLInputElement).style.borderColor = "#2a2426"; }}
          />
          <button
            onClick={pasteToken}
            title="Paste from clipboard"
            style={{
              background: "#1e1a1b",
              border: "1px solid #2a2426",
              borderRadius: "8px",
              padding: "7px 10px",
              color: "#9e8e8a",
              fontSize: "12px",
              cursor: "pointer",
            }}
          >
            ⌘V
          </button>
        </div>
        {settings?.token && !token && (
          <p style={{ color: "#4ade80", fontSize: "10px", marginTop: "4px" }}>
            Token connected
          </p>
        )}
      </div>

      {/* Denylist */}
      <div style={sectionStyle}>
        <label htmlFor="wb-denylist" style={labelStyle}>
          Capture denylist (one pattern per line)
        </label>
        <textarea
          id="wb-denylist"
          value={denylistText}
          onChange={(e) => setDenylistText(e.target.value)}
          rows={5}
          placeholder={"example.com\n*.internal.*"}
          style={{
            ...inputStyle,
            resize: "vertical",
            fontFamily: "ui-monospace, monospace",
            fontSize: "11px",
            lineHeight: 1.6,
          }}
          onFocus={(e) => { (e.target as HTMLTextAreaElement).style.borderColor = "#ff6b5e"; }}
          onBlur={(e) => { (e.target as HTMLTextAreaElement).style.borderColor = "#2a2426"; }}
        />
        <p style={{ color: "#6e6068", fontSize: "10px", marginTop: "4px" }}>
          Supports glob patterns (e.g. *.bank.*). Default banking/financial sites are always blocked.
        </p>
      </div>

      {/* Local model status */}
      {isLocal && (
        <div style={{
          background: "#141011",
          border: "1px solid #2a2426",
          borderRadius: "8px",
          padding: "10px 12px",
          marginBottom: "16px",
        }}>
          <div style={{ color: "#9e8e8a", fontSize: "11px", letterSpacing: "0.04em", textTransform: "uppercase", marginBottom: "4px" }}>
            Local model (Llama-3.2-1B)
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <span style={{
              width: "7px",
              height: "7px",
              borderRadius: "50%",
              background: modelReady ? "#4ade80" : "#ffb347",
              flexShrink: 0,
            }} />
            <span style={{ color: "#e8e3e0", fontSize: "12px" }}>
              {modelReady ? "Loaded and ready" : "Not yet loaded — will load on first capture"}
            </span>
          </div>
          {!("gpu" in navigator) && (
            <p style={{ color: "#ff6b5e", fontSize: "11px", marginTop: "6px" }}>
              WebGPU not available in this browser. Local mode will fall back to cloud.
            </p>
          )}
        </div>
      )}

      {/* Save */}
      <button
        onClick={save}
        style={{
          width: "100%",
          background: saved ? "#1e2e1e" : "#ff6b5e",
          border: saved ? "1px solid #4ade80" : "none",
          borderRadius: "8px",
          padding: "10px",
          color: saved ? "#4ade80" : "#fff",
          fontSize: "13px",
          fontWeight: 600,
          cursor: "pointer",
          letterSpacing: "0.02em",
          transition: "all 0.2s",
        }}
      >
        {saved ? "Saved" : "Save settings"}
      </button>
    </div>
  );
}
