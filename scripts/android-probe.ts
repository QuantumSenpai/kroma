import {
	readFileSync,
	writeFileSync,
	copyFileSync,
	mkdirSync,
	mkdtempSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
const root = mkdtempSync(join(tmpdir(), "kroma-probe-"));
for (const file of ["package.json", "package-lock.json", "app.json"])
	copyFileSync(join("tools/android-probe", file), join(root, file));
for (const file of [
	"apps/mobile/probe.ts",
	"apps/mobile/storage.ts",
	"tests/storage-probe.ts",
	"packages/contracts/api.ts",
	"packages/contracts/media.ts",
	...["storage", "workspace", "projects", "media", "png"].map(
		(name) => `packages/offline/${name}.ts`,
	),
]) {
	const dest = join(root, file);
	mkdirSync(dirname(dest), { recursive: true });
	copyFileSync(file, dest);
}
writeFileSync(
	join(root, "index.js"),
	readFileSync("tools/android-probe/index.js", "utf8").replace(
		"RUN_ID",
		crypto.randomUUID(),
	),
);
console.log(root);
