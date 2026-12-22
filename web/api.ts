export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

declare global {
  interface Window {
    __FINGERPRINT__?: {
      token?: string;
      initialProvider?: string;
      theme?: string;
      lang?: string;
    };
  }
}

const apiUrl = (path: string) =>
  new URL(path.replace(/^\//, ""), document.baseURI).toString();

const apiToken = () => window.__FINGERPRINT__?.token;

// A replacement service carries a fresh page token. Reload once to pick it
// up; after that reload, a token that is still refused becomes an error.
let tokenAccepted = false;
let refreshStarted = false;

function reloadForToken(): boolean {
  if (refreshStarted) return true;
  const url = new URL(location.href);
  if (url.searchParams.has("reauth") && !tokenAccepted) return false;
  url.searchParams.set("reauth", String(Date.now()));
  refreshStarted = true;
  location.replace(url.href);
  return true;
}

export async function apiRequest(
  path: string,
  init?: RequestInit,
): Promise<Response | null> {
  const headers = new Headers(init?.headers);
  const token = apiToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init?.body) headers.set("content-type", "application/json");
  const response = await fetch(apiUrl(path), { ...init, headers });
  if (response.status === 401 && reloadForToken()) return null;
  if (response.ok) tokenAccepted = true;
  return response;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiRequest(path, init);
  if (!response) return new Promise<T>(() => {});
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new HttpError(
      data?.error || `${response.status} ${response.statusText}`,
      response.status,
    );
  }
  return response.json();
}

export async function exportJob(id: string): Promise<Blob | null> {
  const response = await apiRequest(
    `api/jobs/${encodeURIComponent(id)}/export`,
  );
  if (!response) return null;
  if (!response.ok) throw new HttpError("Export failed", response.status);
  return response.blob();
}
