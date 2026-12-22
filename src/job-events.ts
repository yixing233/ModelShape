import type { Job } from "./types";

export const terminalJob = (job: Job) =>
  job.state !== "queued" && job.state !== "running";

/** A bounded set of live snapshot consumers for each local job. */
export class JobEvents {
  private subscriptions = new Map<string, Set<(job: Job) => void>>();
  private encoder = new TextEncoder();

  publish(job: Job) {
    for (const listener of this.subscriptions.get(job.id) ?? []) listener(job);
  }

  response(job: Job, signal: AbortSignal): Response {
    const subscribers =
      this.subscriptions.get(job.id) ?? new Set<(job: Job) => void>();
    if (subscribers.size >= 6)
      return Response.json(
        { error: "Too many event subscribers." },
        { status: 429 },
      );
    this.subscriptions.set(job.id, subscribers);
    let dispose = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start: (output) => {
        let closed = false;
        let heartbeat: ReturnType<typeof setInterval> | undefined;
        const close = () => {
          if (closed) return;
          closed = true;
          dispose();
          try {
            output.close();
          } catch {
            /* The consumer already closed. */
          }
        };
        const send = (snapshot: Job) => {
          if (
            closed ||
            ((output.desiredSize ?? 0) <= 0 && !terminalJob(snapshot))
          )
            return;
          try {
            output.enqueue(
              this.encoder.encode(
                "event: snapshot\ndata: " + JSON.stringify(snapshot) + "\n\n",
              ),
            );
            if (terminalJob(snapshot)) close();
          } catch {
            close();
          }
        };
        dispose = () => {
          if (heartbeat) clearInterval(heartbeat);
          signal.removeEventListener("abort", close);
          subscribers.delete(send);
          if (!subscribers.size) this.subscriptions.delete(job.id);
        };
        subscribers.add(send);
        signal.addEventListener("abort", close, { once: true });
        if (signal.aborted) {
          close();
          return;
        }
        heartbeat = setInterval(() => {
          if (closed || (output.desiredSize ?? 0) <= 0) return;
          try {
            output.enqueue(this.encoder.encode(": heartbeat\n\n"));
          } catch {
            close();
          }
        }, 15_000);
        send(job);
      },
      cancel: () => {
        dispose();
      },
    });
    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream",
        "x-accel-buffering": "no",
      },
    });
  }
}
