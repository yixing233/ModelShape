import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import type { Job } from "./types";

const JOB_FILE_PATTERN = /^[A-Za-z0-9_-]+\.json$/;
let temporaryFileCounter = 0;

function isStoredJob(value: unknown, filename: string): value is Job {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<Job>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    Array.isArray(candidate.results) &&
    filename === `${candidate.id}.json`
  );
}

function recoverInterruptedJob(job: Job): void {
  job.state = "interrupted";
  job.error = "The plugin service restarted before this job finished.";
  job.finishedAt = new Date().toISOString();
  for (const result of job.results) {
    if (result.state === "running" || result.state === "queued") {
      result.state = "cancelled";
      result.analysis = null;
    }
  }
}

export class Store {
  readonly jobs = new Map<string, Job>();
  private operationTail: Promise<void> = Promise.resolve();

  constructor(readonly dir: string) {}

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const operation = this.operationTail.then(task);
    this.operationTail = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  }

  async load(): Promise<void> {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const entries = await readdir(this.dir);
    for (const filename of entries) {
      if (!JOB_FILE_PATTERN.test(filename)) continue;
      try {
        const encoded = await readFile(join(this.dir, filename), "utf8");
        const parsed: unknown = JSON.parse(encoded);
        if (!isStoredJob(parsed, filename)) continue;
        if (parsed.state === "queued" || parsed.state === "running") {
          recoverInterruptedJob(parsed);
          await this.save(parsed);
        }
        this.jobs.set(parsed.id, parsed);
      } catch {}
    }
  }

  list(): Job[] {
    return Array.from(this.jobs.values()).sort((left, right) =>
      right.createdAt.localeCompare(left.createdAt),
    );
  }

  save(job: Job): Promise<void> {
    const encoded = JSON.stringify(job);
    const destination = join(this.dir, `${job.id}.json`);
    return this.serialize(async () => {
      const suffix = `${process.pid}-${Date.now().toString(36)}-${++temporaryFileCounter}`;
      const staged = `${destination}.${suffix}.partial`;
      try {
        await writeFile(staged, encoded, { encoding: "utf8", mode: 0o600 });
        await rename(staged, destination);
      } catch (error) {
        await rm(staged, { force: true }).catch(() => {});
        throw error;
      }
    });
  }

  async remove(id: string): Promise<void> {
    await this.serialize(async () => {
      await unlink(join(this.dir, `${id}.json`));
      this.jobs.delete(id);
    });
  }

  async flush(): Promise<void> {
    await this.operationTail;
  }
}
