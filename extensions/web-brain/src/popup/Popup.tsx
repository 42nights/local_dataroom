"use client";

import { useState, useEffect, useCallback } from "react";
import type { Settings } from "../shared/types";
import { Search } from "./Search";
import { Chat } from "./Chat";
import { SettingsPanel } from "./Settings";

type Tab = "search" | "chat" | "settings";

const css = {
  root: {
    display: "flex",
    flexDirection: "column" as const,
    width: "380px",
    minHeight: "520px",
    background: "#0c0a0b",
    color: "#e8e3e0",
    fontFamily: '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif',
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "12px 16px 0",
    borderBottom: "1px solid #1e1a1b",
    paddingBottom: "8px",
  },
  brand: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  brandIcon: {
    width: "22px",
    height: "22px",
    background: "linear-gradient(135deg, #ff6b5e 0%, #ff9b5e 100%)",
    borderRadius: "6px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "12px",
    fontWeight: 700,
    color: "#fff",
    flexShrink: 0,
  },
  brandName: {
    fontWeight: 700,
    fontSize: "14px",
    color: "#e8e3e0",
    letterSpacing: "-0.01em",
  },
  controls: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  toggleBtn: (active: boolean, color: string) => ({
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "3px 8px",
    borderRadius: "999px",
    border: `1px solid ${active ? color : "#2a2426"}`,
    background: active ? `${color}18` : "transparent",
    color: active ? color : "#6e6068",
    fontSize: "11px",
    fontWeight: 600,
    cursor: "pointer",
    letterSpacing: "0.02em",
    transition: "all 0.15s",
    outline: "none",
  }),
  dot: (active: boolean, color: string) => ({
    width: "5px",
    height: "5px",
    borderRadius: "50%",
    background: active ? color : "#6e6068",
  }),
  tabs: {
    display: "flex",
    borderBottom: "1px solid #1e1a1b",
    padding: "0 16px",
  },
  tab: (active: boolean) => ({
    padding: "8px 12px",
    fontSize: "12px",
    fontWeight: active ? 600 : 400,
    color: active ? "#ff6b5e" : "#6e6068",
    cursor: "pointer",
    background: "none",
    border: "none",
    borderBottom: active ? "2px solid #ff6b5e" : "2px solid transparent",
    letterSpacing: "0.02em",
    transition: "color 0.15s",
    outline: "none",
  } as React.CSSProperties),
  body: {
    flex: 1,
    overflow: "hidden",
    display: "flex",
    flexDirection: "column" as const,
  },
  queueBadge: {
    background: "#2a2426",
    color: "#9e8e8a",
    fontSize: "10px",
    padding: "1px 5px",
    borderRadius: "999px",
    marginLeft: "4px",
  },
};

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

export function Popup() {
  const [tab, setTab] = useState<Tab>("search");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [queueCount, setQueueCount] = useState(0);

  const loadSettings = useCallback(async () => {
    const res = await sendBgMessage<Settings>({ type: "GET_SETTINGS" });
    if (res.ok) setSettings(res.data);
  }, []);

  useEffect(() => {
    loadSettings();
    // Poll queue count
    const tick = async () => {
      const res = await sendBgMessage<number>({ type: "GET_QUEUE_COUNT" });
      if (res.ok) setQueueCount(res.data);
    };
    tick();
    const interval = setInterval(tick, 5000);
    return () => clearInterval(interval);
  }, [loadSettings]);

  async function togglePaused() {
    if (!settings) return;
    const next = !settings.paused;
    await sendBgMessage({ type: "SET_SETTINGS", partial: { paused: next } });
    setSettings({ ...settings, paused: next });
  }

  async function toggleMode() {
    if (!settings) return;
    const next = settings.mode === "cloud" ? "local" : "cloud";
    await sendBgMessage({ type: "SET_SETTINGS", partial: { mode: next } });
    setSettings({ ...settings, mode: next });
  }

  const paused = settings?.paused ?? false;
  const isLocal = settings?.mode === "local";

  return (
    <div style={css.root}>
      <header style={css.header}>
        <div style={css.brand}>
          <div style={css.brandIcon}>W</div>
          <span style={css.brandName}>Web Brain</span>
          {queueCount > 0 && (
            <span style={css.queueBadge}>{queueCount} queued</span>
          )}
        </div>
        <div style={css.controls}>
          <button
            style={css.toggleBtn(!isLocal, "#5eb4ff")}
            onClick={toggleMode}
            title={isLocal ? "Switch to Cloud mode" : "Switch to Local mode"}
            aria-pressed={isLocal}
          >
            <span style={css.dot(isLocal, "#5eb4ff")} />
            {isLocal ? "local" : "cloud"}
          </button>
          <button
            style={css.toggleBtn(paused, "#ff6b5e")}
            onClick={togglePaused}
            title={paused ? "Resume capture" : "Pause capture"}
            aria-pressed={paused}
          >
            <span style={css.dot(paused, "#ff6b5e")} />
            {paused ? "paused" : "live"}
          </button>
        </div>
      </header>

      <nav style={css.tabs} role="tablist">
        {(["search", "chat", "settings"] as Tab[]).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            style={css.tab(tab === t)}
            onClick={() => setTab(t)}
          >
            {t === "search" ? "Search" : t === "chat" ? "Chat" : "Settings"}
          </button>
        ))}
      </nav>

      <div style={css.body}>
        {tab === "search" && <Search />}
        {tab === "chat" && <Chat />}
        {tab === "settings" && (
          <SettingsPanel settings={settings} onSave={loadSettings} />
        )}
      </div>
    </div>
  );
}
