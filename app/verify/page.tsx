import { VerifyFlow, type VerifyChatSeed } from "@/components/verify/verify-flow";
import { safeReturnPath } from "@/components/verify/verify-paths";
import { getChat, isTurnRunning, turnFailure } from "@/src/server";

export const dynamic = "force-dynamic";

/**
 * /verify — the full-window verification flow (components/verify): the
 * agent-led intake behind the Quick identity check's Start / Continue.
 * ?chat= resumes a verify-flow run (any other record is ignored and a new
 * run starts); ?from= is where ✕ and Done return.
 */
export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ chat?: string; from?: string }> }) {
	const { chat: chatId, from } = await searchParams;
	const record = chatId ? getChat(chatId) : null;
	const seed: VerifyChatSeed | null = record && record.kind === "intake" && record.flow === "verify"
		? { id: record.id, messages: record.messages, inFlight: isTurnRunning(record.id), error: turnFailure(record.id) }
		: null;
	return <VerifyFlow initialChat={seed} from={safeReturnPath(from)} />;
}
