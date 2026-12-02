"""Start the local exhibit and open the two operator windows on Windows."""
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[2]
BASE = "http://localhost:8000"


def server_ready():
    try:
        with urlopen(f"{BASE}/api/lan", timeout=1) as response:
            return json.load(response).get("port") == 8000
    except (OSError, ValueError):
        return False


def main():
    folders = [os.environ.get(key) for key in ("ProgramFiles(x86)", "ProgramFiles")]
    candidates = [Path(folder) / "Microsoft/Edge/Application/msedge.exe" for folder in folders if folder]
    edge = next((path for path in candidates if path.is_file()), None)
    if edge is None:
        raise RuntimeError("Microsoft Edge is required to open the exhibit windows.")

    server = None
    try:
        if not server_ready():
            server = subprocess.Popen(
                [sys.executable, "rebuild/tools/serve.py", "8000"],
                cwd=ROOT,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            for _ in range(20):
                if server.poll() is not None:
                    raise RuntimeError("The exhibit server could not start. Check port 8000.")
                if server_ready():
                    break
                time.sleep(0.25)
            else:
                raise RuntimeError("The exhibit server did not respond on port 8000.")

        for page in ("wall", "exhibit"):
            url = f"{BASE}/rebuild/{page}.html"
            with urlopen(url, timeout=5):
                pass
            subprocess.Popen([str(edge), f"--app={url}"])

        print("Move the wall to the second display. Press F11 in each window for full screen.")
        input("Keep this window open during the show. Press Enter here to stop the server. ")
    finally:
        if server is not None and server.poll() is None:
            server.terminate()
            server.wait()


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError) as error:
        sys.exit(str(error))
