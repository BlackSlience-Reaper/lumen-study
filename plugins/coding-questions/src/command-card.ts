import type { PluginFrontendContext, PluginToolRenderProps } from "lumen-study-plugin-api";
import type { CommandDetails, CommandPhase } from "./commands.ts";
import { mountDisclosure } from "./disclosure.ts";
import { t } from "./i18n.ts";
import { readTestResult } from "./test-result.ts";

type Bridge = Pick<PluginFrontendContext, "call" | "onNotification" | "onResync"> & { ui: Pick<PluginFrontendContext["ui"], "mountBadge" | "mountButton"> };

function readInput(input: unknown): { command: string; reason: string } {
  const value = input as { command?: unknown; reason?: unknown } | null;
  return {
    command: typeof value?.command === "string" ? value.command : "",
    reason: typeof value?.reason === "string" ? value.reason : "",
  };
}

function readDetails(value: unknown): CommandDetails | undefined {
  const details = value as Partial<CommandDetails> | null;
  if (!details || typeof details !== "object" || typeof details.command !== "string") return undefined;
  if (details.status === "declined") return details as CommandDetails;
  if (details.status === "finished" && readTestResult((details as { run?: unknown }).run)) return details as CommandDetails;
  return undefined;
}

/** The run_command card: the exact command and reason, Run/Decline while it
 * waits, Stop while it runs, and the saved output afterwards. */
export function mountCommandCard(container: HTMLElement, tool: PluginToolRenderProps, ctx: Bridge): () => void {
  const { signal } = tool;
  if (signal.aborted) return () => {};
  const document = container.ownerDocument;
  const root = document.createElement("div");
  root.className = "lh-coding-command";
  const header = document.createElement("div");
  header.className = "lh-coding-command__header";
  const title = document.createElement("span");
  title.className = "lh-coding-command__title";
  title.textContent = t().commandTitle;
  const badgeSlot = document.createElement("span");
  header.append(title, badgeSlot);
  const input = readInput(tool.input);
  const reason = document.createElement("p");
  reason.className = "lh-coding-command__reason";
  reason.textContent = input.reason;
  reason.hidden = !input.reason;
  const code = document.createElement("pre");
  code.className = "lh-coding-command__code";
  code.textContent = input.command;
  const actions = document.createElement("div");
  actions.className = "lh-coding-command__actions";
  const error = document.createElement("p");
  error.className = "lh-coding-command__error";
  error.setAttribute("role", "alert");
  error.hidden = true;
  root.append(header, reason, code, actions, error);
  container.append(root);

  const scope = new AbortController();
  const scoped = AbortSignal.any([signal, scope.signal]);
  const badge = ctx.ui.mountBadge(badgeSlot, { text: "" }, { signal: scoped });
  let buttons: { dispose(): void }[] = [];
  let outputCleanup: (() => void) | undefined;
  const clearButtons = () => { for (const button of buttons) button.dispose(); buttons = []; actions.replaceChildren(); };
  const fail = (cause: unknown) => { error.hidden = false; error.textContent = cause instanceof Error ? cause.message : String(cause); };
  const button = (label: string, variant: "default" | "outline", onClick: () => Promise<void>) => {
    const slot = document.createElement("span");
    actions.append(slot);
    buttons.push(ctx.ui.mountButton(slot, { label, variant, size: "sm", async onClick() { error.hidden = true; try { await onClick(); } catch (cause) { fail(cause); } } }, { signal: scoped }));
  };

  // The host keeps a call "input-streaming" for its whole live turn, including
  // while it waits for approval or runs; "input-available" is a call from a
  // settled message.
  const streaming = tool.state === "input-streaming";
  const showPhase = (phase: CommandPhase) => {
    clearButtons();
    if (phase === "none" && streaming) {
      // Still being written, or about to start: the backend does not know it yet.
      badge.update({ text: "" });
    } else if (phase === "pending") {
      badge.update({ text: t().commandWaiting, color: "var(--color-amber-500, #f59e0b)" });
      button(t().commandRun, "default", async () => { showPhase((await ctx.call<{ phase: CommandPhase }>("command-decide", { toolCallId: tool.toolCallId, approve: true })).phase); });
      button(t().commandDecline, "outline", async () => { showPhase((await ctx.call<{ phase: CommandPhase }>("command-decide", { toolCallId: tool.toolCallId, approve: false })).phase); });
    } else if (phase === "running") {
      badge.update({ text: t().commandRunning });
      button(t().commandStop, "outline", async () => { await ctx.call("command-stop", { toolCallId: tool.toolCallId }); });
    } else {
      // Not live here: the call ended without a result (stopped turn, restart).
      badge.update({ text: t().commandInterrupted });
    }
  };

  const showDetails = (details: CommandDetails) => {
    clearButtons();
    if (details.status === "declined") { badge.update({ text: t().commandDeclined }); return; }
    const { run } = details;
    const stopped = /stopped by the learner/.test(run.message ?? "");
    badge.update(stopped ? { text: t().commandStopped }
      : run.exitCode === 0 ? { text: t().commandDone(0), color: "var(--color-green-500, #22c55e)" }
      : { text: t().commandDone(run.exitCode), color: "var(--color-red-500, #ef4444)" });
    if (details.approval === "automatic") {
      const note = document.createElement("p");
      note.className = "lh-coding-command__note";
      note.textContent = t().commandAutomatic;
      actions.append(note);
    }
    if (run.stdout || run.stderr || run.message) {
      outputCleanup = mountDisclosure(root, "command-output", t().commandOutput, scoped, body => {
        for (const text of [run.message ?? "", run.stdout, run.stderr]) {
          if (!text) continue;
          const block = document.createElement("pre");
          block.textContent = text;
          body.append(block);
        }
      });
    }
  };

  let unsubscribe: (() => void) | undefined;
  let unresync: (() => void) | undefined;
  const details = tool.state === "output-available" ? readDetails(tool.result?.details ?? tool.output) : undefined;
  if (details) showDetails(details);
  else if (tool.state === "output-error") badge.update({ text: tool.errorText ? `${t().commandDone(null)}: ${tool.errorText}` : t().commandDone(null) });
  else if (tool.state === "input-available" || streaming) {
    // Live: ask the backend whether this call is waiting or running.
    const query = async () => {
      try {
        const reply = await ctx.call<{ phase: CommandPhase }>("command-phase", { toolCallId: tool.toolCallId });
        if (!scoped.aborted) showPhase(reply.phase);
      } catch (cause) { if (!scoped.aborted) fail(cause); }
    };
    unsubscribe = ctx.onNotification(event => {
      const data = event.data as { toolCallId?: unknown; phase?: unknown } | undefined;
      if (event.topic === "command-changed" && data?.toolCallId === tool.toolCallId && (data.phase === "pending" || data.phase === "running" || data.phase === "none")) {
        // "none" right after a run means the result is on its way; keep the
        // running state until the host replaces this card with the result.
        if (data.phase !== "none") showPhase(data.phase);
      }
    });
    unresync = ctx.onResync(() => { void query(); });
    void query();
  }

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener("abort", dispose);
    unsubscribe?.();
    unresync?.();
    try { outputCleanup?.(); } finally {
      clearButtons();
      scope.abort();
      badge.dispose();
      root.remove();
    }
  };
  signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
