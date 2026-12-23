import { spawnSync } from "node:child_process";
// CLI success output contains the local keys. Keep it off terminals and CI logs.
const result = spawnSync(
	"supabase",
	[
		"start",
		"-x",
		"studio,realtime,edge-runtime,logflare,vector,imgproxy,supavisor",
	],
	{ stdio: ["ignore", "ignore", "inherit"] },
);
if (result.status !== 0) process.exit(1);
console.log("Local Kroma services started. Run pnpm db:env on first setup.");
