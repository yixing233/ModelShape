import { randomBytes } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { extname, isAbsolute, join, relative, resolve } from "node:path";

const mediaTypes: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

function pageOrigins(url: URL, host: string): string {
  const allowed = new Set(["http://" + host]);
  const proxy = url.searchParams.get("uiOrigin");
  if (proxy) {
    const parsed = new URL(proxy);
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.hostname.includes("*") ||
      parsed.origin !== proxy
    )
      throw new Error("Invalid UI origin.");
    allowed.add(proxy);
  }
  return [...allowed].join(" ");
}

export async function interfaceResponse(
  request: Request,
  directory: string,
  token: string,
): Promise<Response> {
  if (!["GET", "HEAD"].includes(request.method))
    return new Response("Method not allowed", { status: 405 });
  const url = new URL(request.url);
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const origins = pageOrigins(url, request.headers.get("host")!);
    const nonce = randomBytes(16).toString("base64");
    let html: string;
    try {
      html = await readFile(join(directory, "index.html"), "utf8");
    } catch {
      html =
        "<!doctype html><head><title>Build required</title></head><p>Run bun run build to create the Fingerprint interface.</p>";
    }
    const settings = JSON.stringify({
      token,
      initialProvider: url.searchParams.get("provider") || "",
      theme: url.searchParams.get("theme") || "",
      lang: url.searchParams.get("lang") || "",
    }).replaceAll("<", "\u003c");
    html = html.replace(
      "</head>",
      '<script nonce="' +
        nonce +
        '">window.__FINGERPRINT__=' +
        settings +
        "</script></head>",
    );
    const sources = "'self' " + origins;
    const policy = [
      "default-src " + sources,
      "connect-src " + sources,
      "script-src " + sources + " 'nonce-" + nonce + "'",
      "style-src " + sources + " 'unsafe-inline'",
      "img-src " + sources + " data:",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
    ].join("; ");
    return new Response(html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
        "x-content-type-options": "nosniff",
        "content-security-policy": policy,
      },
    });
  }
  const decoded = decodeURIComponent(url.pathname);
  const root = resolve(directory);
  const candidate = resolve(root, "." + decoded);
  const child = relative(root, candidate);
  if (
    !child ||
    child.startsWith("..") ||
    isAbsolute(child) ||
    decoded.includes("..")
  )
    return new Response("Not found", { status: 404 });
  const info = await stat(candidate).catch(() => undefined);
  if (!info?.isFile()) return new Response("Not found", { status: 404 });
  return new Response(Bun.file(candidate), {
    headers: {
      "content-type":
        mediaTypes[extname(candidate)] || "application/octet-stream",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
    },
  });
}
