import { createApp } from "../apps/api/app.ts";
import { local, signup } from "../packages/test-utils/local.ts";
const { app, close } = createApp(local(), 200, () => {});
const { token } = await signup();
async function request(body?: unknown) {
	const response = await app.request("/v1/projects?limit=5", {
		headers: {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json",
		},
		method: body ? "POST" : "GET",
		body: JSON.stringify(body),
	});
	if (!response.ok) throw Error(`Benchmark failed ${response.status}`);
	return (await response.arrayBuffer()).byteLength;
}
try {
	for (let i = 0; i < 20; i++)
		await request({
			id: crypto.randomUUID(),
			document: { schemaVersion: 1, name: "benchmark", layers: [] },
		});
	for (let i = 0; i < 5; i++) await request();
	const times = [];
	let bytes = 0;
	for (let i = 0; i < 50; i++) {
		const start = performance.now();
		bytes = await request();
		times.push(performance.now() - start);
	}
	times.sort((a, b) => a - b);
	console.log(
		JSON.stringify({
			node: process.version,
			arch: process.arch,
			count: 50,
			bytes,
			p50ms: times[24],
			p95ms: times[47],
		}),
	);
} finally {
	await close();
}
