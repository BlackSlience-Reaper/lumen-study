export { CLAUDE_CODE_PROVIDER } from "../../core/contracts/claude-code.ts";

export const CLAUDE_CODE_API = "claude-code-cli";

export enum ClaudeCodeError {
	CliNotFound = "claude CLI not found",
	/** Equal to CLAUDE_CODE_NOT_SIGNED_IN (core), which the client matches on. */
	NotSignedIn = "not signed in",
	/** The CLI's init line says the MCP tool bridge did not connect (owner, 2026-12-09). */
	ToolsUnreachable = "Claude Code couldn't connect to Lumen Study's tools, so this turn was stopped. If Lumen Study was started from a sandboxed shell (such as a Claude session), start it from your own terminal and try again.",
}
