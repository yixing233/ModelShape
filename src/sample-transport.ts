import { randomBytes, timingSafeEqual } from "node:crypto";
import { parseNumbers } from "../vendor/lmfpd-sdk/index.js";
import { accountHeader, decodeHeaderValue, Gateway } from "./gateway";
import { boundedText } from "./http";
import { normalizeChatStream } from "./sse";
import type { Job, Provenance, TargetResult } from "./types";

export function secretMatches(actual: string, expected: string): boolean {
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.byteLength === right.byteLength && timingSafeEqual(left, right);
}

type Ticket = {
  job: Job;
  target: TargetResult;
  sample: number;
  controller: AbortController;
  secret: string;
  claimed: boolean;
  settled: Promise<void>;
  resolve: () => void;
};

const failure = (message: string, status = 502) =>
  Response.json({ error: { message } }, { status });

async function upstreamFailure(
  response: Response,
  gateway: Gateway,
): Promise<string> {
  const limit = 64 * 1024;
  let truncated = Number(response.headers.get("content-length")) > limit;
  const chunks: Uint8Array[] = [];
  let length = 0;
  const reader = response.body?.getReader();
  if (reader) {
    try {
      while (length < limit) {
        const part = await reader.read();
        if (part.done) break;
        const remaining = limit - length;
        if (part.value.byteLength > remaining) truncated = true;
        const kept = part.value.subarray(0, remaining);
        chunks.push(kept);
        length += kept.byteLength;
        if (truncated || length === limit) {
          await reader.cancel().catch(() => {});
          break;
        }
      }
    } catch {
      /* Include partial error details when the response disconnects. */
    } finally {
      reader.releaseLock();
    }
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  const candidates = [text];
  for (const frame of text.split(/\r?\n\r?\n|\r\r/)) {
    const data = frame
      .split(/\r\n|\r|\n/)
      .filter((line) => line.startsWith("data:"));
    if (data.length)
      candidates.push(data.map((line) => line.slice(5).trimStart()).join("\n"));
  }
  const scalar = (value: unknown) =>
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
      ? String(value).trim()
      : "";
  let details: Record<string, unknown> | undefined;
  let parent: Record<string, unknown> | undefined;
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate);
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const nested =
        value.error && typeof value.error === "object" ? value.error : value;
      if (
        ["message", "type", "code", "param", "detail"].some(
          (key) => nested[key] != null,
        ) ||
        typeof value.error === "string"
      ) {
        details = nested;
        parent = value;
        break;
      }
    } catch {
      /* Try the next SSE payload. */
    }
  }
  const labels = truncated ? ["body truncated at 64 KiB"] : [];
  for (const key of ["type", "code", "param"]) {
    const value = scalar(details?.[key] ?? parent?.[key]);
    if (value) labels.push(key + "=" + value);
  }
  const messages: string[] = [];
  if (details) {
    const message = scalar(details.message ?? parent?.message ?? parent?.error);
    if (message) messages.push(message);
    const detail = details.detail ?? parent?.detail;
    const description =
      scalar(detail) ||
      (detail && typeof detail === "object" ? JSON.stringify(detail) : "");
    if (description && description !== message) messages.push(description);
  }
  if (!messages.length && text) messages.push(text.replace(/\s+/g, " "));
  return gateway.redact(
    "Magpie returned HTTP " +
      response.status +
      (labels.length ? " (" + labels.join(", ") + ")" : "") +
      (messages.length ? ": " + messages.join(" — ") : "."),
  );
}

class SamplePreview {
  private decoder = new TextDecoder();
  private buffered = "";
  private text = "";
  private bytes = 0;
  private published = 0;

  constructor(
    private ticket: Ticket,
    private began: number,
    private emit: (job: Job) => void,
  ) {}

  accept(chunk: Uint8Array) {
    this.bytes += chunk.byteLength;
    if (this.bytes > 2 * 1024 * 1024)
      throw new Error("Sample exceeded the 2 MiB response limit.");
    const sample = this.ticket.target.samples[this.ticket.sample];
    if (!sample) return;
    sample.state = "streaming";
    sample.first_byte_ms ??= Date.now() - this.began;
    this.buffered += this.decoder.decode(chunk, { stream: true });
    let newline: number;
    while ((newline = this.buffered.indexOf("\n")) >= 0) {
      const line = this.buffered.slice(0, newline).trim();
      this.buffered = this.buffered.slice(newline + 1);
      if (!line.startsWith("data:")) continue;
      try {
        const event = JSON.parse(line.slice(5));
        let delta: unknown;
        if (event.choices) delta = event.choices[0]?.delta?.content;
        else if (event.type === "response.output_text.delta")
          delta = event.delta;
        else if (event.type === "content_block_delta")
          delta = event.delta?.text;
        else if (Array.isArray(event.candidates?.[0]?.content?.parts)) {
          delta = event.candidates[0].content.parts
            .filter(
              (part: any) =>
                part?.thought !== true && typeof part?.text === "string",
            )
            .map((part: any) => part.text)
            .join("");
        }
        if (typeof delta === "string") this.text += delta;
      } catch {
        /* Non-JSON SSE frames carry no preview text. */
      }
    }
    if (this.text.length > 100_000 || this.buffered.length > 100_000)
      throw new Error("Sample text exceeded the response limit.");
    sample.raw_text = this.text;
    sample.count = parseNumbers(this.text).length;
    if (Date.now() - this.published > 150) {
      this.published = Date.now();
      this.emit(this.ticket.job);
    }
  }
}

/** SDK requests receive a single-use ticket, fixed to a job's model and API. */
export class SampleTransport {
  private tickets = new Map<string, Ticket>();
  private listener: ReturnType<typeof Bun.serve>;

  constructor(
    private gateway: Gateway,
    private emit: (job: Job) => void,
  ) {
    this.listener = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      idleTimeout: 0,
      fetch: (request) => this.handle(request),
    });
  }

  route(job: Job, controller: AbortController) {
    return {
      sampleEndpoint: (target: TargetResult, sample: number) => {
        const id = crypto.randomUUID();
        let resolve!: () => void;
        const settled = new Promise<void>((complete) => {
          resolve = complete;
        });
        const ticket: Ticket = {
          job,
          target,
          sample,
          controller,
          settled,
          resolve,
          secret: randomBytes(32).toString("hex"),
          claimed: false,
        };
        this.tickets.set(id, ticket);
        return {
          baseUrl:
            "http://127.0.0.1:" +
            this.listener.port +
            "/sample/" +
            id +
            (target.api === "gemini" ? "/v1beta" : "/v1"),
          apiKey: ticket.secret,
        };
      },
      afterSample: async (target: TargetResult, sample: number) => {
        const ticket = [...this.tickets.values()].find(
          (item) =>
            item.job === job &&
            item.target === target &&
            item.sample === sample,
        );
        if (ticket?.claimed)
          await Promise.race([ticket.settled, Bun.sleep(3500)]);
      },
    };
  }

  release(job: Job) {
    for (const [id, ticket] of this.tickets) {
      if (ticket.job !== job) continue;
      ticket.resolve();
      this.tickets.delete(id);
    }
  }

  stop() {
    this.listener.stop(true);
  }

  private async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (
      url.hostname !== "127.0.0.1" ||
      request.headers.get("host") !== url.host
    )
      return new Response("Forbidden", { status: 403 });
    const path = /^\/sample\/([\w-]+)(\/.*)$/.exec(url.pathname);
    const ticket = path ? this.tickets.get(path[1]) : undefined;
    if (
      !ticket ||
      request.method !== "POST" ||
      ticket.claimed ||
      ticket.controller.signal.aborted
    )
      return new Response("Unknown sample", { status: 404 });
    const key =
      request.headers.get("authorization")?.replace(/^Bearer /, "") ||
      request.headers.get("x-goog-api-key") ||
      request.headers.get("x-api-key") ||
      "";
    if (!secretMatches(key, ticket.secret))
      return new Response("Unauthorized", { status: 401 });
    ticket.claimed = true;
    const provenance: Provenance = {
      session: "fp-" + crypto.randomUUID(),
      requestedModel: ticket.target.target.model,
    };
    ticket.target.provenance[ticket.sample] = provenance;
    let completion: Promise<void> | undefined;
    const finish = () =>
      (completion ??= (async () => {
        try {
          await this.gateway.route(provenance);
          this.emit(ticket.job);
        } finally {
          ticket.resolve();
        }
      })());
    try {
      const payload = await boundedText(request, 16384);
      const model = ticket.target.target.model;
      const api = ticket.target.api;
      const data = JSON.parse(payload);
      const suffix =
        ticket.job.config.stream === false
          ? "generateContent"
          : "streamGenerateContent";
      const endpoint =
        api === "gemini"
          ? "/v1beta/models/" + model.replace(/^models\//, "") + ":" + suffix
          : "/v1/" +
            (
              {
                responses: "responses",
                chat_completions: "chat/completions",
                messages: "messages",
              } as const
            )[api];
      if (path![2] !== endpoint || (api !== "gemini" && data.model !== model))
        throw new Error("Sample model or protocol does not match its job.");
      const query =
        api === "gemini" && ticket.job.config.stream !== false
          ? "?alt=sse"
          : "";
      if (api === "gemini" && url.search !== query)
        throw new Error("Gemini streaming requests must use ?alt=sse.");
      const headers = this.gateway.headers(
        {
          "X-Magpie-Session": provenance.session,
          ...(ticket.target.target.account
            ? {
                "X-Magpie-Account": accountHeader(ticket.target.target.account),
              }
            : {}),
        },
        ticket.job.config.agent ?? "default",
      );
      for (const name of ["accept", "anthropic-version", "anthropic-beta"]) {
        const value = request.headers.get(name);
        if (value) headers[name] = value;
      }
      const began = Date.now();
      const response = await fetch(this.gateway.url + endpoint + query, {
        method: "POST",
        headers,
        body: payload,
        signal: ticket.controller.signal,
        redirect: "error",
        timeout: false,
      });
      provenance.provider = decodeHeaderValue(
        response.headers.get("X-Magpie-Provider"),
      );
      provenance.model = decodeHeaderValue(
        response.headers.get("X-Magpie-Model"),
      );
      provenance.mismatch = Boolean(
        (provenance.provider && provenance.provider !== model.split("/")[0]) ||
        (provenance.model && provenance.model !== model),
      );
      if (!response.ok || !response.body) {
        const message = await upstreamFailure(response, this.gateway);
        await finish();
        return failure(message, response.ok ? 502 : response.status);
      }
      const body =
        api === "chat_completions" &&
        response.headers.get("content-type")?.includes("text/event-stream")
          ? normalizeChatStream(response.body, () => {
              provenance.streamNormalization = "chat-done-after-stop";
            })
          : response.body;
      const reader = body.getReader();
      const preview = new SamplePreview(ticket, began, this.emit);
      const stream = new ReadableStream<Uint8Array>({
        pull: async (output) => {
          try {
            const part = await reader.read();
            if (part.done) {
              await finish();
              output.close();
              return;
            }
            preview.accept(part.value);
            output.enqueue(part.value);
          } catch (error) {
            await reader.cancel().catch(() => {});
            await finish();
            output.error(error);
          }
        },
        cancel: async () => {
          await reader.cancel().catch(() => {});
          await finish();
        },
      });
      return new Response(stream, {
        headers: {
          "content-type":
            response.headers.get("content-type") || "text/event-stream",
          "cache-control": "no-store",
        },
      });
    } catch (error) {
      await finish();
      return failure(
        ticket.controller.signal.aborted
          ? "Detection cancelled or deadline exceeded."
          : this.gateway.redact(error),
      );
    }
  }
}
