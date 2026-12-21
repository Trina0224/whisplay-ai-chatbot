import time
import tempfile
from pathlib import Path
from PIL import Image
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))
from camera import SharedCameraService

service = SharedCameraService()
try:
    service.handle_command({"cmd": "start_stream"})
    path = Path(service.web_frame_path)
    deadline = time.monotonic() + 8
    while not path.exists() and time.monotonic() < deadline:
        time.sleep(.05)
    assert path.exists(), "preview missing"
    frames = set()
    start = time.monotonic()
    while time.monotonic() - start < 4:
        frames.add(path.stat().st_mtime_ns)
        time.sleep(.01)
    print("Preview FPS:", round(len(frames) / 4, 1), flush=True)
    with Image.open(path) as image:
        print("Preview dimensions:", image.size, flush=True)
    with tempfile.TemporaryDirectory() as folder:
        for index in range(3):
            still = Path(folder) / f"still-{index}.jpg"
            start = time.monotonic()
            result = service.handle_command({"cmd": "capture", "path": str(still)})
            print("Capture", index + 1, result, "seconds", round(time.monotonic()-start, 2), flush=True)
            assert result["ok"], result
            with Image.open(still) as image:
                assert image.size == (2304, 1296), image.size
                image.verify()
            print("JPEG bytes:", still.stat().st_size, flush=True)
    service.handle_command({"cmd": "stop_stream"})
    time.sleep(.8)
    status = service.handle_command({"cmd": "status"})
    print("Idle:", status, flush=True)
    assert not status["camera_open"]
finally:
    service.stop()
