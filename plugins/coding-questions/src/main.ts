import type { PluginFrontendContext, PluginProblemRenderer, PluginQuestionRenderer } from "lumen-study-plugin-api";
import { createClientStore } from "./client-state.ts";
import { mountCommandCard } from "./command-card.ts";
import { COMMAND_TOOL } from "./command-name.ts";
import { QUESTION_TYPE_ID, PROBLEM_TYPE_ID, type CodingPayload, type CodingQuestionPayload } from "./contract.ts";
import { mountAnswered, mountAnswerEditor, mountSubmissionEditor, type EditorEnvironment } from "./editor.ts";
import { setLanguage } from "./i18n.ts";
import { mountTestResult } from "./result-view.ts";
import { mountSettingsPage } from "./settings-view.ts";
import { mountModelSolution } from "./solution-view.ts";
import { mountSavedQuestion } from "./question-view.ts";
import { readTestResult, type CodingTestResult } from "./test-result.ts";

function mountRecordedTests(container: HTMLElement, ctx: PluginFrontendContext, outcome: { result: unknown } | { error: string }, signal: AbortSignal, headerContainer: HTMLElement | undefined, expandOnFailure: boolean): () => void {
  const result = "result" in outcome ? readTestResult(outcome.result) : null;
  const failure: CodingTestResult = {
    status: "error", exitCode: null, stdout: "", stderr: "", stdoutTruncated: false, stderrTruncated: false,
    message: "error" in outcome ? outcome.error : "Saved test result is unavailable.",
  };
  return mountTestResult(container, ctx.ui, result ?? failure, signal, headerContainer, expandOnFailure);
}

export function activate(ctx: PluginFrontendContext): () => void {
  // Hosts before ctx.language have no language events.
  setLanguage(ctx.language);
  const offLanguage = ctx.onLanguageChange?.(setLanguage);
  const store = createClientStore(ctx);
  const environment: EditorEnvironment = { store, ui: ctx.ui };
  const expand = () => store.get().settings.expandOutputOnFailure;
  const unregisterQuestion = ctx.registerQuestionRenderer({
    id: QUESTION_TYPE_ID,
    supportedContractVersions: [1],
    mountAnswerEditor: (container, props) => mountAnswerEditor(container, props, environment),
    mountAnswered(container, props) {
      if (props.signal.aborted) return;
      let questionCleanup: (() => void) | undefined;
      let codeCleanup: (() => void) | undefined;
      let resultCleanup: (() => void) | undefined;
      let solutionCleanup: (() => void) | undefined;
      const dispose = () => {
        try { questionCleanup?.(); }
        finally { try { codeCleanup?.(); } finally { try { resultCleanup?.(); } finally { solutionCleanup?.(); } } }
      };
      try {
        questionCleanup = mountSavedQuestion(container, ctx.ui, props.input.question, props.signal);
        if (props.signal.aborted) return dispose;
        codeCleanup = mountAnswered(container, props, environment);
        if (props.grading !== undefined) {
          resultCleanup = mountRecordedTests(props.footerContainer ?? container, ctx, props.grading, props.signal, props.headerContainer, expand());
        }
        solutionCleanup = mountModelSolution(props.footerContainer ?? container, ctx.ui, props.input.payload.modelSolution, props.signal);
        return dispose;
      } catch (error) { dispose(); throw error; }
    },
  } satisfies PluginQuestionRenderer<CodingQuestionPayload, string>);
  const unregisterProblem = ctx.registerProblemRenderer({
    id: PROBLEM_TYPE_ID,
    supportedContractVersions: [1],
    mountSubmissionEditor: (container, props) => mountSubmissionEditor(container, props, environment),
    mountSubmitted(container, props) {
      if (props.signal.aborted) return;
      let codeCleanup: (() => void) | undefined;
      let resultCleanup: (() => void) | undefined;
      const dispose = () => { try { codeCleanup?.(); } finally { resultCleanup?.(); } };
      try {
        codeCleanup = mountAnswered(container, { input: props.input, answer: props.submission, signal: props.signal }, environment);
        if (props.processing !== undefined) {
          resultCleanup = mountRecordedTests(props.footerContainer ?? container, ctx, props.processing, props.signal, props.headerContainer, expand());
        }
        return dispose;
      } catch (error) { dispose(); throw error; }
    },
  } satisfies PluginProblemRenderer<CodingPayload, string>);
  const unregisterCard = ctx.registerToolRenderer({
    toolName: COMMAND_TOOL,
    mount: (container, tool) => mountCommandCard(container, tool, ctx),
  });
  const unregisterSettings = ctx.registerSettings((container, signal) => mountSettingsPage(container, signal, store, ctx.ui)) as () => void;
  return () => {
    try { unregisterSettings(); unregisterCard(); }
    finally { try { unregisterProblem(); } finally { unregisterQuestion(); offLanguage?.(); } }
  };
}
