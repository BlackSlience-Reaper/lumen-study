import type { PluginBackendContext, PluginInstructions, PluginProblemTypeDefinition, PluginQuestionTypeDefinition, PluginTools } from "lumen-study-plugin-api";

/** A backend context with the parts this plugin uses, recording what it registers. */
export function fakeContext(dataDirectory: string) {
  const controller = new AbortController();
  const handlers = new Map<string, (input: unknown) => unknown>();
  const instructions = new Set<PluginInstructions>();
  const tools = new Set<PluginTools>();
  const events: { topic: string; data: unknown }[] = [];
  let instructionRegistrations = 0;
  let disposed = 0;
  let question: PluginQuestionTypeDefinition | undefined;
  let problem: PluginProblemTypeDefinition | undefined;
  const ctx = {
    dataDirectory,
    signal: controller.signal,
    registerQuestionType(value: PluginQuestionTypeDefinition) { question = value; return () => { disposed++; }; },
    registerProblemType(value: PluginProblemTypeDefinition) { problem = value; return () => { disposed++; }; },
    registerInstructions(value: PluginInstructions) {
      instructionRegistrations++;
      instructions.add(value);
      return () => { instructions.delete(value); disposed++; };
    },
    registerTools(value: PluginTools) { tools.add(value); return () => { tools.delete(value); disposed++; }; },
    handle(name: string, handler: (input: unknown) => unknown) {
      handlers.set(name, handler);
      return () => { handlers.delete(name); };
    },
    events: { on: () => () => {}, emit(topic: string, data?: unknown) { events.push({ topic, data }); } },
  } as unknown as PluginBackendContext;
  return {
    ctx,
    controller,
    events,
    get question() { return question!; },
    get problem() { return problem!; },
    get disposed() { return disposed; },
    get instructionRegistrations() { return instructionRegistrations; },
    instructionsFor(agent: "teacher" | "practice" | "prober"): string[] {
      return [...instructions].filter(item => item.agents.includes(agent)).map(item => item.text);
    },
    toolsFor(agent: "teacher" | "practice" | "prober") {
      return [...tools].filter(item => item.agents.includes(agent)).flatMap(item => item.create({ chatId: "fixture", agent }));
    },
    async call<T = unknown>(name: string, input?: unknown): Promise<T> {
      const handler = handlers.get(name);
      if (!handler) throw new Error(`No handler: ${name}`);
      return await handler(input) as T;
    },
    hasHandler(name: string) { return handlers.has(name); },
  };
}
