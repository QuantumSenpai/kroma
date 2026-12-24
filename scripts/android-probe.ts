import {
	readFileSync,
	writeFileSync,
	copyFileSync,
	mkdirSync,
	mkdtempSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const is06=process.argv.includes("--06");
const is05=process.argv.includes("--05");
const is04=is06||is05||process.argv.includes("--04");
const is03 = process.argv.includes("--03");
const is02d = process.argv.includes("--02d");
const is02c = process.argv.includes("--02c");
const root = mkdtempSync(join(tmpdir(), "kroma-probe-"));
for (const file of ["package.json", "package-lock.json", "app.json"])
	copyFileSync(join("tools/android-probe", file), join(root, file));

const files = [
	"apps/mobile/probe.ts",
	"apps/mobile/storage.ts",
	"tests/storage-probe.ts",
	"packages/contracts/api.ts",
 "packages/contracts/photo.ts",
	"packages/contracts/media.ts",
 "packages/contracts/scene.ts",
 "packages/contracts/design.ts",
	...["storage", "workspace", "projects", "media", "png"].map(
		(name) => `packages/offline/${name}.ts`,
	),
];
if (is02c||is04) {
	files.push(
		"apps/mobile/probe-02c.ts",
		"tests/recovery-probe.ts",
		"packages/offline/autosave.ts",
		"packages/offline/archive.ts",
	);
}
if(is02d) files.push("tests/sync-probe.ts","packages/offline/sync.ts");
if(is06)files.push("tests/export-probe.ts","apps/mobile/export.ts","apps/mobile/stage.ts","packages/offline/export.ts","packages/offline/encode-png.ts");
if(is05)files.push("tests/styles-probe.ts",...["auto","preset","template"].map(name=>"packages/offline/styles/"+name+".ts"));
if(is04)files.push("tests/graphics-probe.ts","packages/offline/photo/project.ts",...["text","render","layout","fonts/atlas"].map(name=>"packages/offline/graphics/"+name+".ts"));
if(is03||is04) files.push("tests/photo-probe.ts",...["decode","geometry","colour","lut","render"].map(name=>"packages/offline/photo/"+name+".ts"));
for (const file of files) {
	const dest = join(root, file);
	mkdirSync(dirname(dest), { recursive: true });
	copyFileSync(file, dest);
}

const runId = crypto.randomUUID();
if(is06){
 const {exportFixture,portraitFixture}=await import("../tests/export-fixture.ts")
 writeFileSync(join(root,"index.js"),`import {registerRootComponent} from "expo";
import {mobile} from "./apps/mobile/storage.ts";
import {compressAndroid,saveGallery} from "./apps/mobile/export.ts";
import {exportProbe} from "./tests/export-probe.ts";
registerRootComponent(()=>null);
async function run(){
 const spaces=await mobile(()=>null,"kroma-probe-06-${runId}.db");
 try{
 const bytes=${JSON.stringify(exportFixture)};
 for(const format of ["png","jpeg","webp"]){
 const start=Date.now();
 const size=await exportProbe(spaces,bytes,format,compressAndroid,saveGallery);
 console.info("KROMA_06 PASS "+JSON.stringify({format,size,ms:Date.now()-start}));
 }
 const start=Date.now();
 const size=await exportProbe(spaces,${JSON.stringify([...portraitFixture()])},"png",compressAndroid,saveGallery);
 console.info("KROMA_06 PASS "+JSON.stringify({format:"portrait",size,ms:Date.now()-start}));
 }finally{await spaces.close()}
}
run().catch(e=>console.error("KROMA_06 FAIL",e.name,e.message));
`);
}else if(is04){
 const phase=is05?"05":"04"
 const probe=is05?"styles":"graphics"
 const {bytes,ref}=is05?await (await import("../tests/styles-fixture.ts")).styleReference():await (await import("../tests/graphics-reference.ts")).graphicsReference()
 writeFileSync(join(root,"index.js"),`import {registerRootComponent} from "expo";
import {mobile} from "./apps/mobile/storage.ts";
import {${probe}Probe} from "./tests/${probe}-probe.ts";
registerRootComponent(()=>null);
async function run(){
 const spaces=await mobile(()=>null,"kroma-probe-${phase}-${runId}.db");
 try{
 const initial=(await spaces.list()).length===0;
 const result=await ${probe}Probe(spaces,initial,${JSON.stringify(bytes)},${JSON.stringify(ref)});
 console.info("KROMA_${phase} PASS "+JSON.stringify(result));
 }finally{await spaces.close()}
}
run().catch(e=>console.error("KROMA_${phase} FAIL",e.name,e.message));
`);
} else if(is03){
 const {photoProbe}=await import("../tests/photo-probe.ts");
 const {png}=await import("../tests/fixture.ts");
 const bytes=[...png(43)];
 const {pixels}=await photoProbe(bytes);
 writeFileSync(join(root,"index.js"),`import {registerRootComponent} from "expo";
import {photoProbe} from "./tests/photo-probe.ts";
registerRootComponent(()=>null);
(async()=>{for(let i=0;i<4;i++) console.info("KROMA_03 PASS",JSON.stringify(await photoProbe(${JSON.stringify(bytes)},${JSON.stringify(pixels)})))})().catch(e=>console.error("KROMA_03 FAIL",e.message));
`);
} else if (is02d) {
 writeFileSync(join(root,"index.js"),`import {registerRootComponent} from "expo";
import {mobile} from "./apps/mobile/storage.ts";
import {probeOwner,verifySyncRestart} from "./tests/sync-probe.ts";
registerRootComponent(()=>null);
async function run(){
 let principal=probeOwner;
 const spaces=await mobile(()=>principal,"kroma-probe-02d-${runId}.db");
 try{
 const initial=(await spaces.list()).length===0;
 if(initial)principal=null;
 await verifySyncRestart(spaces,initial,()=>{principal=probeOwner});
 console.info("KROMA_PROBE_02D PASS "+(initial?"SEED":"RESTART"));
 }finally{await spaces.close()}
}
run().catch(e=>console.error("KROMA_PROBE_02D FAIL",e.message));
`);
} else if (is02c) {
	const peerPath = process.env.KROMA_PEER_ARCHIVE_PATH;
	const peerPrefix = process.env.KROMA_PEER_ARCHIVE_PREFIX ?? "web-opfs";
	const peerB64 = peerPath ? readFileSync(peerPath).toString("base64") : "";
	writeFileSync(
		join(root, "peer-archive.js"),
		`export const peerArchiveBase64 = ${JSON.stringify(peerB64)};\nexport const expectedPeerPrefix = ${JSON.stringify(peerPrefix)};\n`,
	);
	writeFileSync(
		join(root, "index.js"),
		`import { registerRootComponent } from "expo";
import { probe02c } from "./apps/mobile/probe-02c.ts";
import { peerArchiveBase64, expectedPeerPrefix } from "./peer-archive.js";
registerRootComponent(() => null);
probe02c("kroma-probe-02c-${runId}.db", peerArchiveBase64 || undefined, expectedPeerPrefix)
	.then((res) => {
		console.info("KROMA_PROBE_02C PASS " + res.stage);
		if (res.exportedBase64) {
			console.info("KROMA_02C_DIGEST " + res.exportedDigest);
			const b64 = res.exportedBase64;
			const size = 900;
			for (let i = 0; i < b64.length; i += size) {
				console.info("KROMA_02C_CHUNK " + (i / size) + " " + b64.slice(i, i + size));
			}
			console.info("KROMA_02C_END " + Math.ceil(b64.length / size));
		}
	})
	.catch((error) => {
		console.error("KROMA_PROBE_02C FAIL", error && error.name, error && error.message, error && error.stack);
	});
`,
	);
} else {
	writeFileSync(
		join(root, "index.js"),
		readFileSync("tools/android-probe/index.js", "utf8").replace(
			"RUN_ID",
			runId,
		),
	);
}
console.log(root);
