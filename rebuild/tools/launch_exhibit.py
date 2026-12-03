"""Launch and verify the current local exhibit checkout on Windows."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[2]
SERVER = ROOT / "rebuild/tools/serve.py"
PORTS = range(8000, 8006)
CHECK_FILES = (
    "rebuild/wall.html", "rebuild/exhibit.html", "rebuild/js/phone.js",
    "rebuild/js/screen.js", "rebuild/js/phone-touch.js", "rebuild/js/reel-audio.js", "rebuild/js/visit.js", "rebuild/greybox.css",
    "web/js/eye/detector.js", "web/vendor/mediapipe/hand_landmarker.task",
)


def server_ready(base, signature):
    try:
        with urlopen(f"{base}/api/build", timeout=1) as response:
            build = json.load(response)
        return Path(build["root"]).resolve() == ROOT and build["server"] == signature
    except (OSError, KeyError, ValueError):
        return False


def port_in_use(port):
    with socket.socket() as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            listener.bind(("0.0.0.0", port))
        except OSError:
            return True
        return False


def start_server():
    signature = hashlib.sha256(SERVER.read_bytes()).hexdigest()
    for port in PORTS:
        base = f"http://localhost:{port}"
        if server_ready(base, signature):
            return base, None
        if port_in_use(port):
            print(f"Port {port} already serves a different build or application. Trying the next port.")
            continue

        server = subprocess.Popen(
            [sys.executable, str(SERVER), str(port)],
            cwd=ROOT,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        for _ in range(30):
            if server.poll() is not None:
                break
            if server_ready(base, signature):
                return base, server
            time.sleep(0.25)
        stop_server(server)
    raise RuntimeError("Could not start the current exhibit on ports 8000–8005.")


def stop_server(server):
    if server and server.poll() is None:
        server.terminate()
        server.wait()


def verify_files(base):
    release = hashlib.sha256()
    for relative in CHECK_FILES:
        local = (ROOT / relative).read_bytes()
        with urlopen(f"{base}/{relative}", timeout=5) as response:
            if response.read() != local:
                raise RuntimeError(f"The server returned an unexpected copy of {relative}.")
        release.update(local)
    return release.hexdigest()[:12]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="Verify the server and files without opening Edge.")
    args = parser.parse_args()
    base, server = start_server()
    try:
        release = verify_files(base)
        print(f"Verified exhibit build {release} from {ROOT}")
        print(f"Exhibit: {base}/rebuild/exhibit.html?build={release}")
        print(f"Wall:    {base}/rebuild/wall.html?build={release}")
        if args.check:
            return

        folders = [os.environ.get(key) for key in ("ProgramFiles(x86)", "ProgramFiles")]
        candidates = [Path(folder) / "Microsoft/Edge/Application/msedge.exe" for folder in folders if folder]
        edge = next((path for path in candidates if path.is_file()), None)
        if edge is None:
            raise RuntimeError("Microsoft Edge is required to open the exhibit windows.")
        for page in ("wall", "exhibit"):
            subprocess.Popen([str(edge), f"--app={base}/rebuild/{page}.html?build={release}"])

        print("Use the windows opened by this launcher. Move the wall to the second display.")
        input("Keep this window open during the show. Press Enter here to exit the launcher. ")
    finally:
        stop_server(server)


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError) as error:
        sys.exit(str(error))
