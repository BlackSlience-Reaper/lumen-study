import type { PluginFrontendContext } from "lumen-study-plugin-api";
import { readRuntimeReport, type RuntimeReport } from "./runtime-report.ts";
import { DEFAULT_SETTINGS, parseSettings, type Settings } from "./settings.ts";

export type ClientState = { settings: Settings; runtimes: RuntimeReport | null; detecting: boolean; loaded: boolean };

type Bridge = Pick<PluginFrontendContext, "call" | "onNotification" | "onResync" | "signal">;

function readState(value: unknown): Omit<ClientState, "loaded"> | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const raw = value as { settings?: unknown; runtimes?: unknown; detecting?: unknown };
  try {
    return { settings: parseSettings(raw.settings), runtimes: readRuntimeReport(raw.runtimes) ?? null, detecting: raw.detecting === true };
  } catch { return undefined; }
}

/** One per window: the backend's settings and detected runtimes, kept live. */
export function createClientStore(ctx: Bridge) {
  let state: ClientState = { settings: { ...DEFAULT_SETTINGS }, runtimes: null, detecting: false, loaded: false };
  const listeners = new Set<(state: ClientState) => void>();
  const apply = (value: unknown) => {
    const next = readState(value);
    // Never step back to an older settings revision from a late reply.
    if (!next || (state.loaded && next.settings.revision < state.settings.revision)) return;
    state = { ...next, loaded: true };
    for (const listener of [...listeners]) {
      try { listener(state); } catch { /* One broken view must not stop the others. */ }
    }
  };
  const refresh = async () => {
    try { apply(await ctx.call("get-state")); } catch { /* Keep defaults until the backend answers. */ }
  };
  ctx.onNotification(event => { if (event.topic === "state-changed") apply(event.data); });
  ctx.onResync(() => { void refresh(); });
  void refresh();
  return {
    get: () => state,
    subscribe(listener: (state: ClientState) => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async set(change: Record<string, unknown>): Promise<void> {
      apply(await ctx.call("set-setting", change));
    },
    async redetect(): Promise<void> {
      apply(await ctx.call("redetect"));
    },
    call: ctx.call.bind(ctx) as Bridge["call"],
  };
}

export type ClientStore = ReturnType<typeof createClientStore>;
