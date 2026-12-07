/** ISO 3166-1 alpha-2 regions people live in (the uninhabited ones left
 *  out), named per display language with Intl.DisplayNames. */
const REGION_CODES = (
	"AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ " +
	"CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
	"GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP " +
	"KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ " +
	"NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
	"SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ " +
	"UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW"
).split(" ");

/** The step's language (its English name, as the agent writes it) → a
 *  locale for the country names. Unknown languages read as English. */
const LANGUAGE_LOCALES: Record<string, string> = {
	english: "en", chinese: "zh", "simplified chinese": "zh-Hans", "traditional chinese": "zh-Hant", japanese: "ja", korean: "ko",
	spanish: "es", french: "fr", german: "de", italian: "it", portuguese: "pt", russian: "ru", arabic: "ar", hindi: "hi",
	vietnamese: "vi", thai: "th", indonesian: "id", turkish: "tr", dutch: "nl", polish: "pl", ukrainian: "uk",
};

export function localeForLanguage(language: string | undefined): string {
	return LANGUAGE_LOCALES[(language ?? "").trim().toLowerCase()] ?? "en";
}

export interface CountryOption {
	code: string;
	/** Shown in the picker, in the step's language. */
	label: string;
	/** Sent to the agent: always the English name. */
	english: string;
}

const cache = new Map<string, CountryOption[]>();

export function countryOptions(locale: string): CountryOption[] {
	const hit = cache.get(locale);
	if (hit) return hit;
	const english = new Intl.DisplayNames(["en"], { type: "region" });
	let local: Intl.DisplayNames;
	try { local = new Intl.DisplayNames([locale], { type: "region" }); }
	catch { local = english; }
	const collator = new Intl.Collator(locale);
	const options = REGION_CODES
		.map((code) => ({ code, label: local.of(code) ?? code, english: english.of(code) ?? code }))
		.sort((a, b) => collator.compare(a.label, b.label));
	cache.set(locale, options);
	return options;
}
