"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { Automation, ExecutionLog, HttpAction, Trigger } from "@/lib/types";
import { loadAutomations, saveAutomations, loadLogs, saveLogs } from "@/lib/storage";

function generateId(prefix = "id"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function headersTextToObject(text: string): Record<string, string> {
  const headers: Record<string, string> = {};
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .forEach((line) => {
      const idx = line.indexOf(":");
      if (idx > 0) {
        const key = line.slice(0, idx).trim();
        const value = line.slice(idx + 1).trim();
        if (key) headers[key] = value;
      }
    });
  return headers;
}

function renderTemplate(input: string | undefined, vars: Record<string, string>): string | undefined {
  if (!input) return input;
  return input.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k) => (k in vars ? vars[k] : _m));
}

async function executeHttpAction(action: HttpAction) {
  const vars = {
    timestamp: String(Date.now()),
    isoTimestamp: new Date().toISOString(),
  };
  const url = renderTemplate(action.url, vars)!;
  const body = renderTemplate(action.bodyTemplate, vars);
  const headers = headersTextToObject(action.headersText || "");

  const started = performance.now();
  const res = await fetch("/api/proxy", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, method: action.method, headers, body }),
  });
  const json = await res.json();
  const durationMs = Math.max(0, Math.round(performance.now() - started));
  return { json, durationMs, ok: res.ok };
}

function nextRunFromNow(minutes: number): number {
  const now = Date.now();
  return now + Math.max(1, Math.floor(minutes * 60 * 1000));
}

export function AutomationApp() {
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [logs, setLogs] = useState<ExecutionLog[]>([]);
  const [editing, setEditing] = useState<Automation | null>(null);
  const [isRunningId, setIsRunningId] = useState<string | null>(null);

  // Load from localStorage on mount
  useEffect(() => {
    const loaded = loadAutomations<Automation>();
    const seeded = loaded.length
      ? loaded
      : [
          {
            id: generateId("auto"),
            name: "Get a GitHub Zen quote",
            trigger: { type: "manual" as const },
            action: {
              type: "http" as const,
              url: "https://api.github.com/zen",
              method: 'GET' as HttpAction["method"],
              headersText: "Accept: text/plain",
            },
            enabled: true,
          },
        ];
    setAutomations(seeded);
    saveAutomations(seeded);

    const loadedLogs = loadLogs<ExecutionLog>();
    setLogs(loadedLogs);
  }, []);

  // Persist on changes
  useEffect(() => {
    saveAutomations(automations);
  }, [automations]);
  useEffect(() => {
    saveLogs(logs);
  }, [logs]);

  // Scheduler tick (every 5 seconds)
  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      const updated = automations.map((a) => {
        if (!a.enabled || a.trigger.type !== "interval") return a;
        if (!a.nextRunAt) {
          return { ...a, nextRunAt: nextRunFromNow(a.trigger.intervalMinutes) };
        }
        if (a.nextRunAt <= now && !isRunningId) {
          runAutomation(a);
          return { ...a, nextRunAt: nextRunFromNow(a.trigger.intervalMinutes) };
        }
        return a;
      });
      if (JSON.stringify(updated) !== JSON.stringify(automations)) {
        setAutomations(updated);
      }
    };
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [automations, isRunningId]);

  async function runAutomation(a: Automation) {
    try {
      setIsRunningId(a.id);
      const { json, durationMs } = await executeHttpAction(a.action);
      const newLog: ExecutionLog = {
        id: generateId("log"),
        automationId: a.id,
        automationName: a.name,
        timestamp: Date.now(),
        durationMs,
        ok: json.ok,
        status: json.status,
        statusText: json.statusText,
        responseSnippet: json.bodySnippet || "",
      };
      setLogs((prev) => [newLog, ...prev].slice(0, 400));
      setAutomations((prev) => prev.map((x) => (x.id === a.id ? { ...x, lastRunAt: Date.now() } : x)));
    } catch (err: any) {
      const newLog: ExecutionLog = {
        id: generateId("log"),
        automationId: a.id,
        automationName: a.name,
        timestamp: Date.now(),
        durationMs: 0,
        ok: false,
        status: 0,
        statusText: String(err?.message || err),
        responseSnippet: "",
      };
      setLogs((prev) => [newLog, ...prev].slice(0, 400));
    } finally {
      setIsRunningId(null);
    }
  }

  function toggleEnabled(a: Automation) {
    setAutomations((prev) => prev.map((x) => (x.id === a.id ? { ...x, enabled: !x.enabled } : x)));
  }

  function removeAutomation(a: Automation) {
    setAutomations((prev) => prev.filter((x) => x.id !== a.id));
  }

  function onSaveAutomation(a: Automation) {
    setAutomations((prev) => {
      const idx = prev.findIndex((x) => x.id === a.id);
      if (idx === -1) return [a, ...prev];
      const copy = [...prev];
      copy[idx] = a;
      return copy;
    });
    setEditing(null);
  }

  return (
    <div className="container">
      <div className="header">
        <div>
          <div className="brand">Automation Builder</div>
          <div className="subtle">Create simple HTTP automations. No login. Stored locally.</div>
        </div>
        <div>
          <button className="btn" onClick={() => setEditing(createEmptyAutomation())}>New automation</button>
        </div>
      </div>

      {editing && (
        <div className="card" style={{ marginBottom: 16 }}>
          <AutomationEditor
            value={editing}
            onCancel={() => setEditing(null)}
            onSave={onSaveAutomation}
          />
        </div>
      )}

      <div className="grid">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Automations</h3>
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Trigger</th>
                <th className="small">Last run</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {automations.map((a) => (
                <tr key={a.id}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span className="badge" title={a.enabled ? "Enabled" : "Disabled"}>
                        <span style={{ width: 8, height: 8, borderRadius: 9999, background: a.enabled ? "#10b981" : "#9ca3af" }} />
                        {a.enabled ? "On" : "Off"}
                      </span>
                      <strong>{a.name}</strong>
                    </div>
                  </td>
                  <td className="small">
                    {a.trigger.type === "manual" ? (
                      <span>Manual</span>
                    ) : (
                      <span>Every {a.trigger.intervalMinutes} min</span>
                    )}
                  </td>
                  <td className="small">
                    {a.lastRunAt ? new Date(a.lastRunAt).toLocaleString() : "?"}
                  </td>
                  <td style={{ display: "flex", gap: 8 }}>
                    <button className="btn secondary" onClick={() => toggleEnabled(a)}>
                      {a.enabled ? "Disable" : "Enable"}
                    </button>
                    <button className="btn" disabled={isRunningId === a.id} onClick={() => runAutomation(a)}>
                      {isRunningId === a.id ? "Running..." : "Run now"}
                    </button>
                    <button className="btn ghost" onClick={() => setEditing(a)}>Edit</button>
                    <button className="btn danger" onClick={() => removeAutomation(a)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Activity</h3>
          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <button className="btn secondary" onClick={() => setLogs([])}>Clear</button>
          </div>
          <div className="log">
            {logs.length === 0 ? (
              <div className="subtle">No activity yet. Run an automation to see logs.</div>
            ) : (
              logs.map((l) => (
                <div key={l.id} style={{ marginBottom: 12 }}>
                  <div>
                    <span className="kbd">{new Date(l.timestamp).toLocaleTimeString()}</span>{" "}
                    <strong>{l.automationName}</strong>{" "}
                    <span className={l.ok ? "status-ok" : "status-fail"}>
                      {l.ok ? "Success" : "Failed"} {l.status} {l.statusText} in {l.durationMs} ms
                    </span>
                  </div>
                  {l.responseSnippet && (
                    <div className="small" style={{ marginTop: 6, color: "#9CA3AF" }}>{l.responseSnippet}</div>
                  )}
                </div>
              ))
            )}
          </div>
          <div className="small footer">
            Tip: Use variables like <span className="kbd">{'{{timestamp}}'}</span> or <span className="kbd">{'{{isoTimestamp}}'}</span> in URL/body.
          </div>
        </div>
      </div>
    </div>
  );
}

function createEmptyAutomation(): Automation {
  return {
    id: generateId("auto"),
    name: "New automation",
    trigger: { type: "manual" },
    action: {
      type: "http",
      url: "https://postman-echo.com/post",
      method: 'POST' as HttpAction["method"],
      headersText: "Content-Type: application/json",
      bodyTemplate: '{"hello":"world","ts":"{{isoTimestamp}}"}',
    },
    enabled: true,
  };
}

function AutomationEditor({ value, onSave, onCancel }: { value: Automation; onSave: (a: Automation) => void; onCancel: () => void }) {
  const [name, setName] = useState(value.name);
  const [trigger, setTrigger] = useState<Trigger>(value.trigger);
  const [url, setUrl] = useState(value.action.url);
  const [method, setMethod] = useState<HttpAction["method"]>(value.action.method);
  const [headersText, setHeadersText] = useState(value.action.headersText || "");
  const [bodyTemplate, setBodyTemplate] = useState(value.action.bodyTemplate || "");

  function save() {
    const updated: Automation = {
      ...value,
      name,
      trigger,
      action: { type: "http", url, method, headersText, bodyTemplate },
    };
    onSave(updated);
  }

  return (
    <div>
      <div className="row" style={{ marginBottom: 12 }}>
        <div>
          <label className="label">Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="My automation" />
        </div>
        <div>
          <label className="label">Trigger</label>
          <select
            className="input"
            value={trigger.type === "manual" ? "manual" : `interval:${(trigger as any).intervalMinutes}`}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "manual") setTrigger({ type: "manual" });
              else if (v.startsWith("interval:")) {
                const mins = parseInt(v.split(":")[1] || "5", 10) || 5;
                setTrigger({ type: "interval", intervalMinutes: Math.max(1, mins) });
              }
            }}
          >
            <option value="manual">Manual</option>
            <option value="interval:5">Every 5 minutes</option>
            <option value="interval:15">Every 15 minutes</option>
            <option value="interval:60">Every 60 minutes</option>
          </select>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 12 }}>
        <div>
          <label className="label">Method</label>
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value as any)}>
            <option>GET</option>
            <option>POST</option>
            <option>PUT</option>
            <option>PATCH</option>
            <option>DELETE</option>
          </select>
        </div>
        <div>
          <label className="label">URL</label>
          <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/webhook" />
        </div>
      </div>

      <div className="row" style={{ marginBottom: 12 }}>
        <div>
          <label className="label">Headers (Key: value per line)</label>
          <textarea rows={4} className="input" value={headersText} onChange={(e) => setHeadersText(e.target.value)} placeholder={"Content-Type: application/json"} />
        </div>
        <div>
          <label className="label">Body (optional)</label>
          <textarea rows={4} className="input" value={bodyTemplate} onChange={(e) => setBodyTemplate(e.target.value)} placeholder='{"hello":"world","ts":"{{isoTimestamp}}"}' />
        </div>
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn" onClick={save}>Save</button>
        <button className="btn secondary" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
