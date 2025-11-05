import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function sanitizeHeaders(input: Record<string, string>): HeadersInit {
  const headers = new Headers();
  const forbidden = new Set(["host"]);
  for (const [k, v] of Object.entries(input || {})) {
    const key = k.toLowerCase();
    if (forbidden.has(key)) continue;
    headers.set(k, String(v));
  }
  return headers;
}

function truncate(input: string, max = 1000): string {
  if (input.length <= max) return input;
  return input.slice(0, max) + `\n...[truncated ${input.length - max} chars]`;
}

export async function POST(req: NextRequest) {
  try {
    const { url, method, headers, body } = await req.json();

    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
      return NextResponse.json({ ok: false, error: "Invalid URL" }, { status: 400 });
    }
    const allowed = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
    const m = String(method || "GET").toUpperCase();
    if (!allowed.has(m)) {
      return NextResponse.json({ ok: false, error: "Method not allowed" }, { status: 400 });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(url, {
        method: m,
        headers: sanitizeHeaders(headers || {}),
        body: m === "GET" || m === "HEAD" ? undefined : (typeof body === "string" ? body : JSON.stringify(body)),
        signal: controller.signal,
        // Do not send cookies/credentials across domains
        cache: "no-store",
      });
      const contentType = res.headers.get("content-type") || "";
      const text = truncate(await res.text());
      clearTimeout(timeout);
      return NextResponse.json({
        ok: res.ok,
        status: res.status,
        statusText: res.statusText,
        contentType,
        headers: Array.from(res.headers.entries()).slice(0, 30),
        bodySnippet: text,
      }, { status: 200 });
    } finally {
      clearTimeout(timeout);
    }
  } catch (err: any) {
    const msg = String(err?.message || err || "Unknown error");
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
