/**
 * THE SCHOOL SUGGESTIONS (owner 2026-12-06): the `school` step's list.
 *
 * schools.json holds two lists, loaded on first use (it is ~570 KB):
 *   cn     the Ministry of Education's national list of higher-education
 *          institutions (regular and adult, as of 2026-06-17; moe.gov.cn),
 *          as [Chinese name, province/city]. It leaves out Hong Kong, Macau
 *          and Taiwan.
 *   world  the Hipo university-domains-list (github.com/Hipo/
 *          university-domains-list), as [English name, ISO country code].
 *
 * Matching: names that start with the input first, then names that contain
 * it elsewhere; shorter names first within each group (上海交通 → 上海交通大学
 * before 上海交通职业技术学院). Case and spacing are ignored.
 */

export interface SchoolSuggestion {
	name: string;
	/** The line under the name: a Chinese school's province/city, or a world school's country. */
	place: string;
}

interface SchoolData {
	cn: Array<[string, string]>;
	world: Array<[string, string]>;
}

interface IndexedSchool {
	name: string;
	key: string;
	place: string;
	country?: string;
}

let loading: Promise<IndexedSchool[]> | null = null;

const keyOf = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/** The list, loaded and indexed once per page. */
export function loadSchools(): Promise<IndexedSchool[]> {
	loading ??= import("./schools.json").then((module) => {
		const data = (module as unknown as { default: SchoolData }).default;
		return [
			...data.cn.map(([name, place]) => ({ name, key: keyOf(name), place })),
			...data.world.map(([name, country]) => ({ name, key: keyOf(name), place: "", country })),
		];
	}).catch((error: unknown) => {
		loading = null;
		throw error;
	});
	return loading;
}

/** Up to `limit` schools matching `query`, prefix matches first. Country
 *  codes are named in `locale`. */
export function matchSchools(schools: readonly IndexedSchool[], query: string, locale: string, limit = 8): SchoolSuggestion[] {
	const q = keyOf(query);
	if (!q) return [];
	const prefix: IndexedSchool[] = [];
	const inner: IndexedSchool[] = [];
	for (const school of schools) {
		const at = school.key.indexOf(q);
		if (at === 0) prefix.push(school);
		else if (at > 0) inner.push(school);
	}
	const byLength = (a: IndexedSchool, b: IndexedSchool) => a.name.length - b.name.length || a.name.localeCompare(b.name);
	prefix.sort(byLength);
	inner.sort(byLength);
	const names = regionNames(locale);
	return [...prefix, ...inner].slice(0, limit).map((school) => ({
		name: school.name,
		place: school.country ? (names?.of(school.country) ?? school.country) : school.place,
	}));
}

function regionNames(locale: string): Intl.DisplayNames | null {
	try {
		return new Intl.DisplayNames([locale], { type: "region" });
	} catch {
		return null;
	}
}
