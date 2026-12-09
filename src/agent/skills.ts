/**
 * THE SKILL CATALOG (core/skills.ts): every src/agent/prompts/skills/*.md
 * file, each opening with a front matter block:
 *
 *   ---
 *   name: math
 *   description: One line saying when to load it.
 *   ---
 *
 * The directory sits outside prompt-segment discovery (it is not an agent
 * directory), so skills never compose into a system prompt and take no
 * Settings override. The catalog is read once at module load, like the
 * cached compositions; the body is what load_skill returns.
 */

import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";

export const SKILLS_DIR = path.join(PATHS.root, "src", "agent", "prompts", "skills");

export interface Skill {
	name: string;
	description: string;
	/** The text after the front matter, trimmed. */
	body: string;
}

const NAME_RE = /^[a-z][a-z0-9-]*$/;

/** Parse one skill file; throws on a malformed one (a source bug). */
export function parseSkill(file: string, text: string): Skill {
	const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
	if (!m) throw new Error(`skill ${file}: missing front matter`);
	const fields: Record<string, string> = {};
	for (const line of m[1]!.split(/\r?\n/)) {
		const kv = /^(\w+):\s*(.*)$/.exec(line.trim());
		if (kv) fields[kv[1]!] = kv[2]!.trim();
	}
	const name = fields.name ?? "";
	const description = fields.description ?? "";
	if (!NAME_RE.test(name)) throw new Error(`skill ${file}: invalid name "${name}"`);
	if (path.basename(file, ".md") !== name) throw new Error(`skill ${file}: name "${name}" must match the file name`);
	if (!description) throw new Error(`skill ${file}: missing description`);
	const body = m[2]!.trim();
	if (!body) throw new Error(`skill ${file}: empty body`);
	return { name, description, body };
}

function readCatalog(): Skill[] {
	if (!fs.existsSync(SKILLS_DIR)) return [];
	return fs.readdirSync(SKILLS_DIR)
		.filter((f) => f.endsWith(".md") && f !== "README.md")
		.sort()
		.map((f) => parseSkill(f, fs.readFileSync(path.join(SKILLS_DIR, f), "utf-8")));
}

/** Every skill, sorted by name. */
export const SKILLS: readonly Skill[] = readCatalog();

const BY_NAME = new Map(SKILLS.map((skill) => [skill.name, skill]));

export function skillNamed(name: string): Skill | undefined {
	return BY_NAME.get(name);
}
