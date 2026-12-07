import { createProvider, type Api, type Provider, type SimpleStreamOptions, type StreamFunction } from "@earendil-works/pi-ai";

import { ANTIGRAVITY_PROVIDER } from "../../core/contracts/antigravity.ts";
import { antigravityModels } from "./catalog.ts";

/** The catalog is read on every call: it is whatever the CLI last listed (catalog.ts). */
export function createAntigravityProvider(streamSimple: StreamFunction<Api, SimpleStreamOptions>): Provider {
	const provider = createProvider({
		id: ANTIGRAVITY_PROVIDER,
		name: "Antigravity",
		auth: { apiKey: { name: "Antigravity CLI", resolve: async () => ({ auth: {}, source: "agy CLI" }) } },
		models: [],
		api: { stream: streamSimple, streamSimple },
	});
	return { ...provider, getModels: () => [...antigravityModels()], getAllModels: () => [...antigravityModels()] };
}
