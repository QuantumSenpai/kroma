import {exportFixture,verifyFile} from "../tests/export-fixture.ts"
import {styleReference} from "../tests/styles-fixture.ts";
import {graphicsReference} from "../tests/graphics-reference.ts";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { build } from "vite";
import {check} from "../packages/offline/storage.ts";
import {referenceGrade,photoProbe} from "../tests/photo-probe.ts";
import { png } from "../tests/fixture.ts";

const exportDir = process.env.KROMA_EXPORT_ARCHIVE_DIR;
const importPath = process.env.KROMA_IMPORT_ARCHIVE_PATH;
const importPrefix = process.env.KROMA_IMPORT_ARCHIVE_PREFIX ?? "android";
const peerArchive = importPath
	? [...new Uint8Array(await readFile(importPath))]
	: undefined;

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
const workerBuild=await build({
 configFile:false,logLevel:'error',base:'./',
 worker:{format:'es'},
 build:{write:false,minify:false,lib:{entry:'apps/web/photo.ts',formats:['es'],fileName:()=> 'photo-host.js'}}
});
if(!Array.isArray(workerBuild)||!workerBuild[0])throw Error('worker build failed');
const workerFiles=new Map(workerBuild[0].output.map(file=>[file.fileName,file.type==='asset'?Buffer.from(file.source):Buffer.from(file.code)]));
const graphics=await graphicsReference();
const styles=await styleReference();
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
			const externalRequests: string[] = [];
			const spawnedWorkers: string[] = [];
			const closedWorkers: string[] = [];
			const firstClose = Promise.withResolvers<void>();
			page.on("request", (req) => {
				if (!req.url().startsWith("https://kroma.test/")) {
					externalRequests.push(req.url());
				}
			});
			page.on("worker", (w) => {
				spawnedWorkers.push(w.url());
				w.on("close", () => {
					closedWorkers.push(w.url());
					firstClose.resolve();
				});
			});
			await page.route("**/*",route=>{
 const script=workerFiles.get(new URL(route.request().url()).pathname.slice(1));
 return script?route.fulfill({contentType:'text/javascript',body:script}):route.fulfill({contentType:'text/html',body:'<!doctype html><title>Storage test</title>'});
 });
			await page.goto("https://kroma.test/");
			if (!initial) await page.reload();
			if (await page.evaluate(() => navigator.onLine))
				throw Error("network enabled");
			await page.addScriptTag({ content: script });
			if(initial){
 const bytes=[...png(43)],reference=await photoProbe(bytes);
 const cancelBytes=[...await readFile('tests/fixtures/photo/astronaut.png')];
 const hostUrl="https://kroma.test/photo-host.js";
 const countWorkers=()=>({spawned:spawnedWorkers.length,closed:closedWorkers.length});
 const worker=await page.evaluate(async({bytes,recipe,hostUrl})=>{
 const host=await import(hostUrl) as {processPhoto:(req:{bytes:Uint8Array,recipe:unknown,maxEdge?:number},signal?:AbortSignal)=>Promise<{data:Uint8Array}>};
 const request={bytes:Uint8Array.from(bytes),recipe,maxEdge:64};
 const preAborted=new AbortController();preAborted.abort(Error("pre-aborted"));
 let preRejected=false;try{await host.processPhoto(request,preAborted.signal)}catch{preRejected=true}
 const result=await host.processPhoto(request);
 return {pixels:[...result.data],preRejected};
 },{bytes,recipe:referenceGrade,hostUrl});
 const maxErr=worker.pixels.reduce((m,v,i)=>Math.max(m,Math.abs(v-(reference.pixels?.[i]??0))),0);
 const workerErrs=worker.pixels.map((v,i)=>Math.abs(v-(reference.pixels?.[i]??0))).sort((a,b)=>a-b);
 const p95Err=workerErrs[Math.ceil(.95*workerErrs.length)-1]??0;
 check(externalRequests.length===0,`unexpected external request: ${externalRequests.join(',')}`);
 // Playwright can deliver the close notification after evaluate resolves.
 const deadline=setTimeout(()=>firstClose.reject(Error("worker did not terminate")),5000)
 try{await firstClose.promise}finally{clearTimeout(deadline)}
 const afterFirst=countWorkers();
 check(afterFirst.spawned===1&&spawnedWorkers[0]?.startsWith('https://kroma.test/'),`expected 1 dedicated worker on kroma.test, got ${JSON.stringify(spawnedWorkers)}`);
 check(afterFirst.closed===1,`expected 1 terminated worker after render, got ${afterFirst.closed}`);
 check(worker.preRejected&&worker.pixels.length===reference.pixels?.length&&maxErr<=1&&p95Err<=1,'worker comparison');
 const secondWorker=page.waitForEvent('worker');
 await page.evaluate(async({bytes,recipe,hostUrl})=>{
 const host=await import(hostUrl) as {processPhoto:(req:{bytes:Uint8Array,recipe:unknown,maxEdge?:number},signal?:AbortSignal)=>Promise<{data:Uint8Array}>};
 const stop=new AbortController();
 const task=host.processPhoto({bytes:Uint8Array.from(bytes),recipe,maxEdge:512},stop.signal);
 Reflect.set(globalThis,'__kromaCancel',()=>stop.abort(Error('cancelled')));
 Reflect.set(globalThis,'__kromaPending',task.then(()=>'resolved',(e:unknown)=>e instanceof Error?e.message:String(e)));
 },{bytes:cancelBytes,recipe:{version:1,detail:{blur:12,clarity:1,texture:1,sharpen:1,radius:8}},hostUrl});
 const activeWorker=await secondWorker;
 const closed=new Promise<void>(resolve=>activeWorker.on('close',()=>resolve()));
 const cancelOutcome=await page.evaluate(async()=>{
 Reflect.get(globalThis,'__kromaCancel')();
 return await Reflect.get(globalThis,'__kromaPending');
 });
 await closed;
 check(cancelOutcome==='cancelled',`expected cancelled worker, got ${cancelOutcome}`);
 const afterCancel=countWorkers();
 check(afterCancel.spawned===2&&afterCancel.closed===2,`expected 2 spawned/closed workers, got ${afterCancel.spawned}/${afterCancel.closed}`);
 console.log(browser.version(),`dedicated worker rendering and cancellation passed (workers=${afterCancel.spawned}, max=${maxErr}, p95=${p95Err}, samples=${worker.pixels.length})`);
 for(let i=0;i<4;i++)console.log(browser.version(),"photo CPU",await page.evaluate(async({bytes,pixels})=>Reflect.get(globalThis,"KromaTests").photoProbe(bytes,pixels),{bytes,pixels:reference.pixels}));
 }
			for (const opfs of [true, false]) {
 if(initial)for(const format of ["png","jpeg","webp"]){
 const [download,size]=await Promise.all([page.waitForEvent("download"),page.evaluate(({opfs,bytes,format})=>Reflect.get(globalThis,"KromaTests").verifyExport(opfs,bytes,format),{opfs,bytes:exportFixture,format})])
 const extension=format==="jpeg"?"jpg":format
 check(download.suggestedFilename()==="kroma."+extension,"bad download name")
 const result=verifyFile(await download.path(),extension)
 check(result.bytes===size,"incomplete download")
 console.log(browser.version(),opfs?"OPFS":"Blob","download",extension,result)
 }
 const result=await page.evaluate(async({initial,opfs,bytes,ref})=>Reflect.get(globalThis,"KromaTests").verifyGraphics(initial,opfs,bytes,ref),{initial,opfs,...graphics})
 check(externalRequests.length===0,"unexpected network")
 console.log(browser.version(),opfs?"OPFS":"Blob","graphics",result)
 const styled=await page.evaluate(async({initial,opfs,bytes,ref})=>Reflect.get(globalThis,"KromaTests").verifyStyles(initial,opfs,bytes,ref),{initial,opfs,...styles})
 check(externalRequests.length===0,"unexpected styles network")
 console.log(browser.version(),opfs?"OPFS":"Blob","styles",styled)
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
				await page.evaluate(async ({initial,opfs})=>{
 await Reflect.get(globalThis,"KromaTests").verifySync(initial,opfs)
 },{initial,opfs});
 console.log(browser.version(),opfs?"OPFS":"Blob",initial?"02D paused request preserved":"02D restarted and acknowledged");
				if (initial) {
					await page.evaluate(
						async (args) => {
							await Reflect.get(globalThis, "KromaTests").seed02c(args);
						},
						{ opfs },
					);
					console.log(
						browser.version(),
						opfs ? "OPFS" : "Blob",
						"02C seed history, duplicate, journal, corrupt states and exchange fixture passed",
					);
				} else {
					const out = await page.evaluate(
						async (args) =>
							(await Reflect.get(globalThis, "KromaTests").verify02c(args)) as {
								exported: number[];
								exportedDigest: string;
							},
						{
							opfs,
							...(peerArchive
								? { peerArchive, expectedPeerPrefix: importPrefix }
								: {}),
						},
					);
					if (exportDir) {
						await writeFile(
							join(exportDir, opfs ? "web-opfs.kroma" : "web-blob.kroma"),
							new Uint8Array(out.exported),
						);
					}
					console.log(
						browser.version(),
						opfs ? "OPFS" : "Blob",
						"02C restart recovery, history, archive safety" +
							(peerArchive ? ` and ${importPrefix}->web exchange` : "") +
							` passed (export sha256=${out.exportedDigest.slice(0, 16)}...)`,
					);
				}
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
