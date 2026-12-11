/** The window a floating frame (the figure window) stays inside, and its
 * dragged position kept there. Only the macOS native-controls corner is
 * excluded; ordinary browser placement and the rest of the desktop's top
 * edge remain available. */

export type FloatViewport = {
	width: number; height: number;
	/** CSS-coordinate dimensions, already divided by Electron's zoom. */
	trafficLights?: { width: number; height: number };
};

const EDGE = 8;

export function clampDragged(at: { x: number; y: number }, size: { width: number; height: number }, viewport: FloatViewport): { x: number; y: number } {
	const maxX = Math.max(EDGE, viewport.width - size.width - EDGE);
	const maxY = Math.max(EDGE, viewport.height - size.height - EDGE);
	let x = Math.max(EDGE, Math.min(at.x, maxX));
	let y = Math.max(EDGE, Math.min(at.y, maxY));
	const corner = viewport.trafficLights;
	if (corner && x < corner.width && y < corner.height) {
		// The closest valid edge wins; never reserve an entire top strip.
		const canRight = corner.width <= maxX;
		const canBelow = corner.height <= maxY;
		if (canRight && (!canBelow || corner.width - x < corner.height - y)) x = corner.width;
		else if (canBelow) y = corner.height;
	}
	return { x, y };
}

export function floatViewport(): FloatViewport {
	const viewport: FloatViewport = { width: window.innerWidth, height: window.innerHeight };
	const root = document.documentElement;
	if (root.classList.contains("lh-electron") && root.dataset.lhPlatform === "darwin") {
		const css = getComputedStyle(root);
		const zoom = Number.parseFloat(css.getPropertyValue("--lh-zoom")) || 1;
		const width = Number.parseFloat(css.getPropertyValue("--lh-traffic-lights-width")) / zoom;
		const height = Number.parseFloat(css.getPropertyValue("--lh-traffic-lights-height")) / zoom;
		if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) viewport.trafficLights = { width, height };
	}
	return viewport;
}
