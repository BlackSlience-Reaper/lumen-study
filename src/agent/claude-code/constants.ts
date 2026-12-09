export { CLAUDE_CODE_PROVIDER } from "../../core/contracts/claude-code.ts";

export const CLAUDE_CODE_API = "claude-code-cli";

export enum ClaudeCodeError {
	CliNotFound = "claude CLI not found",
	/** Equal to CLAUDE_CODE_NOT_SIGNED_IN (core), which the client matches on. */
	NotSignedIn = "not signed in",
}
