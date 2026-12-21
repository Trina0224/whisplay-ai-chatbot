import argparse
import json
import os
import socket
import socketserver
import subprocess
import sys
import threading
import time
from PIL import Image, ImageOps

from utils import ImageUtils

try:
    from picamera2 import Picamera2
    from libcamera import controls
except ImportError:
    Picamera2 = None


def _default_web_frame_path() -> str:
    project_root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    return os.path.join(project_root, "data", "camera_feed", "web_live.jpg")


DAEMON_HOST = os.getenv("WHISPLAY_CAMERA_DAEMON_HOST", "127.0.0.1")
DAEMON_PORT = int(os.getenv("WHISPLAY_CAMERA_DAEMON_PORT", "18765"))
DAEMON_TIMEOUT_SEC = float(os.getenv("WHISPLAY_CAMERA_DAEMON_TIMEOUT_SEC", "2"))


class SharedCameraService:
    def __init__(self):
        self.web_frame_path = _default_web_frame_path()
        os.makedirs(os.path.dirname(self.web_frame_path), exist_ok=True)

        self.capture_width = max(64, int(os.getenv("WHISPLAY_CAMERA_WIDTH", "640")))
        self.capture_height = max(64, int(os.getenv("WHISPLAY_CAMERA_HEIGHT", "360")))
        interval_ms = int(os.getenv("WHISPLAY_CAMERA_DAEMON_INTERVAL_MS", "67"))
        self.stream_interval_sec = max(0.05, interval_ms / 1000)

        self.still_size = (
            max(64, int(os.getenv("WHISPLAY_CAMERA_STILL_WIDTH", "2304"))),
            max(64, int(os.getenv("WHISPLAY_CAMERA_STILL_HEIGHT", "1296"))),
        )
        self.picam2 = None
        self.running = True
        self.stream_ref_count = 0
        self.state_lock = threading.Lock()
        self.camera_lock = threading.Lock()

        self.worker = threading.Thread(target=self._stream_loop, daemon=True)
        self.worker.start()

    def _ensure_camera_ready(self) -> None:
        if Picamera2 is None:
            raise RuntimeError("Picamera2 is unavailable")
        if self.picam2 is not None:
            return
        camera = Picamera2()
        try:
            preview_controls = {}
            if "AfMode" in camera.camera_controls:
                preview_controls["AfMode"] = controls.AfModeEnum.Continuous
            sensor = {}
            if camera.camera_properties.get("Model", "").startswith("imx708"):
                sensor = {"output_size": (2304, 1296), "bit_depth": 10}
            camera.configure(camera.create_preview_configuration(
                main={"size": (self.capture_width, self.capture_height), "format": "BGR888"},
                buffer_count=3,
                sensor=sensor,
                controls=preview_controls,
            ))
            camera.start()
        except Exception:
            camera.close()
            raise
        self.picam2 = camera

    def _has_stream(self):
        with self.state_lock:
            return self.stream_ref_count > 0

    def _close_camera(self):
        if self.picam2 is not None:
            camera, self.picam2 = self.picam2, None
            camera.close()

    def _capture_frame_image(self):
        with self.camera_lock:
            if not self._has_stream():
                return None
            self._ensure_camera_ready()
            frame = self.picam2.capture_array()
        return Image.fromarray(frame).convert("RGB")

    def _capture_still(self, target_path):
        temp_path = f"{target_path}.tmp.jpg"
        with self.camera_lock:
            try:
                self._ensure_camera_ready()
                camera = self.picam2
                still_controls = {}
                if "AeExposureMode" in camera.camera_controls:
                    still_controls["AeExposureMode"] = controls.AeExposureModeEnum.Short
                if "AfMode" in camera.camera_controls:
                    deadline = time.monotonic() + 1.2
                    metadata = camera.capture_metadata()
                    while (metadata.get("AfState") != controls.AfStateEnum.Focused
                           and time.monotonic() < deadline):
                        metadata = camera.capture_metadata()
                    if "LensPosition" in metadata:
                        still_controls["AfMode"] = controls.AfModeEnum.Manual
                        still_controls["LensPosition"] = metadata["LensPosition"]
                config = camera.create_still_configuration(
                    main={"size": self.still_size},
                    buffer_count=1,
                    queue=False,
                    controls=still_controls,
                )
                camera.options["quality"] = 95
                metadata = camera.switch_mode_and_capture_file(
                    config, temp_path, format="jpeg", delay=3
                )
                os.replace(temp_path, target_path)
                return {
                    key: float(metadata[key]) for key in
                    ("ExposureTime", "AnalogueGain", "LensPosition")
                    if key in metadata
                }
            finally:
                if os.path.exists(temp_path):
                    os.remove(temp_path)
                if not self._has_stream():
                    self._close_camera()

    def _write_web_frame(self, image: Image.Image) -> None:
        temp_path = f"{self.web_frame_path}.tmp"
        image.save(temp_path, format="JPEG", quality=80)
        os.replace(temp_path, self.web_frame_path)

    def _stream_loop(self) -> None:
        while self.running:
            started = time.monotonic()
            try:
                if not self._has_stream():
                    with self.camera_lock:
                        if not self._has_stream():
                            self._close_camera()
                    time.sleep(0.05)
                    continue
                image = self._capture_frame_image()
                if image is not None:
                    self._write_web_frame(image)
            except Exception as exc:
                print(f"[CameraDaemon] Preview failed: {exc}")
                time.sleep(0.2)
                continue
            time.sleep(max(0, self.stream_interval_sec - (time.monotonic() - started)))

    def stop(self) -> None:
        self.running = False
        self.worker.join()
        with self.camera_lock:
            self._close_camera()

    def handle_command(self, payload: dict) -> dict:
        cmd = str(payload.get("cmd", "")).strip().lower()

        if cmd in ["status", "ping"]:
            with self.state_lock:
                active = self.stream_ref_count
            return {"ok": True, "stream_ref_count": active, "ready": Picamera2 is not None, "camera_open": self.picam2 is not None}

        if cmd == "start_stream":
            with self.state_lock:
                self.stream_ref_count += 1
                active = self.stream_ref_count
            return {"ok": True, "stream_ref_count": active}

        if cmd == "stop_stream":
            with self.state_lock:
                self.stream_ref_count = max(0, self.stream_ref_count - 1)
                active = self.stream_ref_count
            return {"ok": True, "stream_ref_count": active}

        if cmd == "capture":
            target = str(payload.get("path", "")).strip()
            if not target:
                return {"ok": False, "error": "missing capture path"}
            target_path = os.path.abspath(target)
            os.makedirs(os.path.dirname(target_path), exist_ok=True)
            try:
                metadata = self._capture_still(target_path)
                return {"ok": True, "path": target_path, "metadata": metadata}
            except Exception as e:
                return {"ok": False, "error": str(e)}

        return {"ok": False, "error": f"unknown command: {cmd}"}


SERVICE_INSTANCE = None


class CameraDaemonHandler(socketserver.StreamRequestHandler):
    def handle(self):
        global SERVICE_INSTANCE
        while True:
            raw = self.rfile.readline()
            if not raw:
                return
            try:
                payload = json.loads(raw.decode("utf-8").strip() or "{}")
            except Exception:
                self.wfile.write(b'{"ok": false, "error": "invalid json"}\n')
                self.wfile.flush()
                continue
            if payload.get("cmd") == "capture":
                watchdog = threading.Timer(5.0, os._exit, args=(1,))
                watchdog.daemon = True
                watchdog.start()
                try:
                    response = SERVICE_INSTANCE.handle_command(payload)
                finally:
                    watchdog.cancel()
            else:
                response = SERVICE_INSTANCE.handle_command(payload)
            self.wfile.write((json.dumps(response) + "\n").encode("utf-8"))
            self.wfile.flush()


class ThreadedTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True


def run_daemon(host: str, port: int) -> None:
    global SERVICE_INSTANCE
    SERVICE_INSTANCE = SharedCameraService()
    server = ThreadedTCPServer((host, port), CameraDaemonHandler)
    print(f"[CameraDaemon] Listening on {host}:{port}")
    try:
        server.serve_forever()
    finally:
        server.server_close()
        SERVICE_INSTANCE.stop()


def camera_daemon_request(
    cmd: str,
    payload: dict | None = None,
    timeout: float = DAEMON_TIMEOUT_SEC,
) -> dict:
    data = {"cmd": cmd}
    if payload:
        data.update(payload)
    with socket.create_connection((DAEMON_HOST, DAEMON_PORT), timeout=timeout) as sock:
        sock.sendall((json.dumps(data) + "\n").encode("utf-8"))
        sock_file = sock.makefile("r")
        line = sock_file.readline().strip()
        if not line:
            return {"ok": False, "error": "empty response"}
        return json.loads(line)


def ensure_camera_daemon(timeout_sec: float = 8.0) -> bool:
    try:
        response = camera_daemon_request("status", timeout=0.4)
        if response.get("ok"):
            return True
    except Exception:
        pass

    subprocess.Popen(
        [sys.executable, os.path.abspath(__file__), "--daemon"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        stdin=subprocess.DEVNULL,
        start_new_session=True,
    )

    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        try:
            response = camera_daemon_request("status", timeout=0.5)
            if response.get("ok"):
                return True
        except Exception:
            time.sleep(0.1)
    return False


class CameraThread(threading.Thread):
    def __init__(self, whisplay, image_path):
        super().__init__()
        self.whisplay = whisplay
        self.running = False
        self.capture_image = None
        self.image_path = image_path
        self.web_frame_path = _default_web_frame_path()
        self.frame_poll_sec = max(
            0.03,
            int(os.getenv("WHISPLAY_CAMERA_UI_POLL_MS", "40")) / 1000,
        )
        self._stream_started = False
        self._stream_ready = threading.Event()

    def start(self):
        self.running = True
        return super().start()

    def _draw_image_to_display(self, image: Image.Image) -> None:
        if image.mode != "RGB":
            image = image.convert("RGB")
        image = ImageOps.pad(image, (self.whisplay.LCD_WIDTH, self.whisplay.LCD_HEIGHT),
                             Image.BILINEAR, color="black")
        pixel_bytes = ImageUtils.image_to_rgb565(
            image,
            self.whisplay.LCD_WIDTH,
            self.whisplay.LCD_HEIGHT,
        )
        self.whisplay.draw_image(
            0,
            0,
            self.whisplay.LCD_WIDTH,
            self.whisplay.LCD_HEIGHT,
            pixel_bytes,
        )

    def run(self):
        try:
            if not ensure_camera_daemon():
                print("[Camera] Failed to connect/start camera daemon")
                return
            if not self.running:
                return
            response = camera_daemon_request("start_stream")
            self._stream_started = bool(response.get("ok"))
            self._stream_ready.set()
            if not self._stream_started:
                return
            last_frame = time.time_ns()
            while self.running and self.capture_image is None:
                try:
                    with open(self.web_frame_path, "rb") as frame:
                        frame_time = os.fstat(frame.fileno()).st_mtime_ns
                        if frame_time > last_frame:
                            with Image.open(frame) as image:
                                self._draw_image_to_display(image)
                            last_frame = frame_time
                except (OSError, ValueError):
                    pass
                time.sleep(self.frame_poll_sec)

            if self.capture_image is not None and self.running:
                self._draw_image_to_display(self.capture_image)
                time.sleep(2)
        finally:
            self._stream_ready.set()
            if self._stream_started:
                try:
                    camera_daemon_request("stop_stream")
                except Exception as exc:
                    print(f"[Camera] Stop stream failed: {exc}")
                finally:
                    self._stream_started = False

    def capture(self):
        if not self._stream_ready.wait(timeout=8.0) or not self.running or not self._stream_started:
            print("[Camera] Preview did not start before shutter timeout")
            return False
        try:
            response = camera_daemon_request("capture", {"path": self.image_path},
                                             timeout=max(6, DAEMON_TIMEOUT_SEC))
            if not response.get("ok"):
                print(f"[Camera] Capture failed: {response.get('error', 'unknown error')}")
                return False
            with Image.open(self.image_path) as image:
                image.draft("RGB", (self.whisplay.LCD_WIDTH, self.whisplay.LCD_HEIGHT))
                self.capture_image = image.convert("RGB")
            print(f"[Camera] Captured image saved to {self.image_path}")
            return True
        except Exception as exc:
            print(f"[Camera] Capture failed: {exc}")
            # Keep the next camera session from having to cold-start the daemon.
            threading.Thread(target=ensure_camera_daemon, daemon=True).start()
            return False

    def stop(self):
        self.running = False
        if self.is_alive():
            self.join(timeout=1.0)


def _main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--daemon", action="store_true", help="Run camera daemon")
    parser.add_argument(
        "--ensure-daemon",
        action="store_true",
        help="Ensure daemon is running and exit",
    )
    args = parser.parse_args()

    if args.ensure_daemon:
        ok = ensure_camera_daemon()
        print("[CameraDaemon] ready" if ok else "[CameraDaemon] failed")
        return 0 if ok else 1

    if args.daemon:
        run_daemon(DAEMON_HOST, DAEMON_PORT)
        return 0

    parser.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(_main())
