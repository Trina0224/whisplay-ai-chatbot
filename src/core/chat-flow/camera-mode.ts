import { display, getCurrentStatus, resetButtonState } from "../../device/display";

const CAMERA_LONG_PRESS_MS = 2000;
const CAMERA_EXIT_AFTER_CAPTURE_MS = 2000;
const CAMERA_CAPTURE_TIMEOUT_MS = 6000;
const CAMERA_CANCEL_CLICK_WINDOW_MS = 1200;
const CAMERA_CANCEL_CLICK_MAX_MS = 500;

let cameraModePressAt = 0;
let lastCancelClickAt: number | null = null;
let captureState: "ready" | "pending" | "saved" = "ready";
let cameraModeLongPressTimer: NodeJS.Timeout | null = null;
let cameraModeExitAfterCaptureTimer: NodeJS.Timeout | null = null;
let onCameraModeExitCallback: () => void = () => {};

function exitCameraMode(): void {
  if (!getCurrentStatus().camera_mode) {
    return;
  }
  resetCameraModeControl();
  resetButtonState();
  display({ camera_mode: false });
  onCameraModeExitCallback();
}

function clearCameraModeTimers(): void {
  if (cameraModeLongPressTimer) {
    clearTimeout(cameraModeLongPressTimer);
    cameraModeLongPressTimer = null;
  }
  if (cameraModeExitAfterCaptureTimer) {
    clearTimeout(cameraModeExitAfterCaptureTimer);
    cameraModeExitAfterCaptureTimer = null;
  }
}

export function resetCameraModeControl(): void {
  clearCameraModeTimers();
  cameraModePressAt = 0;
  lastCancelClickAt = null;
  captureState = "ready";
}

export function onCameraModeExit(callback: (() => void) | null): void {
  onCameraModeExitCallback = callback || (() => {});
}

export function enterCameraMode(captureImgPath: string): void {
  resetCameraModeControl();
  display({
    camera_mode: true,
    capture_image_path: captureImgPath,
  });
}

export function handleCameraModePress(): void {
  cameraModePressAt = Date.now();
  if (cameraModeLongPressTimer) {
    clearTimeout(cameraModeLongPressTimer);
  }
  cameraModeLongPressTimer = setTimeout(() => {
    exitCameraMode();
  }, CAMERA_LONG_PRESS_MS);
}

export function handleCameraModeRelease(): void {
  const status = getCurrentStatus();
  if (!status.camera_mode) {
    resetCameraModeControl();
    return;
  }

  const duration = Date.now() - cameraModePressAt;
  if (cameraModeLongPressTimer) {
    clearTimeout(cameraModeLongPressTimer);
    cameraModeLongPressTimer = null;
  }

  if (cameraModePressAt > 0 && duration <= CAMERA_CANCEL_CLICK_MAX_MS && captureState !== "ready") {
    const now = Date.now();
    if (lastCancelClickAt !== null && now - lastCancelClickAt <= CAMERA_CANCEL_CLICK_WINDOW_MS) {
      console.warn("[Camera] Repeated shutter presses, returning to idle");
      exitCameraMode();
      return;
    }
    lastCancelClickAt = now;
  }

  if (cameraModePressAt > 0 && duration <= CAMERA_LONG_PRESS_MS && captureState === "ready") {
    captureState = "pending";
    cameraModeExitAfterCaptureTimer = setTimeout(() => {
      console.warn("[Camera] Capture timed out, returning to idle");
      exitCameraMode();
    }, CAMERA_CAPTURE_TIMEOUT_MS);
    display({ camera_capture: true });
  }

  cameraModePressAt = 0;
}

export function completeCameraCapture(): boolean {
  if (!getCurrentStatus().camera_mode || captureState !== "pending") {
    return false;
  }
  captureState = "saved";
  if (cameraModeExitAfterCaptureTimer) {
    clearTimeout(cameraModeExitAfterCaptureTimer);
  }
  cameraModeExitAfterCaptureTimer = setTimeout(exitCameraMode, CAMERA_EXIT_AFTER_CAPTURE_MS);
  return true;
}

export function failCameraCapture(): void {
  if (captureState === "pending") {
    console.warn("[Camera] Capture failed, returning to idle");
    exitCameraMode();
  }
}
