import type { Job } from "../src/types";
import { apiRequest } from "./api";
import { terminal } from "./text";

export function splitSseBlock(buffer: string) {
  const match = /\r?\n\r?\n/.exec(buffer);
  if (!match || match.index === undefined) return null;
  return {
    block: buffer.slice(0, match.index),
    rest: buffer.slice(match.index + match[0].length),
  };
}

export function parseSseData(block: string): string | null {
  const lines = block.split(/\r?\n/);
  const data: string[] = [];
  for (const line of lines) {
    if (!line.startsWith("data:")) continue;
    const value = line.slice(5);
    data.push(value.startsWith(" ") ? value.slice(1) : value);
  }
  return data.length ? data.join("\n") : null;
}

function wait(ms: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

type WatchJobEventsOptions = {
  jobId: string;
  signal: AbortSignal;
  onUpdate: (job: Job) => void;
  onError: (error: unknown) => void;
  retryDelayMs?: number;
};

export async function watchJobEvents({
  jobId,
  signal,
  onUpdate,
  onError,
  retryDelayMs = 1500,
}: WatchJobEventsOptions) {
  while (!signal.aborted) {
    let completed = false;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const response = await apiRequest(
        `api/jobs/${encodeURIComponent(jobId)}/events`,
        { signal },
      );
      if (!response) return;
      if (!response.ok || !response.body) {
        throw new Error(`Progress connection: HTTP ${response.status}`);
      }
      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (!signal.aborted) {
        const part = await reader.read();
        if (part.done) break;
        buffer += decoder.decode(part.value, { stream: true });
        let event = splitSseBlock(buffer);
        while (event) {
          buffer = event.rest;
          const data = parseSseData(event.block);
          if (data) {
            const next = JSON.parse(data) as Job;
            onUpdate(next);
            if (terminal(next.state)) {
              completed = true;
              break;
            }
          }
          event = splitSseBlock(buffer);
        }
        if (completed) break;
      }
    } catch (error) {
      if (!signal.aborted) onError(error);
    } finally {
      if (reader) await reader.cancel().catch(() => {});
    }
    if (completed || signal.aborted) return;
    await wait(retryDelayMs, signal);
  }
}
