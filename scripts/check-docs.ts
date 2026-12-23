import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const files = globSync("**/*.md", {
	exclude: [
		"**/node_modules/**",
		"**/.git/**",
		"dist/**",
		"**/.turbo/**",
		"**/.pnpm-store/**",
	],
});
const read = (file: string) => readFileSync(file, "utf8");
let links = 0;
let sources = 0;
for (const file of files) {
	const body = read(file);
	const refs = new Map(
		Array.from(body.matchAll(/^\[([^\]]+)\]:\s+(\S+)/gm), (m) => [m[1], m[2]]),
	);
	for (const m of body.matchAll(
		/\[[^\]\n]+\](?:\(([^\s()]+(?:\(\))?)\)|\[([^\]]+)\])/g,
	)) {
		const url = m[1] ?? refs.get(m[2]);
		if (!url) throw Error(`Missing reference in ${file}: ${m[0]}`);
		if (/^https?:/.test(url)) {
			new URL(url);
			sources++;
			continue;
		}
		const target = url.split("#")[0];
		if (
			!existsSync(
				target ? resolve(dirname(file), decodeURIComponent(target)) : file,
			)
		)
			throw Error(`Broken link in ${file}: ${url}`);
		links++;
	}
}
const scripts = JSON.parse(read("package.json")).scripts;
const names = new Set<string>();
for (const [, name] of read("README.md").matchAll(/\bpnpm ([\w:-]+)/g)) {
	if (!name || name === "install" || name === "exec" || /^\d+$/.test(name))
		continue;
	if (!Object.hasOwn(scripts, name))
		throw Error(`Unknown pnpm script: ${name}`);
	names.add(name);
}
console.log(
	`${files.length} Markdown files, ${links} local links, ${sources} HTTP URL syntax checks, ${names.size} README scripts passed`,
);
