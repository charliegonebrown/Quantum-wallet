"""Prints a small picture of the emulated phone's screen, with its name, so that it can be read from a log."""
import base64, io, subprocess, sys
from PIL import Image

seen = subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout
# Newer phones say something about their screens first.
image = Image.open(io.BytesIO(seen[max(seen.find(b"\x89PNG"), 0):])).convert("RGB")
image.thumbnail((420, 940))
out = io.BytesIO()
image.save(out, "JPEG", quality=55)
print("SHOT", sys.argv[1], base64.b64encode(out.getvalue()).decode(), flush=True)
