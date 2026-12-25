"""Measure the canvas, excluding controls, in a 540×1170 five-second Ramp12 sweep."""
import subprocess
import sys


def output(*args):
    return subprocess.check_output(args)


clip = sys.argv[1]
timestamps = output("ffprobe", "-v", "error", "-show_entries",
                    "frame=best_effort_timestamp_time", "-of", "csv=p=0", clip)
times = [float(row.split(b",")[0]) for row in timestamps.splitlines() if row]
pixels = output("ffmpeg", "-v", "error", "-i", clip, "-vf",
                "crop=220:180:60:380,format=gray,setpts=N", "-fps_mode", "passthrough",
                "-f", "rawvideo", "-")
area = 220 * 180
assert len(pixels) == area * len(times)
means = [sum(pixels[i:i+area]) / area for i in range(0, len(pixels), area)]
changes = [times[i] for i in range(1, len(times)) if abs(means[i]-means[i-1]) >= .2]
assert len(changes) >= 2, "No measurable sweep"
print(len(changes), "changes,", len(changes)/5, "per second, longest gap (ms)",
      round(1000 * max(y-x for x, y in zip(changes, changes[1:])), 1))
