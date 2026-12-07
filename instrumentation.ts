/** Plugins use the documented per-server initialization hook. A plugin failure
 * must not prevent access to existing learning data or teaching/practice. */
export async function register() {
	if (process.env.NEXT_RUNTIME === "nodejs") {
		const { initializeModelCatalog } = await import("./src/server/remote-model-catalog.ts");
		initializeModelCatalog();
		// Desktop app only: settled turns reach the Electron shell's taskbar
		// highlight and system notifications.
		const { initializeDesktopAttention } = await import("./src/server/desktop-attention.ts");
		try { initializeDesktopAttention(); }
		catch (error) { console.error("[attention] Initialization failed:", error); }
		const { initializePlugins } = await import("./src/server/plugins.ts");
		try { await initializePlugins(); }
		catch (error) { console.error("[plugins] Initialization failed; plugin management will report the error:", error); }
	}
}
