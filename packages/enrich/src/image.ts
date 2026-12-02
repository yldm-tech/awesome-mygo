import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { type ShotProblem, bannerShotProblem, iconCut, shotProblem, sniffImage } from './source.ts';

// Icons and screenshots as the site keeps them: a 128 px WebP icon filling its square, and a WebP screenshot at most 1200 px wide. The largest icon tile on the site is 96 px, so 128 px keeps it sharp on a high-density display without shipping 256–1024 px source images to small cards. ImageMagick does the work; the runner has it, so the bot needs no image library.

const run = promisify(execFile);
const MAX_BYTES = 10 * 1024 * 1024;
const ICON_MIN = 128;

// ImageMagick 7 is `magick`; the Ubuntu runners ship 6, where the same work is `convert`.
let im: Promise<string> | undefined;
function imageMagick(): Promise<string> {
	im ??= run('magick', ['-version']).then(
		() => 'magick',
		() => 'convert',
	);
	return im;
}

async function magick(args: string[]): Promise<string> {
	const { stdout } = await run(await imageMagick(), args, { timeout: 60_000, maxBuffer: 1024 * 1024 });
	return stdout.trim();
}

// The normalized root mean square difference of two images of the same size, 0 for identical. `compare` reports it on stderr and exits 1 when the images differ, which is an answer here, not a failure.
async function rmse(a: string, b: string): Promise<number> {
	const [cmd, args] = (await imageMagick()) === 'magick' ? ['magick', ['compare']] : ['compare', []];
	let stderr: string;
	try {
		({ stderr } = await run(cmd, [...args, '-metric', 'RMSE', a, b, 'null:'], { timeout: 60_000 }));
	} catch (err) {
		const e = err as { code?: unknown; stderr?: string };
		if (e.code !== 1 || typeof e.stderr !== 'string') throw err;
		stderr = e.stderr;
	}
	const m = /\(([\d.e+-]+)\)/.exec(stderr);
	if (!m) throw new Error(`compare printed no difference: ${stderr.trim()}`);
	return Number(m[1]);
}

// MyGo's default app icon, which `mygo init` draws into resources/icon.png, scaled to 64 px. Compared by pixels rather than bytes, so a MyGo release that encodes it differently is still recognised.
const DEFAULT_ICON = fileURLToPath(new URL('./mygo-default-icon-64.png', import.meta.url));

// Whether the icon is MyGo's default one: an app that kept it is shown with a letter tile on the site.
export async function isDefaultIcon(img: Downloaded): Promise<boolean> {
	return withInput(img, async (input, dir) => {
		const small = join(dir, 'small.png');
		await magick([input, '-resize', '64x64!', '-strip', `png:${small}`]);
		return (await rmse(small, DEFAULT_ICON)) < 0.02;
	});
}

export interface Downloaded {
	bytes: Uint8Array;
	format: 'png' | 'jpeg' | 'webp' | 'gif' | 'avif';
}

// The file at url when it is a supported raster image no larger than 10 MB, judged by its bytes; undefined otherwise.
export async function downloadImage(url: string): Promise<Downloaded | undefined> {
	const img = await fetchImage(url);
	return typeof img === 'string' ? undefined : img;
}

// An image, or why it could not be had, for the report. A server that asks to be asked again within a minute (429 with Retry-After, as GitHub's social preview cards do) is, once.
export async function fetchImage(url: string): Promise<Downloaded | string> {
	let res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30_000) });
	const wait = Number(res.headers.get('retry-after'));
	if (res.status === 429 && wait > 0 && wait <= 60) {
		await new Promise((r) => setTimeout(r, wait * 1000));
		res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30_000) });
	}
	if (!res.ok) return `HTTP ${res.status}`;
	if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) return 'over 10 MB';
	const bytes = new Uint8Array(await res.arrayBuffer());
	if (bytes.length > MAX_BYTES) return 'over 10 MB';
	const format = sniffImage(bytes);
	return format ? { bytes, format } : 'not a PNG, JPEG, WebP, GIF or AVIF';
}

// The fonts a drawn card's text can use, the first that exists: DejaVu on the Ubuntu runners, Helvetica or Arial on a Mac.
const CARD_FONTS = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/System/Library/Fonts/Helvetica.ttc', '/Library/Fonts/Arial.ttf'];

// A screenshot of last resort, drawn here when a project has no image of its own and GitHub's card cannot be had: the owner's avatar over owner/name on a dark ground, at the size of a social preview (1200 × 630), so a card on the site is never blank. Without any of the fonts the label is left out.
export async function writeCard(avatar: Downloaded, label: string, out: string): Promise<void> {
	const font = CARD_FONTS.find((f) => existsSync(f));
	await withInput(avatar, (input) =>
		magick([
			'-size', '1200x630', 'xc:#0b1220',
			'(', input, '-resize', '240x240^', '-gravity', 'center', '-extent', '240x240', ')',
			'-gravity', 'center', '-geometry', '+0-50', '-composite',
			...(font ? ['-font', font, '-fill', '#e6edf3', '-pointsize', '46', '-gravity', 'center', '-annotate', '+0+140', label] : []),
			'-strip', '-quality', '82', '-define', 'webp:method=6', `webp:${out}`,
		]),
	);
}

// A repository card when even the owner's avatar is unavailable, such as a deleted repository owned by a deleted account. It keeps the catalog from rendering an empty media area and is marked as a stand-in by the caller.
export async function writeTextCard(label: string, out: string): Promise<void> {
	const font = CARD_FONTS.find((f) => existsSync(f));
	await magick([
		'-size', '1200x630', 'xc:#0b1220',
		...(font ? ['-font', font, '-fill', '#3fd3f5', '-pointsize', '140', '-gravity', 'center', '-annotate', '+0-60', label.charAt(0).toUpperCase(), '-fill', '#e6edf3', '-pointsize', '46', '-annotate', '+0+105', label] : []),
		'-strip', '-quality', '82', '-define', 'webp:method=6', `webp:${out}`,
	]);
}

// Writes img into dir and returns an ImageMagick input specifier. When ImageMagick itself cannot decode AVIF (such as ImageMagick 6 without an AV1 delegate), falls back to avifdec into a temporary PNG.
async function materializeInput(img: Downloaded, dir: string, stem: string): Promise<string> {
	const file = join(dir, `${stem}.${img.format}`);
	await writeFile(file, img.bytes);
	const spec = `${img.format}:${file}[0]`;
	if (img.format !== 'avif') return spec;
	try {
		await size(spec);
		return spec;
	} catch {
		const png = join(dir, `${stem}.png`);
		await run('avifdec', [file, png], { timeout: 60_000, maxBuffer: 1024 * 1024 });
		return `png:${png}[0]`;
	}
}

// Runs fn on the image written to a temporary file, named with its real format so ImageMagick reads it as nothing else, in a directory fn may also write to.
async function withInput<T>(img: Downloaded, fn: (input: string, dir: string) => Promise<T>): Promise<T> {
	const dir = await mkdtemp(join(tmpdir(), 'enrich-'));
	try {
		const input = await materializeInput(img, dir, 'in');
		return await fn(input, dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

const size = (input: string) => magick(['-ping', input, '-format', '%w %h', 'info:']);

// Top-left pixel color for seamlessly framing a wide README banner into 16:10, falling back to the dark card ground when transparent or unreadable.
async function cornerBackground(input: string): Promise<string> {
	try {
		const txt = await magick([input, '-crop', '1x1+0+0', '+repage', '-depth', '8', 'txt:-']);
		const hex = /#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?/.exec(txt);
		if (!hex) return '#0b1220';
		if (hex[2] && Number.parseInt(hex[2], 16) < 250) return '#0b1220';
		return `#${hex[1]}`;
	} catch {
		return '#0b1220';
	}
}

// Writes the icon to out as the site's 128 px WebP. A macOS icon sits on a plate inside transparent margins with a faint shadow; the box around its mostly opaque pixels is that plate, so the icon is cut to it and centred on a square, as the official icons in apps/web/public/icons are. Returns false for an icon smaller than min; callers use the 128 px default for project icons, while a last-resort owner avatar may opt into upscaling a smaller source.
export async function writeIcon(img: Downloaded, out: string, min = ICON_MIN): Promise<boolean> {
	return withInput(img, async (input) => {
		const [w, h] = (await size(input)).split(' ').map(Number);
		if (Math.min(w, h) < min) return false;
		const { crop, side } = iconCut(await magick([input, '-alpha', 'extract', '-threshold', '50%', '-format', '%@', 'info:']), w, h);
		if (side < min) return false;
		await magick([input, ...(crop ? ['-crop', crop, '+repage'] : []), '-background', 'none', '-gravity', 'center', '-extent', `${side}x${side}`, '-resize', '128x128', '-strip', '-quality', '82', '-define', 'webp:method=6', `webp:${out}`]);
		return true;
	});
}

export type ShotWriteResult = { ok: true; width: number; height: number } | { ok: false; problem: ShotProblem; width: number; height: number };

// Writes the screenshot to out as WebP, scaled down to 1200 px wide when larger, returning its dimensions and whether it passed shotProblem.
export async function writeShotResult(img: Downloaded, out: string): Promise<ShotWriteResult> {
	return withInput(img, async (input) => {
		const [width, height] = (await size(input)).split(' ').map(Number);
		const problem = shotProblem(width, height);
		if (problem) return { ok: false, problem, width, height };
		await magick([input, '-resize', '1200x>', '-strip', '-quality', '82', '-define', 'webp:method=6', `webp:${out}`]);
		return { ok: true, width, height };
	});
}

// Writes the screenshot to out as WebP, scaled down to 1200 px wide when larger, and says 'ok'. An image too narrow to be a screenshot of a desktop window, a square one (an icon or a logo at the top of the README) or a portrait one (a tray panel) is not written: 'narrow', 'square' or 'portrait' says why.
export async function writeShot(img: Downloaded, out: string): Promise<'ok' | ShotProblem> {
	const res = await writeShotResult(img, out);
	return res.ok ? 'ok' : res.problem;
}

// Writes an already-validated landscape screenshot (such as a compact near-square desktop window) to out as WebP.
export async function writeLandscapeShot(img: Downloaded, out: string): Promise<void> {
	await withInput(img, async (input) => {
		await magick([input, '-resize', '1200x>', '-strip', '-quality', '82', '-define', 'webp:method=6', `webp:${out}`]);
	});
}

// Writes a README banner or hero image as a cover WebP: standard-ratio hero images keep their proportions, while wide banners (past 2.4:1) are framed centered on 1200 × 750 with their edge color so 16:10 cards do not clip the sides.
export async function writeBannerShot(img: Downloaded, out: string): Promise<'ok' | ShotProblem> {
	return withInput(img, async (input) => {
		const [width, height] = (await size(input)).split(' ').map(Number);
		const problem = bannerShotProblem(width, height);
		if (problem) return problem;
		if (width / height > 2.4) {
			const bg = await cornerBackground(input);
			await magick([input, '-resize', '1200x750>', '-background', bg, '-gravity', 'center', '-extent', '1200x750', '-strip', '-quality', '82', '-define', 'webp:method=6', `webp:${out}`]);
		} else {
			await magick([input, '-resize', '1200x>', '-strip', '-quality', '82', '-define', 'webp:method=6', `webp:${out}`]);
		}
		return 'ok';
	});
}

// Writes up to three narrow or portrait project screenshots as one landscape contact sheet. Tray apps often document real UI only as tall panels; keeping those panels is more useful than replacing them with a generic repository card.
export async function writeShotCollage(images: readonly Downloaded[], out: string): Promise<boolean> {
	const chosen = images.slice(0, 3);
	if (!chosen.length) return false;
	const dir = await mkdtemp(join(tmpdir(), 'enrich-collage-'));
	try {
		const inputs: string[] = [];
		for (const [i, img] of chosen.entries()) inputs.push(await materializeInput(img, dir, String(i)));
		const [innerW, tileW] = chosen.length === 1 ? [1080, 1100] : chosen.length === 2 ? [540, 560] : [360, 380];
		await magick([
			...inputs.flatMap((input) => ['(', input, '-resize', `${innerW}x660>`, '-background', 'none', '-gravity', 'center', '-extent', `${tileW}x680`, ')']),
			'+append', '-background', '#0b1220', '-gravity', 'center', '-extent', '1200x750', '-strip', '-quality', '82', '-define', 'webp:method=6', `webp:${out}`,
		]);
		return true;
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}
