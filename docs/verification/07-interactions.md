# Android interaction matrix

Observed on 2026-12-24 in Expo Go 58.0.7, Android 14 ARM64 emulator in airplane mode. Each linked sheet contains actual ADB captures or frames from the screen recording. Read left to right by row. Some sheets combine separate runs. See [setup, checks and limitations](07.md).

| Surface | Actions and observed result | Evidence |
| --- | --- | --- |
| Opening | Cold launch assembled the lavender lowercase k and four bars, followed by the photo and guest actions. Sign in staggered five strips. With all three Android animation scales at zero, the long entrance disappeared. Restored original settings. | [Normal motion frames](studio/open.png) |
| Account | Loopback fixture showed disabled empty submit. Android Back and Back to guest returned to welcome. With no configuration the account action was absent and guest opened offline. Leaving guest mode returned to welcome. No successful online auth tested. | [Login](studio/open.png) · [Default launch](studio/restart.png) |
| Import | Cancel kept the previous project. Selected the synthetic mountain PNG and opened Untitled. Reimported the exported JPEG and WebP as separate photos after the working copy fix. | [Picker and cancellation](studio/projects.png) · [Converted photos](studio/imports.png) |
| Library | Renamed Daybreak, duplicated, confirmed moving just the copy to Trash, restored it and searched for copy. Opened the one match. Both projects remained after restart. | [Library and trash](studio/projects.png) · [Restart](studio/restart.png) |
| Editor | Exposure +1.30 brightened the canvas. Original showed the source, Edits returned to the grade. Undo restored 0, redo restored +1.30. Applied 4:5, rotation, flip and Balance at 75%. | [Canvas and controls](studio/editing.png) |
| Templates | Typed Daybreak, applied Dispatch, changed caption to VOL 07 and applied Horizon. After fixing the default ratio, reopened a new square Dispatch and saw 1:1 selected with both fields intact. A URL was rejected and Android Back returned to the saved design. | [Composition and validation](studio/templates.png) |
| History | Opened eight versions and restored Version 1. Reproduced Undo returning a restored copy to Trash. After correction the restored head had Undo disabled at that boundary and accepted a new design. | [Versions](studio/projects.png) · [Edit after restore](studio/templates.png) · [Regression](../../tests/mobile.test.ts) |
| Settings | Saved Atelier and JPEG. Restart retained name, selected format and JPEG export default. Selecting PNG for one save preserved the default on the next launch. | [Before and after](studio/projects.png) · [Export](studio/delivery.png) |
| Delivery | Saved PNG, square JPEG and WebP. Android chooser displayed the image. Dismissed without selecting a recipient. Verified the corrected square preview against decoded output. | [Export and chooser](studio/delivery.png) · [Actual Gallery file](studio/daybreak.png) |
| Restart | Force-stopped Expo Go, launched without account configuration, reopened guest Daybreak and saved PNG again. After another stop, byte comparison matched the first PNG. | [Offline sequence](studio/restart.png) |
| OPPO Find X9 Pro | **Open**. ADB listed only the emulator at final inspection. Physical airplane-mode import, composition, restart and PNG publication remain unverified. | [07J](../architecture/07-checklist.md) |
