import { registerRootComponent } from "expo";
import { probe } from "./apps/mobile/probe.ts";
registerRootComponent(() => null);
probe("kroma-probe-RUN_ID.db")
	.then((stage) => console.info("KROMA_PROBE PASS " + stage))
	.catch((error) => {
		console.error("KROMA_PROBE FAIL", error.name, error.message);
	});
