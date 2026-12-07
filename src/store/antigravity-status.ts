/**
 * Disk persistence for the Antigravity CLI's last status + quota snapshot
 * (version, model count, and usage windows — never secrets), so reopening
 * Settings or restarting the app renders immediately without waiting for
 * live `agy --version` / `agy usage --json` calls.
 */

import fs from "node:fs";
import path from "node:path";
import { ANTIGRAVITY_MINIMUM_VERSION, type AntigravityAccountStatus, type AntigravityStatus } from "../core/contracts/antigravity.ts";
import type { SubscriptionUsageWindow } from "../core/contracts/subscriptions.ts";
import { writeFileAtomicSync } from "./atomic-write.ts";

export type AntigravityStatusSnapshot = AntigravityStatus & { account: AntigravityAccountStatus | null };
export type CachedAntigravityStatus = { status: AntigravityStatusSnapshot; updatedAt: number };

export interface AntigravityStatusStorage {
	load(): CachedAntigravityStatus | null;
	save(record: CachedAntigravityStatus): void;
}

function isWindow(value: unknown): value is SubscriptionUsageWindow {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const v = value as Record<string, unknown>;
	return typeof v.label === "string" && v.label.length > 0 && v.label.length <= 80
		&& (v.utilization === null || (typeof v.utilization === "number" && Number.isFinite(v.utilization)))
		&& (v.resetsAt === null || typeof v.resetsAt === "string")
		&& (v.kind === "week" || v.kind === "session");
}

function isSnapshot(value: unknown): value is AntigravityStatusSnapshot {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const v = value as Record<string, unknown>;
	if (!["not-found", "meets-minimum", "update-required", "version-unchecked"].includes(v.state as string)
		|| v.minimumVersion !== ANTIGRAVITY_MINIMUM_VERSION
		|| (v.version !== null && (typeof v.version !== "string" || !/^\d+\.\d+\.\d+$/.test(v.version)))) return false;
	if (v.account === null) return true;
	const account = v.account as Record<string, unknown> | undefined;
	return !!account && typeof account === "object"
		&& (account.state === "signed-in" || account.state === "unknown")
		&& Array.isArray(account.usage) && account.usage.every(isWindow)
		&& typeof account.models === "number" && Number.isSafeInteger(account.models) && account.models >= 0;
}

export function antigravityStatusFileStorage(file: string): AntigravityStatusStorage {
	return {
		load() {
			try {
				const raw: unknown = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ file, "utf-8"));
				if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
				const { status, updatedAt } = raw as { status?: unknown; updatedAt?: unknown };
				if (typeof updatedAt !== "number" || !Number.isFinite(updatedAt) || updatedAt <= 0 || !isSnapshot(status)) return null;
				return { status, updatedAt };
			} catch {
				return null;
			}
		},
		save(record) {
			fs.mkdirSync(/* turbopackIgnore: true */ path.dirname(file), { recursive: true });
			writeFileAtomicSync(file, JSON.stringify(record, null, "\t"));
		},
	};
}
