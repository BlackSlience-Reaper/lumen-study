/*
 * Preload of the Lumen Hub gate window (electron/hub-gate.cjs). The page
 * gets exactly this: its state (pushed and on request) and a fixed set of
 * actions. No URLs, tokens or filesystem cross this bridge.
 */
const { contextBridge, ipcRenderer } = require("electron");

const ACTIONS = new Set(["sign-in", "cancel", "retry", "sign-out", "privacy"]);

contextBridge.exposeInMainWorld("lumenGate", {
	state: () => ipcRenderer.invoke("lh:hub-gate:action", { op: "state" }),
	onState: (cb) => {
		const listener = (_event, state) => cb(state);
		ipcRenderer.on("lh:hub-gate:state", listener);
		return () => ipcRenderer.removeListener("lh:hub-gate:state", listener);
	},
	act: (op) => {
		if (ACTIONS.has(op)) void ipcRenderer.invoke("lh:hub-gate:action", { op });
	},
});
