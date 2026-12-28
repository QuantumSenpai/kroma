# 07J · OPPO Find X9 Pro installation · 2026-12-25 UTC

At main 992a3e5, the sandbox blocked the ADB listener. An approved host retry of ~/android-sdk/platform-tools/adb devices -l returned an empty list. This is a diagnostic access limitation. No phone error, installed signer, profile, policy or storage state was observed. No installation attempted. Prior emulator and integrity evidence was supplied by the user.

## Local evidence

Personal Expo build 4154772f-02d6-4140-9cde-c3153680255e. Reviewed apps/mobile/app.json, eas.json, launch.cjs and modules/kroma/android (Gradle, manifest and Share.kt). Local version source, internal standalone APK, launch styling only, no module SDK override. The compiled manifest is authoritative for the generated Expo host.

```sh
a=dist/android/expo-4/Kroma-0.1.3-Android.apk
b=/private/tmp/kroma-r/sdk/build-tools/36.0.0
export JAVA_HOME=/private/tmp/kroma-r/java/Contents/Home
"$b/aapt2" dump badging "$a"
"$b/aapt2" dump xmltree "$a" --file AndroidManifest.xml
"$b/apksigner" verify --print-certs "$a" | grep 'certificate SHA-256'
```

studio.kroma.android 0.1.3 (4), minimum API 24, target 36, no required split or mandatory external uses-library. Six distinct package-prefixed authorities including studio.kroma.android.kroma.images matching Share.kt. Another package claiming one requires device evidence. Native extraction off. Python zipfile and struct inspection of ARM64 ELF program headers found all 23 libraries stored uncompressed with minimum PT_LOAD alignment 16384 bytes each. No static blocker identified.

Expo signing certificate SHA-256 `f6db0b1211dcc751c426f9aed94a899dda3e1fc01dad899810fe81096d2ac293`. The different development signer matters only if that build is installed or retained.

## Resume with an authorized USB phone

Use one connected phone. Inspect locally only. Keep profile names, device identifiers, unrelated logs and private content out of reports.

```sh
adb=~/android-sdk/platform-tools/adb
"$adb" devices -l
"$adb" -d shell 'getprop ro.product.model; getprop ro.build.version.release; getprop ro.build.version.sdk; getprop ro.build.version.opporom; getprop ro.product.cpu.abilist; getconf PAGE_SIZE; df -h /data; am get-current-user'
"$adb" -d shell pm list users | sed -E 's/(UserInfo\{[0-9]+:).*:/\1redacted:/'
"$adb" -d shell dumpsys package studio.kroma.android | grep -E 'versionCode=|versionName=|User [0-9]+:|primaryCpuAbi='
"$adb" -d shell dumpsys user | grep -E 'no_install_apps|no_install_unknown_sources|no_debugging_features'
"$adb" -d logcat -d -b main -b system -v brief | grep -F studio.kroma.android | grep -Ei 'INSTALL_FAILED|INSTALL_PARSE_FAILED|PackageInstaller|PackageManager' | tail -20
```

For each visible user ID, including work or clone profiles, run the following with its numeric ID. A denied query or a retained record without an APK leaves the signer unresolved. Copy only the installed base APK to a private temporary directory on the Mac.

```sh
u=0
"$adb" -d shell pm list packages -u --show-versioncode --user "$u" studio.kroma.android
base=$("$adb" -d shell pm path --user "$u" studio.kroma.android | tr -d '\r' | sed -n 's/^package:\(.*\/base.apk\)$/\1/p')
if [ -n "$base" ]; then
  dir=$(mktemp -d) &&
  "$adb" -d pull "$base" "$dir/base.apk" &&
  "$b/apksigner" verify --print-certs "$dir/base.apk" | grep 'certificate SHA-256'
fi
```

Check the original ColorOS installer message, source app's install permission and any administrator or security warning without changing protections. If available, compare the phone copy's SHA-256 with the supplied APK hash. ADB uses a different installer path and may miss a source-specific refusal.

Stop on signer mismatch, higher installed code, unclear retained state or policy restriction. Preserve the installed app. For unrelated keys, an in-place release needs the installed signer. A separate package would need a verified export and import path for editable projects. Gallery exports alone cannot restore projects. See [Android signing](https://developer.android.com/studio/publish/app-signing).

Only after explicit install approval and confirming the intended existing installation, matching signer, versionCode at most 4, compatible OS and ABI, sufficient storage and permitted policy, run `"$adb" -d install -r --user "$u" "$a"` for the intended user. Capture the exact result. Package code updates can affect other profiles. No uninstall, downgrade, data clearing or protection changes.

Second host ADB check still empty. Shell examples passed zsh -n only. git diff --check and pnpm docs:check passed. No app changes or rebuild. Device acceptance remains open.

## Connected follow-up · 2026-12-26 IST

Authorized USB inspection supersedes the earlier empty listings. OPPO CPH2791, Android 17 (API 37), ColorOS V17.0.0, arm64-v8a, 4096-byte pages, 348 GiB available. Only user 0, no effective user restrictions. No installed or retained studio.kroma.android record in pm list packages -u, pm path or dumpsys package, hence no installed version or signer. No matching provider in dumpsys package providers.

Filtered dumpsys package installs for Kroma only. Three historical successes preceded the failed Chrome/Expo attempt at 01:32:06 IST. Package Manager returned -22, INSTALL_FAILED_VERIFICATION_FAILURE, “Install not allowed” (temporary path omitted). Chrome REQUEST_INSTALL_PACKAGES allowed. Required verifiers from dumpsys package verifiers were com.android.vending and com.oplus.stdsp. The historical error does not attribute the refusal to either service. No matching diagnostic survived in the filtered logcat window. The user saw a generic failure. Original download unavailable for comparison.

User approved a normal fresh install with protections enabled. Checked destination absent, then adb -d push dist/android/expo-4/Kroma-0.1.3-Android.apk /sdcard/Download/Kroma-0.1.3-Android.apk and adb -d shell sha256sum /sdcard/Download/Kroma-0.1.3-Android.apk matched the supplied 8eb0f55be533a025ab8177ca2ba76eb765a7910030e5f5be4a04825cdfbe4c1b. Requested a single manual install through the already permitted file manager, stopping at any warning.

## Resolved on device

My Files → Downloads → Kroma-0.1.3-Android.apk through com.google.android.packageinstaller succeeded. Filtered logcat showed Google VerifyApps returning ALLOW for this attempt. The latest Kroma entry in dumpsys package installs reported mFinalStatus=1, Session installed. dumpsys package studio.kroma.android showed user 0 installed, unsuspended, 0.1.3 (4), arm64-v8a. Pulled only the base APK from pm path into a private Mac temporary directory. shasum -a 256 and apksigner verify --print-certs matched both hashes above exactly.

The original failure was an installer verification refusal. The service and reason for that earlier decision are unknown. Success with My Files does not prove Chrome caused it. No security setting, app code, credential or data changes by the investigator beyond the authorized file transfer and fresh install. No rebuild needed. This does not establish in-place upgrade or offline workflow acceptance.

Checks passed with git diff --check and pnpm docs:check.

## 2026-12-28 · 0.1.7 (8) installation report

EAS Android preview 6dd1b1b6-db39-4419-a242-773f45be9eb2 finished at source revision 3284ef1. Downloaded the official artifact into ignored dist/android/expo-8. Verified with unzip -tq, shasum -a 256, Google apksig 8.9.1 ApkVerifier and aapt2 dump badging. Size 98,866,766 bytes, SHA-256 251b23f8d63908883b3715ee95d693423e2519f713b927423a6eada94656c1f1. Valid v2 signature, same certificate as verified 0.1.3 (4). Package studio.kroma.android, min API 24, target 36, arm64-v8a included.

No device listed by adb devices. The current installed version, downloaded copy and Package Manager reason are unknown. The historical -22 refusal is not evidence of this failure. Preserve existing data and protections. Next check the latest matching package install session on the connected handset.

### USB follow-up · 2026-12-28

Read-only OPPO check. The latest Kroma entry in `adb -d shell dumpsys package installs` at 15:34:41 IST reported -22 INSTALL_FAILED_VERIFICATION_FAILURE, Install not allowed. The originating UID resolved to Chrome with REQUEST_INSTALL_PACKAGES allowed. Android lists Google Play and OPPO verifiers. No attributable verdict was available in the filtered logs.

The matching Downloads APK was saved at 15:34:36 IST and sha256sum matched the verified build 8 artifact exactly. 345 GiB free. No installed or retained package found by pm list packages -u, pm path or dumpsys package. No install, deletion or settings change performed. Next try the verified local file through My Files with normal checks enabled and stop at any warning.
