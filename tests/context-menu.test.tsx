/**
 * The shared right-click menu (components/context-menu.tsx, owner 2026-12-11):
 * it opens at the pointer, a row's key runs it only while focus is in the
 * menu itself, Backspace and Delete both reach the destructive row,
 * submenus open beside it and give focus back with ←, and a pointerdown
 * outside closes the whole menu. Then the two move submenus' rows.
 */
import React, { act, useEffect, useRef, useState } from "react";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseHTML } from "linkedom";
import { renderToStaticMarkup } from "react-dom/server";
import { InteractionLayersProvider, useInteractionLayers, type InteractionLayersController } from "../components/interaction-layers.tsx";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator, ContextMenuSubmenu, menuPointOf, shortcutKeys } from "../components/context-menu.tsx";
import { MoveToProjectChoices, MoveToProjectSubmenu } from "../components/move-to-project-menu.tsx";
import { MoveToFolderChoices } from "../components/move-to-folder-menu.tsx";
import type { SourceOrganization } from "../src/core/source-organization.ts";
import { installModalDom } from "./modal-dom.ts";

(globalThis as Record<string, unknown>).React = React;

async function withDom(run: (controller: () => InteractionLayersController, render: (node: React.ReactNode) => Promise<void>) => Promise<void>) {
	const dom = parseHTML("<html><body><div id='root'></div></body></html>");
	const values = { React, window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement,
		Element: dom.window.Element, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true,
		getSelection: () => ({ anchorNode: null, focusNode: null, anchorOffset: 0, focusOffset: 0 }) };
	const saved = new Map(Object.keys(values).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
	Object.assign(globalThis, values);
	const restore = installModalDom(dom);
	const { createRoot } = await import("react-dom/client");
	let controller!: InteractionLayersController;
	function Probe({ children }: { children: React.ReactNode }) { controller = useInteractionLayers(); return children; }
	const root = createRoot(document.querySelector("#root")!);
	try {
		await run(() => controller, async (node) => {
			await act(async () => { root.render(<InteractionLayersProvider><Probe>{node}</Probe></InteractionLayersProvider>); });
			await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
		});
	} finally {
		await act(async () => { root.unmount(); await new Promise((resolve) => setTimeout(resolve, 5)); });
		restore();
		for (const [key, descriptor] of saved) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key);
		}
	}
}

async function key(controller: InteractionLayersController, target: Element, value: string, mods: { ctrlKey?: boolean } = {}) {
	const event = new window.Event("keydown", { bubbles: true, cancelable: true });
	Object.assign(event, { key: value, ...mods });
	await act(async () => {
		controller.captureKeyDown(event as KeyboardEvent);
		target.dispatchEvent(event);
	});
	return event;
}
const q = (testid: string) => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const click = async (testid: string) => { await act(async () => { q(testid)!.click(); }); };
const pointerDown = async (target: Element) => {
	await act(async () => { target.dispatchEvent(new window.Event("pointerdown", { bubbles: true })); });
};

function Fixture({ picks, point = { x: 40, y: 100 } }: { picks: string[]; point?: { x: number; y: number } }) {
	const anchor = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	// Open once the anchor exists, like a right-click on a mounted row.
	useEffect(() => { setOpen(true); }, []);
	return (
		<>
			<button ref={anchor} data-testid="row">Row</button>
			<div data-testid="outside">Elsewhere</div>
			{open && (
				<ContextMenu testid="menu" point={point} anchorRef={anchor} onClose={() => { picks.push("closed"); setOpen(false); }}>
					<ContextMenuItem testid="pin" label="Pin" shortcut="P" onSelect={() => picks.push("pin")} />
					<ContextMenuItem testid="off" label="Off" shortcut="O" disabled onSelect={() => picks.push("off")} />
					<ContextMenuSeparator />
					<ContextMenuSubmenu id="move" testid="move" listTestid="move-list" label="Move to">
						<ContextMenuItem testid="move-a" label="A" shortcut="X" onSelect={() => picks.push("move-a")} />
						<ContextMenuItem testid="move-b" label="B" onSelect={() => picks.push("move-b")} />
					</ContextMenuSubmenu>
					<ContextMenuSeparator />
					<ContextMenuItem testid="delete" label="Delete" shortcut="Backspace" destructive onSelect={() => picks.push("delete")} />
				</ContextMenu>
			)}
		</>
	);
}

describe("the right-click menu", () => {
	it("opens at the pointer, with focus in the menu and the key on each row", async () => withDom(async (_controller, render) => {
		await render(<Fixture picks={[]} />);
		const menu = q("menu")!;
		assert.equal(menu.style.left, "40px");
		assert.equal(menu.style.top, "104px"); // the shell's 4px gap below the point
		assert.equal(document.activeElement, menu);
		assert.match(q("pin")!.textContent ?? "", /PinP/);
		assert.equal(q("pin")!.getAttribute("aria-keyshortcuts"), "P");
		assert.match(q("delete")!.className, /text-destructive/);
		assert.doesNotMatch(q("pin")!.className, /text-destructive/);
		assert.equal(document.querySelectorAll('[role="separator"]').length, 2);
		assert.equal(q("move")!.getAttribute("aria-haspopup"), "menu");
	}));

	// The session menu's coverage block loads after the menu opened: the menu
	// grew past the room below the pointer and scrolled instead of flipping.
	it("re-places when its content grows after opening", async () => {
		const callbacks: (() => void)[] = [];
		const observed: Element[] = [];
		const saved = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
		Object.assign(globalThis, { ResizeObserver: class { constructor(cb: () => void) { callbacks.push(cb); } observe(el: Element) { observed.push(el); } disconnect() {} } });
		let height = 50;
		try {
			await withDom(async (_controller, render) => {
				const proto = window.HTMLElement.prototype;
				Object.defineProperty(proto, "scrollHeight", { configurable: true, get() { return (this as HTMLElement).dataset?.testid === "menu" ? height : 0; } });
				try {
					// 800px viewport: 88px below the point, 688px above.
					await render(<Fixture picks={[]} point={{ x: 40, y: 700 }} />);
					const menu = q("menu")!;
					assert.equal(menu.style.top, "704px");
					assert.ok(observed.some((el) => el.getAttribute("role") === "menu"));
					height = 200;
					await act(async () => {
						for (const cb of callbacks) cb();
						await new Promise((resolve) => setTimeout(resolve, 5));
					});
					assert.equal(menu.style.top, "");
					assert.equal(menu.style.bottom, "104px"); // above the point, the same 4px gap
				} finally {
					Reflect.deleteProperty(proto, "scrollHeight");
				}
			});
		} finally {
			if (saved) Object.defineProperty(globalThis, "ResizeObserver", saved); else Reflect.deleteProperty(globalThis, "ResizeObserver");
		}
	});

	it("runs a row by its key and closes; claims the key", async () => withDom(async (controller, render) => {
		const picks: string[] = [];
		await render(<Fixture picks={picks} />);
		const event = await key(controller(), document.activeElement!, "p");
		assert.deepEqual(picks, ["pin", "closed"]);
		assert.equal(event.defaultPrevented, true);
		assert.equal(q("menu"), null);
	}));

	it("takes Backspace and Delete for the destructive row", async () => withDom(async (controller, render) => {
		for (const pressed of ["Backspace", "Delete"]) {
			const picks: string[] = [];
			await render(<Fixture key={pressed} picks={picks} />);
			await key(controller(), document.activeElement!, pressed);
			assert.deepEqual(picks, ["delete", "closed"], pressed);
		}
	}));

	it("ignores a modified key, a disabled row's key and a submenu row's key", async () => withDom(async (controller, render) => {
		const picks: string[] = [];
		await render(<Fixture picks={picks} />);
		const ctrl = await key(controller(), document.activeElement!, "p", { ctrlKey: true });
		await key(controller(), document.activeElement!, "o");
		await key(controller(), document.activeElement!, "x");
		assert.deepEqual(picks, []);
		assert.equal(ctrl.defaultPrevented, false);
		assert.ok(q("menu"));
	}));

	it("does nothing while focus is outside the menu", async () => withDom(async (controller, render) => {
		const picks: string[] = [];
		await render(<Fixture picks={picks} />);
		await act(async () => { q("row")!.focus(); });
		await key(controller(), q("row")!, "p");
		assert.deepEqual(picks, []);
	}));

	it("opens a submenu beside it; its rows run and close the whole menu", async () => withDom(async (_controller, render) => {
		const picks: string[] = [];
		await render(<Fixture picks={picks} />);
		await click("move");
		assert.ok(q("move-list"));
		assert.equal(q("move")!.getAttribute("aria-expanded"), "true");
		await click("move-b");
		assert.deepEqual(picks, ["move-b", "closed"]);
		assert.equal(q("menu"), null);
		assert.equal(q("move-list"), null);
	}));

	it("← in a submenu closes it and focuses its row; hovering another row closes it too", async () => withDom(async (controller, render) => {
		await render(<Fixture picks={[]} />);
		await click("move");
		// Right after opening, focus sits on the submenu shell itself, not a row.
		assert.equal(document.activeElement, q("move-list"));
		await key(controller(), document.activeElement!, "ArrowLeft");
		assert.equal(q("move-list"), null);
		assert.equal(document.activeElement, q("move"));
		// And from a row inside it.
		await click("move");
		await act(async () => { q("move-b")!.focus(); });
		await key(controller(), q("move-b")!, "ArrowLeft");
		assert.equal(q("move-list"), null);
		assert.equal(document.activeElement, q("move"));
		await click("move");
		assert.ok(q("move-list"));
		await act(async () => { q("pin")!.dispatchEvent(new window.Event("mouseover", { bubbles: true })); });
		assert.equal(q("move-list"), null);
		assert.ok(q("menu"));
	}));

	it("a click on a row whose submenu the hover already opened keeps it open", async () => withDom(async (_controller, render) => {
		await render(<Fixture picks={[]} />);
		await act(async () => { q("move")!.dispatchEvent(new window.Event("mouseover", { bubbles: true })); });
		assert.ok(q("move-list"), "hover opens it");
		await click("move");
		assert.ok(q("move-list"), "the click does not close it");
		assert.equal(q("move")!.getAttribute("aria-expanded"), "true");
	}));

	it("Escape closes the submenu first, then the menu", async () => withDom(async (controller, render) => {
		const picks: string[] = [];
		await render(<Fixture picks={picks} />);
		await click("move");
		await key(controller(), q("move-list")!, "Escape");
		assert.equal(q("move-list"), null);
		assert.ok(q("menu"));
		await key(controller(), q("menu")!, "Escape");
		assert.equal(q("menu"), null);
		assert.deepEqual(picks, ["closed"]);
	}));

	it("closes on a pointerdown outside, even with a submenu open; not on its own row", async () => withDom(async (_controller, render) => {
		const picks: string[] = [];
		await render(<Fixture picks={picks} />);
		await pointerDown(q("row")!);
		assert.ok(q("menu"));
		await click("move");
		await pointerDown(q("move-a")!);
		assert.ok(q("menu"), "inside the submenu");
		await pointerDown(q("outside")!);
		assert.equal(q("menu"), null);
		assert.equal(q("move-list"), null);
		assert.deepEqual(picks, ["closed"]);
	}));
});

describe("menu helpers", () => {
	it("a keyboard-opened menu (no pointer) sits under its row", () => {
		assert.equal(menuPointOf({ clientX: 0, clientY: 0 }), null);
		assert.deepEqual(menuPointOf({ clientX: 12, clientY: 30 }), { x: 12, y: 30 });
	});
	it("the delete label answers to Backspace and Delete", () => {
		assert.deepEqual(shortcutKeys("Backspace"), ["backspace", "delete"]);
		assert.deepEqual(shortcutKeys("⌫"), ["backspace", "delete"]);
		assert.deepEqual(shortcutKeys("P"), ["p"]);
	});
});

const DEFAULT = { id: "default", name: "Default" };
const PHYSICS = { id: "p-physics", name: "Physics" };

describe("Move to project submenu", () => {
	function Batch() {
		const anchor = useRef<HTMLButtonElement>(null);
		const [open, setOpen] = useState(false);
		useEffect(() => { setOpen(true); }, []);
		return <><button ref={anchor}>Row</button>{open && (
			<ContextMenu testid="menu" point={null} anchorRef={anchor} onClose={() => setOpen(false)}>
				<MoveToProjectSubmenu projects={[DEFAULT, PHYSICS]} sessionProjectId="default" label="Move 3 sessions to project" onMove={() => {}} />
			</ContextMenu>
		)}</>;
	}
	it("is a row that opens the list; a batch says how many sessions move", async () => withDom(async (_controller, render) => {
		await render(<Batch />);
		assert.match(q("ctx-move")!.textContent ?? "", /Move 3 sessions to project/);
		assert.equal(q("ctx-move-list"), null);
		await click("ctx-move");
		assert.ok(q("ctx-move-list"));
		assert.ok(q("ctx-move-p-physics"));
		assert.equal(q("ctx-move-default"), null);
	}));
	it("lists the other projects only, never the session's own", () => {
		const html = renderToStaticMarkup(<MoveToProjectChoices projects={[DEFAULT, PHYSICS]} sessionProjectId="default" onMove={() => {}} />);
		assert.match(html, /data-testid="ctx-move-p-physics"/);
		assert.doesNotMatch(html, /data-testid="ctx-move-default"/);
		const fromPhysics = renderToStaticMarkup(<MoveToProjectChoices projects={[DEFAULT, PHYSICS]} sessionProjectId="p-physics" onMove={() => {}} />);
		assert.match(fromPhysics, /data-testid="ctx-move-default"/);
		assert.doesNotMatch(fromPhysics, /data-testid="ctx-move-p-physics"/);
	});
	it("renders nothing with a single project", () => {
		assert.equal(renderToStaticMarkup(<MoveToProjectSubmenu projects={[DEFAULT]} sessionProjectId="default" onMove={() => {}} />), "");
	});
});

describe("Move to folder submenu rows", () => {
	const folder = (id: string, name: string, parentId: string | null = null) => ({ id, name, parentId, createdAt: "2026-12-01T00:00:00.000Z" });
	const ORG: SourceOrganization = {
		version: 1,
		folders: [folder("f-b", "Beta"), folder("f-a", "Alpha"), folder("f-a1", "Inner", "f-a")],
		placements: {},
	};
	const ids = (html: string) => [...html.matchAll(/data-testid="(m-[^"]+)"/g)].map((m) => m[1]);
	it("Top level, then the tree A–Z with children indented; ✓ on the current place", () => {
		const html = renderToStaticMarkup(<MoveToFolderChoices organization={ORG} current="f-a1" testid="m" onMove={() => {}} />);
		assert.deepEqual(ids(html), ["m-top", "m-f-a", "m-f-a1", "m-f-b"]);
		assert.match(html, /aria-checked="true"[^>]*data-testid="m-f-a1"/);
		assert.equal((html.match(/aria-checked="true"/g) ?? []).length, 1);
		assert.match(html, /data-testid="m-f-a1"[^>]*style="padding-left:22px"/);
	});
	it("a folder's own menu leaves out the folder and what is under it", () => {
		const html = renderToStaticMarkup(<MoveToFolderChoices organization={ORG} current={null} excludeSubtree="f-a" testid="m" onMove={() => {}} />);
		assert.deepEqual(ids(html), ["m-top", "m-f-b"]);
	});
	it("a selection has no current place: no ✓ at all", () => {
		const html = renderToStaticMarkup(<MoveToFolderChoices organization={ORG} current={undefined} testid="m" onMove={() => {}} />);
		assert.doesNotMatch(html, /aria-checked/);
	});
});
