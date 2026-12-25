const { withAndroidStyles } = require("expo/config-plugins");

// Keep the OS launch image static. Opening motion belongs to the existing studio.
module.exports = (config) =>
	withAndroidStyles(config, (mod) => {
		const splash = mod.modResults.resources.style.find(
			(s) => s.$.name === "Theme.App.SplashScreen",
		);
		if (!splash) throw Error("Missing Android launch theme");
		const settings = {
			"android:windowBackground": "@drawable/kroma_launch",
			"android:windowSplashScreenBackground": "#090909",
			"android:windowSplashScreenAnimatedIcon": "@drawable/kroma_mark",
		};
		splash.item = splash.item.filter((entry) => !(entry.$.name in settings));
		for (const [name, value] of Object.entries(settings))
			splash.item.push({ $: { name }, _: value });
		return mod;
	});
