const MAX_PENDING_FRAME_LENGTH = 100_000;

interface FrameBoundary {
  index: number;
  length: number;
}

function findFrameBoundary(value: string): FrameBoundary | null {
  for (let index = 0; index < value.length; index += 1) {
    const character = value.charCodeAt(index);
    if (character === 13) {
      if (value.charCodeAt(index + 1) === 13) {
        return { index, length: 2 };
      }
      if (
        value.charCodeAt(index + 1) === 10 &&
        value.charCodeAt(index + 2) === 13 &&
        value.charCodeAt(index + 3) === 10
      ) {
        return { index, length: 4 };
      }
    } else if (character === 10 && value.charCodeAt(index + 1) === 10) {
      return { index, length: 2 };
    }
  }
  return null;
}

function collectEventData(frame: string): string {
  const values: string[] = [];
  for (const line of frame.split(/\r\n|\r|\n/)) {
    if (!line.startsWith("data:")) continue;
    const value = line.slice(5);
    values.push(value.charCodeAt(0) === 32 ? value.slice(1) : value);
  }
  return values.join("\n");
}

class ChatStreamInspector {
  private readonly decoder = new TextDecoder();
  private pending = "";
  private sawDone = false;
  private invalid = false;
  private finishReason: unknown;

  accept(chunk: Uint8Array): void {
    this.pending += this.decoder.decode(chunk, { stream: true });
    this.drainCompleteFrames();
  }

  needsDoneSentinel(): boolean {
    this.pending += this.decoder.decode();
    this.drainCompleteFrames();
    if (this.pending.trim()) {
      this.inspectFrame(this.pending);
    }
    return !this.sawDone && !this.invalid && this.finishReason === "stop";
  }

  private drainCompleteFrames(): void {
    let boundary = findFrameBoundary(this.pending);
    while (boundary) {
      const frame = this.pending.slice(0, boundary.index);
      this.pending = this.pending.slice(boundary.index + boundary.length);
      this.inspectFrame(frame);
      boundary = findFrameBoundary(this.pending);
    }

    if (this.pending.length > MAX_PENDING_FRAME_LENGTH) {
      throw new Error("SSE frame exceeded the response limit.");
    }
  }

  private inspectFrame(frame: string): void {
    const data = collectEventData(frame);
    if (!data) return;

    if (data.trim() === "[DONE]") {
      this.sawDone = true;
      return;
    }

    try {
      const event = JSON.parse(data);
      if (event.error || event.type === "error") this.invalid = true;

      const choices = event.choices;
      const choice =
        choices?.find(
          (candidate: { index?: number }) => candidate.index === 0,
        ) ?? choices?.[0];
      if (choice?.delta?.refusal) this.invalid = true;
      if (choice?.finish_reason) this.finishReason = choice.finish_reason;
    } catch {
      this.invalid = true;
    }
  }
}

export function normalizeChatStream(
  body: ReadableStream<Uint8Array>,
  onRepair: () => void,
): ReadableStream<Uint8Array> {
  const inspector = new ChatStreamInspector();

  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        inspector.accept(chunk);
        controller.enqueue(chunk);
      },
      flush(controller) {
        if (inspector.needsDoneSentinel()) {
          onRepair();
          controller.enqueue(new TextEncoder().encode("\n\ndata: [DONE]\n\n"));
        }
      },
    }),
  );
}
