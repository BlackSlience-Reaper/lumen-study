"use client";

import type { CacheRetention } from "@earendil-works/pi-ai";

import { settingsStrings, useSettingsStrings, type SettingsStrings } from "./strings";

const VALUES: readonly (CacheRetention | undefined)[] = [undefined, "none", "short", "long"];

export function cacheRetentionLabel(value: CacheRetention | undefined, s: SettingsStrings = settingsStrings("en")): string {
	return s.cacheLabel(s.cacheOption[value ?? "default"]!.compact);
}

export function CacheRetentionMenu({ value, onPick }: {
	value: CacheRetention | undefined;
	onPick: (value: CacheRetention | undefined) => void;
}) {
	const s = useSettingsStrings();
	const options = VALUES.map((optionValue) => ({ value: optionValue, ...s.cacheOption[optionValue ?? "default"]! }));
	return <>
		<div className="border-b border-border px-2 pb-2">
			<p className="text-card-foreground">{s.cacheTitle}</p>
			<p className="mt-1 text-muted-foreground">{s.cacheHint}</p>
		</div>
		{options.map((option) => <button
			key={option.value ?? "default"}
			type="button"
			data-testid={`cache-retention-option-${option.value ?? "default"}`}
			aria-pressed={value === option.value}
			onClick={() => onPick(option.value)}
			className={`rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted ${value === option.value ? "bg-muted/60" : ""}`}
		>
			<span className="flex justify-between gap-2 text-card-foreground"><span>{option.label}</span>{value === option.value && <span aria-hidden>✓</span>}</span>
			<span className="mt-1 block text-muted-foreground">{option.description}</span>
		</button>)}
	</>;
}
