// What can be learned about a submitted entry from the catalog files and the project's repository, without touching the network: pure functions, so they are tested on their own.

// What an entry is, for its copy: an app, which also has a description besides the one-line summary, or an entry of another category the submission bot files. Articles have no copy to complete.
export type EntryKind = 'app' | 'ui' | 'state' | 'template' | 'ai' | 'plugin';

// The directory under the catalog's data that holds each kind's files, one per entry, named after its slug.
export const ENTRY_DIRS: Record<EntryKind, string> = { app: 'apps', ui: 'ui', state: 'state', template: 'templates', ai: 'ai', plugin: 'plugins' };

// What each kind is, for the model writing its copy.
export const KIND_NAMES: Record<EntryKind, string> = { app: 'an app in the showcase', ui: 'a UI component library, theme or icon set', state: 'a state management library', template: 'a template that MyGo apps start from', ai: 'an AI tool for building MyGo apps (an agent skill, an MCP server or rules for coding agents)', plugin: 'a MyGo plugin' };

// The files in head that base does not have: the entries a branch adds to a directory.
export function addedFiles(base: readonly string[], head: readonly string[]): string[] {
	const known = new Set(base);
	return head.filter((name) => name.endsWith('.json') && !known.has(name)).sort();
}

// The entry files both the base branch and the branch have, which the copy reads as examples of the site's voice: only JSON files, as a directory may hold others, such as the .gitkeep of a category with no entry yet, which is empty and no entry.
export function knownFiles(base: readonly string[], head: readonly string[]): string[] {
	return base.filter((name) => name.endsWith('.json') && head.includes(name));
}

export type Entry = Record<string, unknown>;

// owner/name of the entry's GitHub repository: its `repo` field, or else its link when that is a repository.
export function repoOfEntry(entry: Entry): string | undefined {
	if (typeof entry.repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(entry.repo)) return entry.repo;
	for (const key of ['url', 'docs']) {
		const v = entry[key];
		if (typeof v !== 'string') continue;
		const m = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?]|$)/.exec(v.trim());
		if (m) return `${m[1]}/${m[2]}`;
	}
	return undefined;
}

// The project's own MyGo configuration among the repository's paths: mygo.json, which apps of native UI have, or mygo.config.ts (or .mts, .js, .mjs), which apps with a web frontend have. The shallowest one outside dependencies and examples, so an app kept under app/ is found while a vendored copy of MyGo's examples is not; at the same depth mygo.json first.
export function pickMygoConfig(paths: readonly string[]): string | undefined {
	const skip = /(^|\/)(node_modules|vendor|examples?|testdata|third_party)\//;
	const rank = (p: string) => (p.endsWith('.json') ? 0 : 1);
	const found = paths.filter((p) => /(^|\/)mygo(\.json|\.config\.(ts|mts|js|mjs))$/.test(p) && !skip.test(p));
	found.sort((a, b) => a.split('/').length - b.split('/').length || rank(a) - rank(b) || a.localeCompare(b));
	return found[0];
}

// What a mygo.config.ts or .js says that this package uses, read from its text since it is code: the name and icon when they are written as plain strings. An icon that is not a PNG, JPEG or WebP is macOS's own (an Icon Composer .icon or an .icns), as macos.icon is in mygo.json. Only the first name counts, as a file association has one too.
export function scriptConfig(text: string): { name?: string; icon?: string; macos?: { icon: string } } {
	const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
	const out: { name?: string; icon?: string; macos?: { icon: string } } = {};
	const name = /\bname\s*:\s*(?:(["'`])([^"'`\n]+)\1)?/.exec(code)?.[2]?.trim();
	if (name) out.name = name;
	for (const m of code.matchAll(/\bicon\s*:\s*(["'`])([^"'`\n]+)\1/g)) {
		const icon = m[2].trim();
		if (/\.(png|jpe?g|webp)$/i.test(icon)) out.icon ??= icon;
		else out.macos ??= { icon };
	}
	return out;
}

// A MyGo configuration's fields: mygo.json as JSON, which throws when it is not, and a script configuration as scriptConfig reads it.
export function parseMygoConfig(path: string, text: string): unknown {
	return path.endsWith('.json') ? JSON.parse(text) : scriptConfig(text);
}

// A path relative to a file in the repository, as a path from the repository root; undefined when it leaves the repository.
export function joinRepoPath(fromFile: string, rel: string): string | undefined {
	const parts = fromFile.split('/').slice(0, -1);
	for (const seg of rel.replace(/^\.\//, '').split('/')) {
		if (seg === '' || seg === '.') continue;
		if (seg === '..') {
			if (!parts.length) return undefined;
			parts.pop();
		} else parts.push(seg);
	}
	return parts.join('/');
}

export type IconSource = { path: string } | { macOnly: string } | undefined;

// The app's icon as MyGo builds it (cmd/mygo/config.go): the configuration's `icon`, a square PNG, or else resources/icon.png beside the configuration when it exists, which is where `mygo init` puts MyGo's default icon; the caller tells that one apart by its pixels. An app whose only icon is macos.icon (an Icon Composer .icon, an Assets.car or an .icns) has one of its own that cannot be converted here: { macOnly } names it. undefined when the app has no icon at all.
export function iconOf(configPath: string, mygo: unknown, paths: readonly string[]): IconSource {
	const cfg = (mygo ?? {}) as { icon?: unknown; macos?: { icon?: unknown } };
	if (typeof cfg.icon === 'string' && cfg.icon.trim()) {
		const path = joinRepoPath(configPath, cfg.icon.trim());
		if (path && /\.(png|jpe?g|webp)$/i.test(path)) return { path };
	}
	const fallback = joinRepoPath(configPath, 'resources/icon.png');
	if (fallback !== undefined && paths.includes(fallback)) return { path: fallback };
	const mac = cfg.macos?.icon;
	if (typeof mac === 'string' && mac.trim()) return { macOnly: joinRepoPath(configPath, mac.trim()) ?? mac.trim() };
	return undefined;
}

// The app's icon files in a repository with no MyGo configuration to name one (BunnyBox keeps MyGo as a submodule and its icon in assets/icon-256.png), best first: an icon.png, appicon.png or icon-256.png at the root or in a folder of assets, largest first by the size in its name, and one with no size taken as large. Copies of other projects, examples and tests are passed over.
export function repoIcons(paths: readonly string[]): string[] {
	const name = /^(?:app[-_]?)?icon(?:[-_](\d+)(?:x\d+)?)?\.(?:png|jpe?g|webp)$/i;
	const folder = /^(?:assets|resources|build|icons?|images?|img|static|public|res)$/i;
	const foreign = /(^|\/)(node_modules|third_party|vendor|examples?|testdata|tests?)\//i;
	const size = (p: string) => Number(name.exec(p.split('/').pop() ?? '')?.[1] ?? 1024);
	return paths
		.filter((p) => {
			const parts = p.split('/');
			const file = parts.pop() ?? '';
			return name.test(file) && !foreign.test(p) && parts.every((d) => folder.test(d) || /^(?:app|desktop|mygo|src)$/i.test(d));
		})
		.sort((a, b) => size(b) - size(a) || a.split('/').length - b.split('/').length || a.localeCompare(b));
}

// Where to cut an icon, from ImageMagick's box (%@, "WxH+X+Y") around its mostly opaque pixels: a macOS icon's plate inside its transparent margins. An icon with no transparency at all gives an empty box (0x0), and is kept whole, as is one whose box cannot be read. side is the square the icon is centred on.
export function iconCut(box: string, width: number, height: number): { crop?: string; side: number } {
	const m = /^(\d+)x(\d+)\+(\d+)\+(\d+)$/.exec(box.trim());
	const [w, h] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
	return w > 0 && h > 0 ? { crop: box.trim(), side: Math.max(w, h) } : { side: Math.max(width, height) };
}

// Whether an image's width and height are close enough to make it square: an app icon or a logo, not a screenshot of a desktop window.
export function isSquarish(width: number, height: number): boolean {
	return width > 0 && height > 0 && Math.max(width, height) / Math.min(width, height) < 1.15;
}

// Whether an image is far wider than a window, as a banner or a row of links is (LunaBox's QQ group strip is 720×240); a desktop window rarely runs past 2.4 to 1.
export function isBanner(width: number, height: number): boolean {
	return width > 0 && height > 0 && width / height > 2.4;
}

// Whether an image is taller than it is wide, such as a tray panel or a phone screen. The app page draws its screenshot at the column's full width, so a portrait one runs far taller than the window; a README usually has a window further down.
export function isPortrait(width: number, height: number): boolean {
	return width > 0 && height > width;
}

// ---- screenshots ----

// A file of a repository's branch as raw.githubusercontent.com serves it.
export const rawUrl = (repo: string, branch: string, path: string) => `https://raw.githubusercontent.com/${repo}/${branch}/${path.split('/').map(encodeURIComponent).join('/')}`;

// The narrowest image taken as a screenshot of a desktop window.
export const SHOT_MIN_WIDTH = 600;

export type ShotProblem = 'narrow' | 'square' | 'portrait' | 'banner';

// Why an image of this size is not a screenshot of a desktop window, or undefined when it can be one: under SHOT_MIN_WIDTH wide, square (an icon or a logo), taller than wide (a tray panel or a phone), or a banner. The submission workflow, the site's form and its Worker all judge by this.
export function shotProblem(width: number, height: number): ShotProblem | undefined {
	if (width < SHOT_MIN_WIDTH) return 'narrow';
	if (isSquarish(width, height)) return 'square';
	if (isPortrait(width, height)) return 'portrait';
	if (isBanner(width, height)) return 'banner';
	return undefined;
}

// Why an image cannot stand in as a README banner/hero cover: same width and landscape checks as shotProblem, but allows wide 3:1–4:1 README banners while still rejecting ultra-thin divider strips.
export function bannerShotProblem(width: number, height: number): ShotProblem | undefined {
	if (width < SHOT_MIN_WIDTH) return 'narrow';
	if (isSquarish(width, height)) return 'square';
	if (isPortrait(width, height)) return 'portrait';
	if (width > 0 && height > 0 && width / height > 4) return 'banner';
	return undefined;
}

// A compact landscape desktop window whose aspect ratio is slightly under 1.15 (such as Debris's 2224×1954 window) and not a 1:1 icon.
export function isNearSquareWindow(width: number, height: number): boolean {
	return width >= SHOT_MIN_WIDTH && width > height && width / height >= 1.05;
}

// Whether an image is a real UI panel suitable for a side-by-side contact sheet (writeShotCollage): a portrait tray/mobile panel or a small landscape window, never a tiny badge or exact 1:1 icon. When allowNearSquare is set (alongside a clearly portrait panel), slightly taller-than-wide detail panels such as 712×756 qualify too.
export function isCollagePanel(width: number, height: number, allowNearSquare = false): boolean {
	if (width <= 0 || height <= 0) return false;
	if (height > width && width >= 240 && height >= 240 && height / width >= 1.15 && height / width <= 3.5) return true;
	if (width >= 300 && width < SHOT_MIN_WIDTH && height >= 200 && width / height >= 1.15 && width / height <= 2.4) return true;
	if (allowNearSquare && height > width && width >= 300 && height >= 300) return true;
	return false;
}

// What an image the form takes may be: a PNG, JPEG or WebP of at most this many bytes.
export const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

// Where the site's bot puts a screenshot a visitor uploaded with the form, on the pull request's branch: the submission workflow turns it into the site's WebP in apps/web/public/shots and removes it.
export const STAGED_SHOTS = 'submissions';
export const stagedShot = (slug: string, format: 'png' | 'jpeg' | 'webp') => `${STAGED_SHOTS}/${slug}.${format === 'jpeg' ? 'jpg' : format}`;

// The staged screenshot of slug among the files of STAGED_SHOTS, if there is one.
export function stagedShotOf(files: readonly string[], slug: string): string | undefined {
	const file = files.find((f) => new RegExp(`^${slug.replace(/[^a-z0-9-]/g, '')}\\.(png|jpg|webp)$`).test(f));
	return file ? `${STAGED_SHOTS}/${file}` : undefined;
}

// Where a repository's screenshots may be, in the order they are tried, each source with how many of its images are tried: the README's images, as the project picked them to show itself, then the images in its screenshot folders, which a project with none in its README often keeps for its website. An image is listed once; the caller passes over those named as artwork (isArtwork).
export function repoShotSources(r: { repo: string; branch: string; paths: readonly string[]; readme?: { path: string; text: string } }): { from: string; urls: string[]; tries: number }[] {
	const seen = new Set<string>();
	const keep = (u: string | undefined): u is string => !!u && !seen.has(u) && !!seen.add(u);
	return [
		{ from: 'the README', urls: r.readme ? readmeImages(r.readme.text).map((src) => resolveImage(src, r.repo, r.branch, (r.readme as { path: string }).path)).filter(keep) : [], tries: 8 },
		{ from: 'a screenshot folder in the repository', urls: repoScreenshots(r.paths).map((p) => rawUrl(r.repo, r.branch, p)).filter(keep), tries: 6 },
		{ from: 'another likely screenshot file in the repository', urls: repoLikelyScreenshots(r.paths).map((p) => rawUrl(r.repo, r.branch, p)).filter(keep), tries: 12 },
	];
}

// The screenshot link a visitor gave in the site's form, from the pull request the bot opened: submissionBody in packages/catalog writes it as <!-- submitted-screenshot: URL --> on a line of its own. Only such a line counts, so a marker inside the entry's JSON above it, where every line starts with a space or a brace, is not taken for the visitor's link. Lines are split at \n only: a regular expression's multiline mode also starts a line after U+2028, which JSON.stringify leaves as it is in a string. The link is checked again with the form's rule (https, no space, quote, backtick or angle bracket), as the body could have been edited since.
export function submittedScreenshot(body: string | null | undefined): string | undefined {
	const url = (body ?? '')
		.split(/\r?\n/)
		.map((line) => /^<!-- submitted-screenshot: (\S+) -->$/.exec(line)?.[1])
		.find((u) => u !== undefined);
	return url && url.length <= 300 && /^https:\/\/[^\s<>"'`]+$/.test(url) ? url : undefined;
}

// Images in the repository's screenshot folders (screenshots/, screenshot/, screens/ or shots/, at any depth), for an app whose README shows none that fits: a project often keeps them for its website instead (popMind's are in website/public/shots/en/). Folders for English come first where there are folders per language, then the rest in path order.
export function repoScreenshots(paths: readonly string[]): string[] {
	const inFolder = /(^|\/)(screenshots?|screens|shots)\//i;
	const image = /\.(png|jpe?g|webp|gif|avif)$/i;
	const english = (p: string) => (/\/en(-[a-z]+)?\//i.test(p) ? 0 : 1);
	return paths.filter((p) => inFolder.test(p) && image.test(p) && !p.includes('node_modules/')).sort((a, b) => english(a) - english(b) || a.localeCompare(b));
}

// Likely window images outside a folder literally called screenshots. Many projects keep them under docs/assets, a website's public directory or UI baseline fixtures and call them preview, demo, overview, dashboard or similar. The name must say what the image is likely to show, and branding and small UI assets are excluded; dimensions are still checked by firstShot before one is used.
export function repoLikelyScreenshots(paths: readonly string[]): string[] {
	const image = /\.(png|jpe?g|webp|gif|avif)$/i;
	const skipFolder = /(^|\/)(node_modules|vendor|third_party|dist|build)(\/|$)/i;
	const branding = /(^|[-_.\/])(icons?|logos?|favicons?|badges?|avatars?|emojis?|flags?|brands?|banners?|heroes?|covers?|splash|social|og[-_.]?images?|backdrops?|backgrounds?|wallpapers?|tray|marks?)([-_.\/]|$)/i;
	const likely = /(^|[-_.])(screenshots?|screen[-_.]?shots?|previews?|demos?|showcases?|windows?|overviews?|dashboards?|galleries?|interfaces?|pages?|modes?|activities?|pictures?|settings|home|main|ui)([-_.0-9]|$)/i;
	const english = (p: string) => (/\/en(-[a-z]+)?\//i.test(p) ? 0 : 1);
	// Prefer a complete window or dashboard over the small icon and menu-bar previews that design repositories often keep by the dozen. Dimensions are unknown until download, so a useful name gets the first attempts.
	const preferred = [/screens?hot/i, /window/i, /dashboard/i, /\bmain\b/i, /\bhome\b/i, /settings/i, /overview/i, /interface/i, /showcase/i, /demo/i, /preview/i, /pages?/i, /gallery/i, /activities?/i, /modes?/i, /pictures?/i, /(^|[-_.])ui([-_.0-9]|$)/i];
	const rank = (p: string) => {
		const file = p.slice(p.lastIndexOf('/') + 1);
		const found = preferred.findIndex((pattern) => pattern.test(file));
		return found < 0 ? preferred.length : found;
	};
	return paths
		.filter((p) => image.test(p) && !skipFolder.test(p) && !branding.test(p) && likely.test(p.slice(p.lastIndexOf('/') + 1)))
		.sort((a, b) => rank(a) - rank(b) || english(a) - english(b) || a.localeCompare(b));
}

// The values a field may take in one of the catalog's schemas (properties.<field>.enum), such as an app's categories in app.schema.json.
export function schemaEnum(schema: unknown, field: string): string[] {
	const values = (schema as { properties?: Record<string, { enum?: unknown } | undefined> })?.properties?.[field]?.enum;
	return Array.isArray(values) ? values.filter((v): v is string => typeof v === 'string') : [];
}

// A field the model picks from the values its schema allows.
export type ChoiceField = 'category' | 'group' | 'tag' | 'surface' | 'type';

// What the values of each field mean, for the model picking one; the same words as the discover workflow's triage.
export const CHOICE_HINTS: Record<ChoiceField, string> = {
	category: 'the one that best says what the app is for',
	group: "the showcase's group that best says what the app is for: agents for tools for AI coding agents (terminals and workspaces for them, their usage, quotas and skills); dev for other developer tools (Git, editors, terminals, SSH, databases, API clients, cloud storage); ai for AI assistants (chat clients, writing, translation, voice input, local models); network for proxy and VPN clients; notes for notes, documents and reading (Markdown, PDF, OCR, RSS); system for system and file utilities (cleaning, files, clipboard, screenshots, remote desktop, menu bar tools); devices for hardware and the smart home (chargers, monitors, peripherals, Home Assistant); media for music, video, audio and images; game for games and their launchers; chat for messaging, mail and notifications",
	tag: 'theme for a component library or theme, retro for one in a retro style, icons for an icon set',
	surface: 'web when it serves web pages (a JavaScript package) or, for a template, starts apps whose windows show a web frontend; native when it works with or starts apps of the native UI (Go); both when it has a part for each',
	type: 'skill for an agent skill (a SKILL.md), mcp for an MCP server or library, rules for instructions for coding agents (AGENTS.md, Cursor rules), other for anything else',
};

// The operating systems an app may list, in the order the catalog keeps them (APP_PLATFORMS in packages/catalog). The site's form never asks which an app runs on and writes the three desktop ones (DESKTOP_PLATFORMS, buildEntry), and the discover workflow writes none, which the catalog's check rejects.
export const APP_PLATFORMS = ['win', 'linux', 'mac', 'android', 'ios'] as const;
export const DESKTOP_PLATFORMS = ['win', 'linux', 'mac'] as const;

// Whether the entry's platforms still hold what the form writes without asking, the three desktop ones, or are missing, as in an entry the discover workflow adds.
export function platformsAtDefault(entry: Entry): boolean {
	const list = entry.platforms;
	if (list === undefined) return true;
	return Array.isArray(list) && list.length === DESKTOP_PLATFORMS.length && DESKTOP_PLATFORMS.every((p) => list.includes(p));
}

// What the model picks along with the copy: the fields the site's form fills in without asking (buildEntry in packages/catalog), as long as they still hold its default. An app's showcase group, which the form leaves out unless its author picked one (its schema.org category then follows from the group), and its platforms, which the form sets to the three desktop ones (platformsAtDefault); a UI library's tag and surface, which it sets to theme and native; a template's surface, which it sets to native; an AI tool's type, which it sets to skill; a plugin's surface, which it sets to web; and the tags of a state management library (just state), a template (just template), an AI tool (just ai) and a plugin (none). An entry the discover workflow adds was triaged with these already, and one still at the default is only picked again.
export function formDefaults(kind: EntryKind, entry: Entry): { choices: ChoiceField[]; tags: boolean; platforms: boolean } {
	const tags = Array.isArray(entry.tags) ? entry.tags : [];
	const at = (field: ChoiceField, def?: string) => (entry[field] === undefined || entry[field] === def ? [field] : []);
	switch (kind) {
		case 'app':
			return { choices: at('group'), tags: false, platforms: platformsAtDefault(entry) };
		case 'ui':
			return { choices: [...at('tag', 'theme'), ...at('surface', 'native')], tags: false, platforms: false };
		case 'state':
			return { choices: [], tags: tags.length === 0 || (tags.length === 1 && tags[0] === 'state'), platforms: false };
		case 'template':
			return { choices: at('surface', 'native'), tags: tags.length === 0 || (tags.length === 1 && tags[0] === 'template'), platforms: false };
		case 'ai':
			return { choices: at('type', 'skill'), tags: tags.length === 0 || (tags.length === 1 && tags[0] === 'ai'), platforms: false };
		case 'plugin':
			return { choices: at('surface', 'web'), tags: tags.length === 0, platforms: false };
	}
}

// The platforms the model gave, as the catalog keeps them: only win, linux, mac, android and ios, each once, in APP_PLATFORMS order; empty when it gave none of them.
export function cleanPlatforms(platforms: readonly string[]): string[] {
	const given = new Set(platforms.map((p) => p.trim().toLowerCase()));
	return APP_PLATFORMS.filter((p) => given.has(p));
}

// Sets the app's platforms in place, right after its kind as the form writes them, since the entry is written back in its key order.
export function setPlatforms(entry: Entry, platforms: readonly string[]): void {
	const fields = Object.entries(entry).filter(([k]) => k !== 'platforms');
	for (const k of Object.keys(entry)) delete entry[k];
	for (const [k, v] of fields) {
		entry[k] = v;
		if (k === 'kind') entry.platforms = [...platforms];
	}
	if (!('platforms' in entry)) entry.platforms = [...platforms];
}

// Up to four tags as the site keeps them: lowercase words, each once.
export function cleanTags(tags: readonly string[]): string[] {
	return [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 4);
}

// The homepage a repository's settings give, as an entry's homepage: an https link that is not the repository itself.
export function homepageOf(homepage: string | null | undefined, repo: string): string | undefined {
	const h = homepage?.trim();
	if (!h?.startsWith('https://')) return undefined;
	try {
		const u = new URL(h);
		if (u.hostname === 'github.com' && u.pathname.replace(/\/+$/, '').toLowerCase() === `/${repo.toLowerCase()}`) return undefined;
	} catch {
		return undefined;
	}
	return h;
}

// Records that one of the entry's images stands in until the project gives its own (the catalog's provisional field), in a fixed order, once.
export function markProvisional(entry: Entry, image: 'icon' | 'screenshot'): void {
	const list = Array.isArray(entry.provisional) ? (entry.provisional as string[]) : [];
	entry.provisional = [...new Set([...list, image])].sort();
}

// Sets the entry's group in place, right after its category or else its kind, as in the files written by hand, since the entry is written back in its key order.
export function setGroup(entry: Entry, group: string): void {
	const after = 'category' in entry ? 'category' : 'kind';
	const fields = Object.entries(entry).filter(([k]) => k !== 'group');
	for (const k of Object.keys(entry)) delete entry[k];
	for (const [k, v] of fields) {
		entry[k] = v;
		if (k === after) entry.group = group;
	}
	if (!('group' in entry)) entry.group = group;
}

// Sets the entry's category in place, right after kind as in the files written by hand, since the entry is written back in its key order.
export function setCategory(entry: Entry, category: string): void {
	const fields = Object.entries(entry).filter(([k]) => k !== 'category');
	for (const k of Object.keys(entry)) delete entry[k];
	for (const [k, v] of fields) {
		entry[k] = v;
		if (k === 'kind') entry.category = category;
	}
	if (!('category' in entry)) entry.category = category;
}

export const SITE_LANGS = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko'] as const;

// Whether a text field has a non-empty string in every site language, as one written by hand or completed before does.
export function hasAllLanguages(text: unknown): boolean {
	if (!text || typeof text !== 'object') return false;
	const t = text as Record<string, unknown>;
	return SITE_LANGS.every((l) => typeof t[l] === 'string' && (t[l] as string).trim() !== '');
}

export type Caps = Partial<Record<(typeof SITE_LANGS)[number], number>>;

// The longest text each language has in a field of the example entries: the length new copy should keep within, as hand-written entries set it.
export function lengthCaps(examples: readonly Entry[], field: 'summary' | 'description'): Caps {
	const caps: Caps = {};
	for (const e of examples) {
		const t = e[field] as Record<string, unknown> | undefined;
		for (const l of SITE_LANGS) {
			const v = t?.[l];
			if (typeof v === 'string') caps[l] = Math.max(caps[l] ?? 0, [...v].length);
		}
	}
	return caps;
}

// The languages in which text runs more than a tenth past its cap, as "en 580/405".
export function overCaps(text: Record<string, string>, caps: Caps): string[] {
	return SITE_LANGS.flatMap((l) => {
		const cap = caps[l];
		const len = typeof text[l] === 'string' ? [...text[l]].length : 0;
		return cap && len > cap * 1.1 ? [`${l} ${len}/${cap}`] : [];
	});
}

// The columns a search result gives a page's description, which the catalog's checks hold every app page's description to.
export const SNIPPET_WIDTH = 160;

// Display width as search results measure it, and as the catalog's checks do: CJK, kana, Hangul and full-width forms take two columns.
export function displayWidth(s: string): number {
	return Array.from(s).reduce((w, c) => w + (/[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(c) ? 2 : 1), 0);
}

// The sentence that follows an app's summary in its page's meta description, in each site language, with the author's name already in it (app_desc_tail in packages/catalog/locales).
export type Tails = Partial<Record<(typeof SITE_LANGS)[number], string>>;

// An app page's meta description, put together as appDescription in packages/catalog/src/translate.ts does, which this package cannot import: the summary, then the tail, with a space between unless the summary ends in a full-width stop.
export function snippetOf(summary: string, tail: string): string {
	return `${summary}${summary.endsWith('。') ? '' : ' '}${tail}`;
}

// The columns each language's tail leaves the summary. The tail holds the author's name, so a long name leaves less than the longest example's summary takes; the space before the tail is counted, which a summary ending in a full-width stop gets back.
export function summaryRoom(tails: Tails): Caps {
	const room: Caps = {};
	for (const l of SITE_LANGS) {
		const tail = tails[l];
		if (tail !== undefined) room[l] = Math.max(0, SNIPPET_WIDTH - displayWidth(snippetOf('', tail)));
	}
	return room;
}

// The languages in which a summary and its tail are together wider than a search result shows, as "en 164/160". Unlike overCaps this allows nothing past the limit, as the catalog's checks allow nothing.
export function overSnippet(summary: Record<string, string>, tails: Tails): string[] {
	return SITE_LANGS.flatMap((l) => {
		const tail = tails[l];
		if (tail === undefined || typeof summary[l] !== 'string') return [];
		const w = displayWidth(snippetOf(summary[l], tail));
		return w > SNIPPET_WIDTH ? [`${l} ${w}/${SNIPPET_WIDTH}`] : [];
	});
}

// The app's name as its MyGo configuration spells it, when the submitted name is the same word in other letter case: the form offers the repository's name (myskills), while the app calls itself MySkills. A name the visitor chose differently is kept, and so is any name when the configuration's is all lower case, which is more often the executable's name than how the app writes itself (collate, where its README and site say Collate).
export function appNameFrom(submitted: string, mygo: unknown): string | undefined {
	const name = (mygo as { name?: unknown } | null)?.name;
	if (typeof name !== 'string' || name === submitted || name === name.toLowerCase()) return undefined;
	return name.trim().toLowerCase() === submitted.trim().toLowerCase() ? name.trim() : undefined;
}

// Image sources in a README, in the order they appear: Markdown images and HTML <img> tags.
export function readmeImages(md: string): string[] {
	const out: { at: number; src: string }[] = [];
	for (const m of md.matchAll(/!\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^)\s]+))(?:\s+"[^"\n]*")?\s*\)/g)) out.push({ at: m.index, src: m[1] ?? m[2] });
	for (const m of md.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) out.push({ at: m.index, src: m[1] });
	return out.sort((a, b) => a.at - b.at).map((x) => x.src);
}

// Badges and other images that are never a screenshot of the app.
const NOT_A_SHOT = /(^|\.)(img\.shields\.io|badge\.fury\.io|badgen\.net|codecov\.io|goreportcard\.com|pkg\.go\.dev|deepwiki\.com)$/;

// Whether an image's path says it is not a screenshot of the app: a hero image, banner, cover, logo or social preview, which a README often puts first (LunaBox's screenshot/hero.png), a file under a branding, icon or design-reference directory, or a link to a community, a sponsor page or a QR code.
export function isArtwork(url: string): boolean {
	const parts = url.split(/[?#]/)[0].toLowerCase().split('/').filter(Boolean);
	const file = parts.pop() ?? '';
	const words = file.replace(/\.[a-z0-9]+$/, '').split(/[-_.\s]+/);
	const art = ['hero', 'banner', 'cover', 'logo', 'og', 'social', 'community', 'qq', 'telegram', 'discord', 'wechat', 'weixin', 'sponsor', 'sponsors', 'donate', 'qr', 'qrcode', 'badge'];
	const artFolders = /(^|[-_.])(?:brand(?:ing)?|icons?|logos?|badges?|avatars?|social|references?)([-_.]|$)/;
	return parts.some((part) => artFolders.test(part)) || words.some((w) => art.includes(w));
}

// Whether an image should never be used even as a README banner/hero fallback: icons, logos, badges, avatars, community/sponsor links, QR codes or design references.
export function isExcludedFromBanner(url: string): boolean {
	const parts = url.split(/[?#]/)[0].toLowerCase().split('/').filter(Boolean);
	const file = parts.pop() ?? '';
	const words = file.replace(/\.[a-z0-9]+$/, '').split(/[-_.\s]+/);
	const nope = ['icon', 'icons', 'logo', 'badge', 'avatar', 'community', 'qq', 'telegram', 'discord', 'wechat', 'weixin', 'sponsor', 'sponsors', 'donate', 'qr', 'qrcode'];
	const nopeFolders = /(^|[-_.])(?:icons?|logos?|badges?|avatars?|references?)([-_.]|$)/;
	return parts.some((part) => nopeFolders.test(part)) || words.some((w) => nope.includes(w));
}

// README images that may serve as a banner/hero cover fallback when a repository has no window screenshot or custom social preview, in README order, each once.
export function readmeBannerUrls(r: { repo: string; branch: string; readme?: { path: string; text: string } }): string[] {
	if (!r.readme) return [];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const src of readmeImages(r.readme.text)) {
		const url = resolveImage(src, r.repo, r.branch, r.readme.path);
		if (!url || seen.has(url) || isExcludedFromBanner(url)) continue;
		seen.add(url);
		out.push(url);
	}
	return out;
}

const encodeSegment = (seg: string): string => {
	try {
		return encodeURIComponent(decodeURIComponent(seg));
	} catch {
		return encodeURIComponent(seg);
	}
};

// Where to download a README image from: a link inside the repository becomes its raw file on the default branch, a link elsewhere is kept as long as it is https. SVGs, badges and workflow status images are skipped.
export function resolveImage(src: string, repo: string, branch: string, readmePath: string): string | undefined {
	const s = src.trim();
	if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !s.startsWith('https://')) return undefined;
	if (/\.svg(?:[?#]|$)/i.test(s) || /\/badge(\.svg)?(?:[?#]|$)/i.test(s)) return undefined;
	if (s.startsWith('https://')) {
		const url = new URL(s);
		if (NOT_A_SHOT.test(url.hostname)) return undefined;
		// github.com/<owner>/<name>/blob/<ref>/<path> is an HTML page; its raw file is what can be downloaded.
		const blob = /^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/.exec(url.pathname);
		if (url.hostname === 'github.com' && blob) return `https://raw.githubusercontent.com/${blob[1]}/${blob[2]}/${blob[3]}`;
		return url.href;
	}
	if (s.startsWith('//') || s.startsWith('#')) return undefined;
	const rel = s.split(/[?#]/)[0];
	const path = rel.startsWith('/') ? rel.slice(1) : joinRepoPath(readmePath, rel);
	return path ? `https://raw.githubusercontent.com/${repo}/${branch}/${path.split('/').map(encodeSegment).join('/')}` : undefined;
}

// The image format from a file's first bytes. Only these formats are handed to ImageMagick, whatever the server or the file name claims. A GIF is read at its first frame, so a project's animated UI demo can supply a still screenshot.
export function sniffImage(bytes: Uint8Array): 'png' | 'jpeg' | 'webp' | 'gif' | 'avif' | undefined {
	const at = (i: number, ...b: number[]) => b.every((x, j) => bytes[i + j] === x);
	if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
	if (at(0, 0xff, 0xd8, 0xff)) return 'jpeg';
	if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'webp';
	if (at(0, 0x47, 0x49, 0x46, 0x38) && (at(4, 0x37, 0x61) || at(4, 0x39, 0x61))) return 'gif';
	// ISO BMFF ftyp box whose major or compatible brand is avif or avis.
	if (bytes.length >= 12 && at(4, 0x66, 0x74, 0x79, 0x70)) {
		const size = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
		const end = Math.min(size >= 12 ? size : bytes.length, bytes.length, 64);
		const isAvifBrand = (i: number) => at(i, 0x61, 0x76, 0x69, 0x66) || at(i, 0x61, 0x76, 0x69, 0x73);
		if (isAvifBrand(8)) return 'avif';
		for (let i = 16; i + 4 <= end; i += 4) if (isAvifBrand(i)) return 'avif';
	}
	return undefined;
}
