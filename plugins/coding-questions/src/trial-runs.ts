import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { TrialRunStatus } from "./test-result.ts";

export type TrialRunKind = "question" | "problem";

const LIMIT = 200;

export function isSafeSegment(id: string): boolean {
  return Boolean(id) && id !== "." && id !== ".." && !/[/\\\0]/u.test(id) && !path.isAbsolute(id) && id.length <= 200;
}

/** Try-run outcomes per open question/problem, kept on disk so an app restart
 * between a try run and the submission does not lose them. Code is never kept. */
export function createTrialRunLog(dataDirectory: string) {
  const directory = path.join(dataDirectory, "trial-runs");
  const fileOf = (kind: TrialRunKind, id: string) => {
    if (!isSafeSegment(id)) throw new Error("Try run id must be a single safe path segment");
    return path.join(directory, `${kind}-${id}.json`);
  };
  const read = (file: string): TrialRunStatus[] => {
    try {
      const value: unknown = JSON.parse(readFileSync(file, "utf8"));
      return Array.isArray(value) ? value.filter((status): status is TrialRunStatus => status === "passed" || status === "failed" || status === "error") : [];
    } catch { return []; }
  };
  return {
    record(kind: TrialRunKind, id: string, status: TrialRunStatus): TrialRunStatus[] {
      const file = fileOf(kind, id);
      const next = [...read(file), status].slice(-LIMIT);
      mkdirSync(directory, { recursive: true });
      const temporary = path.join(directory, `.${randomUUID()}.tmp`);
      try {
        writeFileSync(temporary, JSON.stringify(next), { flag: "wx" });
        renameSync(temporary, file);
      } finally { rmSync(temporary, { force: true }); }
      return next;
    },
    peek(kind: TrialRunKind, id: string): TrialRunStatus[] {
      return read(fileOf(kind, id));
    },
    /** Read and clear: a submission consumes the try runs before it. */
    take(kind: TrialRunKind, id: string): TrialRunStatus[] {
      const file = fileOf(kind, id);
      const runs = read(file);
      rmSync(file, { force: true });
      return runs;
    },
  };
}
