"""On the synthetic 1080x2340 test AVD only, tap Save and read back the new Gallery file."""
import os
from pathlib import Path
import re
import subprocess
import sys
import time

if os.environ.get("ANDROID_SERIAL") != "emulator-5584":
    sys.exit("Select the disposable test emulator")
target = Path(sys.argv[1])
if target.exists():
    sys.exit("Choose a fresh readback path")
uri = "content://media/external/images/media"


def adb(*args):
    return subprocess.check_output(["adb", *args])


def outputs():
    rows = adb("shell", "content", "query", "--uri", uri,
               "--projection", "_id:_size:is_pending:width:height:_display_name")
    return dict(re.findall(rb"_id=(\d+), _size=([1-9]\d*), is_pending=0, width=4000, height=3000, _display_name=Kroma-", rows))


assert b"studio.kroma.android" in next(line for line in adb("shell", "dumpsys", "window").splitlines() if b"mCurrentFocus=" in line)
existing = outputs()
def paths():
    return set(adb("shell","ls","/sdcard/DCIM").splitlines())

before = paths()
start = time.monotonic()
adb("shell", "input", "tap", "540", "2065")
while time.monotonic() - start < 50:
    files = [name for name in paths() - before if re.fullmatch(rb"Kroma-[a-f0-9]{8}[.](png|jpg|webp)", name)]
    if len(files) != 1:
        time.sleep(.01)
        continue
    data = adb("exec-out","cat","/sdcard/DCIM/"+files[0].decode())
    if not data or not (data.endswith(b"IEND\xaeB`\x82") or data.endswith(b"\xff\xd9") or
                        (data.startswith(b"RIFF") and len(data) == 8+int.from_bytes(data[4:8],"little"))):
        continue
    complete = time.monotonic()
    direct = data
    found = outputs()
    added = found.keys() - existing.keys()
    if added:
        visible = time.monotonic()
        assert len(added) == 1
        key = added.pop()
        data = adb("exec-out", "content", "read", "--uri", uri + "/" + key.decode())
        read = time.monotonic()
        assert data == direct and len(data) == int(found[key])
        target.write_bytes(data)
        print("DCIM read ms",round((complete-start)*1000),"MediaStore ms", round((visible-start)*1000), "full readback ms", round((read-start)*1000))
        break
    time.sleep(.025)
else:
    sys.exit("No new complete 4000x3000 output")
