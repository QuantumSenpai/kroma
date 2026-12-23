import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { build } from "vite";
import { png } from "../tests/fixture.ts";
const result = await build({
	configFile: false,
	logLevel: "error",
	build: {
		minify: false,
		write: false,
		lib: {
			entry: "tests/browser-fixture.ts",
			formats: ["iife"],
			name: "KromaTests",
		},
	},
});
if (!Array.isArray(result) || !result[0]) throw Error("bundle failed");
const script = result[0].output[0].code;
const profile = await mkdtemp(join(tmpdir(), "kroma-browser-"));
try {
	for (const initial of [true, false]) {
		const context = await chromium.launchPersistentContext(profile, {
			channel: "chrome",
			headless: true,
			offline: true,
		});
		try {
			const browser = context.browser();
			if (!browser) throw Error("missing browser");
			const page = await context.newPage();
			await page.route("**/*", (route) =>
				route.fulfill({
					contentType: "text/html",
					body: "<!doctype html><title>Storage test</title>",
				}),
			);
			await page.goto("https://kroma.test/");
			if (!initial) await page.reload();
			if (await page.evaluate(() => navigator.onLine))
				throw Error("network enabled");
			await page.addScriptTag({ content: script });
			for (const opfs of [true, false]) {
				await page.evaluate(
					async (args) => {
						try {
							await Reflect.get(globalThis, "KromaTests").verify(args);
						} catch (e) {
							throw Error(
								String(e) + " " + (e instanceof Error ? e.stack : ""),
							);
						}
					},
					{ initial, opfs, bytes: [...png()] },
				);
				await page.evaluate(
					async (args) => {
						await Reflect.get(globalThis, "KromaTests").qualify(args);
					},
					{ initial, opfs },
				);
				console.log(
					browser.version(),
					opfs ? "OPFS" : "Blob",
					initial
						? "populated rollback, upgrade, guest and staging"
						: "restart, integrity, collision and account isolation",
					"passed",
				);
				console.log(
					browser.version(),
					opfs ? "OPFS" : "Blob",
					initial ? "upgrade and write" : "reload and recover",
					"passed",
				);
			}
			if (!initial) {
				await page.evaluate(
					async () =>
						await Reflect.get(
							globalThis,
							"KromaTests",
						).checkStorageBoundaries(),
				);
				console.log(
					browser.version(),
					"future schema protection and permission fallback passed",
				);
			}
		} finally {
			await context.close();
		}
	}
} finally {
	await rm(profile, { force: true, recursive: true });
}
