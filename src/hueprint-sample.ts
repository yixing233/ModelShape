import { buildRequest, parseNumbers, type DetectConfig, type Sample } from "../vendor/lmfpd-sdk/index.js";
import { parseColorResponse, type ProbeJob, type ProbeSample } from "./hueprint/index.js";

function collectText(config: DetectConfig, data: Record<string, any>): string {
  if (config.api === "chat_completions") {
    const choice = data.choices?.[0];
    return typeof choice?.delta?.content === "string" ? choice.delta.content : typeof choice?.message?.content === "string" ? choice.message.content : "";
  }
  if (config.api === "responses") {
    if (typeof data.delta === "string" && data.type?.includes("output_text")) return data.delta;
    const response = data.response ?? data;
    return (response.output ?? []).flatMap((item: any) => item.content ?? []).filter((part: any) => part.type === "output_text" && typeof part.text === "string").map((part: any) => part.text).join("");
  }
  if (config.api === "messages") {
    if (typeof data.delta?.text === "string") return data.delta.text;
    return (data.content ?? []).filter((part: any) => part.type === "text").map((part: any) => part.text).join("");
  }
  return (data.candidates?.[0]?.content?.parts ?? []).filter((part: any) => part.thought !== true && typeof part.text === "string").map((part: any) => part.text).join("");
}

function probeSample(config: DetectConfig, probe: ProbeJob, raw: string, response: Record<string, any>, latency: number): ProbeSample {
  const parsed = parseColorResponse(raw, probe.format);
  return {
    trial_key: probe.trialKey,
    timestamp_utc: new Date().toISOString(),
    claimed_model: config.model,
    reported_model: typeof response.model === "string" ? response.model : null,
    task_id: probe.taskId,
    condition: probe.condition,
    format: probe.format,
    lang: probe.lang,
    temperature: probe.temperature,
    temperature_sent: probe.temperature,
    rep: probe.rep,
    parity: probe.parity,
    latency_ms: latency,
    response_id: typeof response.id === "string" ? response.id : null,
    raw_text: raw,
    parsed,
  };
}

/** Send one HuePrint probe through the authenticated loopback route to Magpie. */
export async function requestHueprintSample(config: DetectConfig, probe: ProbeJob, signal: AbortSignal, onProbe: (sample: ProbeSample) => void): Promise<Sample> {
  const request = buildRequest(config, probe.userPrompt);
  if ("error" in request) throw new Error(request.error);
  if (config.api === "chat_completions") {
    const messages = request.body.messages as Array<Record<string, unknown>>;
    messages.unshift({ role: "system", content: probe.systemPrompt });
    request.body.temperature = probe.temperature;
  } else if (config.api === "responses") {
    request.body.instructions = probe.systemPrompt;
    request.body.temperature = probe.temperature;
  } else if (config.api === "messages") {
    request.body.system = probe.systemPrompt;
    request.body.temperature = probe.temperature;
  } else {
    request.body.systemInstruction = { parts: [{ text: probe.systemPrompt }] };
    request.body.generationConfig = { temperature: probe.temperature };
  }

  const began = Date.now();
  const response = await fetch(request.url, { method: "POST", headers: request.headers, body: JSON.stringify(request.body), signal, redirect: "error" });
  if (!response.ok) throw new Error("HuePrint request returned HTTP " + response.status + ".");
  let raw = "";
  let metadata: Record<string, any> = {};
  if (response.headers.get("content-type")?.includes("text/event-stream")) {
    if (!response.body) throw new Error("HuePrint received an empty event stream.");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
        let boundary: RegExpExecArray | null;
        while ((boundary = /\r\n\r\n|\n\n|\r\r/.exec(buffer))) {
          const frame = buffer.slice(0, boundary.index);
          buffer = buffer.slice(boundary.index + boundary[0].length);
          const payload = frame.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
          if (!payload || payload === "[DONE]") continue;
          const event = JSON.parse(payload);
          if (event.error || event.type === "error") throw new Error(event.error?.message || event.message || "HuePrint request failed.");
          metadata = event.response ?? event.message ?? event;
          if (config.api === "responses" && event.type === "response.output_text.delta") raw += event.delta ?? "";
          else if (config.api === "responses" && event.type === "response.completed") {
            const final = collectText(config, event.response ?? event);
            if (!raw) raw = final;
          } else if (config.api === "messages" && event.type !== "content_block_start") raw += collectText(config, event);
          else if (config.api === "chat_completions") raw += collectText(config, event);
          else if (config.api === "gemini") raw += collectText(config, event);
        }
        if (done) break;
      }
    } finally {
      reader.releaseLock();
    }
  } else {
    const data = await response.json() as Record<string, any>;
    if (data.error) throw new Error(data.error.message || String(data.error));
    metadata = config.api === "responses" ? data.response ?? data : config.api === "messages" ? data.message ?? data : data;
    raw = collectText(config, data);
  }

  const sample = probeSample(config, probe, raw, metadata, Date.now() - began);
  onProbe(sample);
  return {
    state: sample.parsed.status === "valid" ? "complete" : "truncated",
    text: sample.parsed.status === "valid" ? sample.parsed.canonical_hex! : "",
    raw_text: raw,
    count: sample.parsed.status === "valid" ? 1 : parseNumbers(raw).length,
    expected_count: 1,
    first_byte_ms: Date.now() - began,
    response_model: typeof metadata.model === "string" ? metadata.model : null,
    response_id: typeof metadata.id === "string" ? metadata.id : null,
    error: sample.parsed.status === "valid" ? null : "HuePrint response did not contain a valid color.",
  };
}
