import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Downloaded, writeBannerShot, writeIcon, writeShotCollage, writeShotResult, writeTextCard } from './image.ts';
import { sniffImage } from './source.ts';

const run = promisify(execFile);
const pixel: Downloaded = {
	bytes: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
	format: 'png',
};
const avifShot: Downloaded = {
	bytes: Buffer.from('AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAANZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAAA+gABAAAAAAAAAFsAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABhdjAxAAAAAA5waXRtAAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgURsAAAAABRpc3BlAAAAAAAAA4QAAAJYAAAAEHBpeGkAAAAAAwwMDAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAABjbWRhdBIACgpZJng5Xa0BDQbhMksSUeHhiGJpppmgBQDPzAxgvggNxmflB9D8d7m3RdPN/S7kZOtbCqPN6h8vNlbN09vtyca3J11MKxxlMH5AUwYBKFXNPNoGTXbiNTI=', 'base64'),
	format: 'avif',
};
const wideBanner: Downloaded = {
	bytes: Buffer.from('iVBORw0KGgoAAAANSUhEUgAABwgAAAJYAQMAAABM6yCVAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAADUExURRQUFxEoZOQAAAAHdElNRQfqDAEXOx+ulE8YAAAAJXRFWHRkYXRlOmNyZWF0ZQAyMDI2LTEyLTAxVDIzOjU5OjMxKzAwOjAwOMiz6AAAACV0RVh0ZGF0ZTptb2RpZnkAMjAyNi0xMi0wMVQyMzo1OTozMSswMDowMEmVC1QAAAAodEVYdGRhdGU6dGltZXN0YW1wADIwMjYtMTItMDFUMjM6NTk6MzErMDA6MDAegCqLAAAAmklEQVR42u3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeDQRzgABauH5ygAAAABJRU5ErkJggg==', 'base64'),
	format: 'png',
};

async function dimensions(file: string): Promise<string> {
	try {
		return (await run('magick', [file, '-format', '%w %h', 'info:'])).stdout.trim();
	} catch {
		return (await run('identify', ['-format', '%w %h', file])).stdout.trim();
	}
}

describe('generated catalog images', () => {
	let dir: string;
	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'enrich-image-test-'));
	});
	afterEach(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	it('draws a project card even without an avatar', async () => {
		const out = join(dir, 'card.webp');
		await writeTextCard('gone/project', out);
		expect(sniffImage(await readFile(out))).toBe('webp');
		expect(await dimensions(out)).toBe('1200 630');
	});

	it('composes at most three project panels into a landscape screenshot', async () => {
		const out = join(dir, 'collage.webp');
		expect(await writeShotCollage([], out)).toBe(false);
		expect(existsSync(out)).toBe(false);
		expect(await writeShotCollage([pixel, pixel, pixel, pixel], out)).toBe(true);
		expect(sniffImage(await readFile(out))).toBe('webp');
		expect(await dimensions(out)).toBe('1200 750');
	});

	it('only upscales a tiny avatar when the caller opts into it', async () => {
		const out = join(dir, 'icon.webp');
		expect(await writeIcon(pixel, out)).toBe(false);
		expect(existsSync(out)).toBe(false);
		expect(await writeIcon(pixel, out, 1)).toBe(true);
		expect(sniffImage(await readFile(out))).toBe('webp');
		expect(await dimensions(out)).toBe('128 128');
	});

	it('decodes AVIF screenshots into WebP', async () => {
		expect(sniffImage(avifShot.bytes)).toBe('avif');
		const out = join(dir, 'avif.webp');
		expect(await writeShotResult(avifShot, out)).toEqual({ ok: true, width: 900, height: 600 });
		expect(sniffImage(await readFile(out))).toBe('webp');
		expect(await dimensions(out)).toBe('900 600');
	});

	it('frames wide README banners into 1200×750 WebP covers', async () => {
		const out = join(dir, 'banner.webp');
		expect(await writeBannerShot(wideBanner, out)).toBe('ok');
		expect(sniffImage(await readFile(out))).toBe('webp');
		expect(await dimensions(out)).toBe('1200 750');
	});
});
