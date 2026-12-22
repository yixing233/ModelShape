import { useEffect, useRef } from "react";
import type { Job } from "../src/types";
import { terminal } from "./text";
import { watchJobEvents } from "./job-events";

export function useJobEvents(
  job: Job | null,
  onUpdate: (job: Job) => void,
  onError: (error: unknown) => void,
) {
  const updateRef = useRef(onUpdate);
  const errorRef = useRef(onError);
  updateRef.current = onUpdate;
  errorRef.current = onError;

  const activeId = job && !terminal(job.state) ? job.id : null;

  useEffect(() => {
    if (!activeId) return;
    const controller = new AbortController();
    void watchJobEvents({
      jobId: activeId,
      signal: controller.signal,
      onUpdate: (next) => updateRef.current(next),
      onError: (error) => errorRef.current(error),
    });
    return () => controller.abort();
  }, [activeId]);
}
