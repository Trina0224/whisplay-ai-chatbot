const assert = require("assert");
const Module = require("module");
const status = {camera_mode: false};
let time = 1;
let nextId = 1;
let shots = 0;
let resets = 0;
let exits = 0;
const timers = new Map();
const display = {
  display(value) {
    Object.assign(status, value);
    if (value.camera_capture) shots++;
  },
  getCurrentStatus() { return status; },
  resetButtonState() { resets++; },
};
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "../../device/display") return display;
  return originalLoad.call(this, request, ...rest);
};
global.setTimeout = (callback, delay) => {
  const id = nextId++;
  timers.set(id, {callback, deadline: time + delay});
  return id;
};
global.clearTimeout = id => timers.delete(id);
Date.now = () => time;
function advance(ms) {
  const end = time + ms;
  while (true) {
    const next = Array.from(timers).sort((a,b) => a[1].deadline-b[1].deadline)[0];
    if (!next || next[1].deadline > end) break;
    time = next[1].deadline;
    timers.delete(next[0]);
    next[1].callback();
  }
  time = end;
}
const camera = require("../../dist/core/chat-flow/camera-mode.js");
camera.onCameraModeExit(() => exits++);
function press() {
  camera.handleCameraModePress();
  advance(100);
  camera.handleCameraModeRelease();
}
camera.enterCameraMode("/tmp/test.jpg");
press();
assert.strictEqual(shots, 1);
advance(3000);
assert.strictEqual(status.camera_mode, true);
press();
assert.strictEqual(shots, 1);
assert.strictEqual(camera.completeCameraCapture(), true);
assert.strictEqual(camera.completeCameraCapture(), false);
advance(2000);
assert.strictEqual(status.camera_mode, false);
assert.strictEqual(resets, 1);
camera.enterCameraMode("/tmp/test2.jpg");
press();
advance(6000);
assert.strictEqual(status.camera_mode, false);
assert.strictEqual(resets, 2);
assert.strictEqual(camera.completeCameraCapture(), false);
camera.enterCameraMode("/tmp/test3.jpg");
press();
camera.handleCameraModePress();
advance(2000);
assert.strictEqual(status.camera_mode, false);
assert.strictEqual(resets, 3);
assert.strictEqual(exits, 3);
camera.enterCameraMode("/tmp/test4.jpg");
press();
camera.failCameraCapture();
assert.strictEqual(status.camera_mode, false);
assert.strictEqual(resets, 4);
camera.enterCameraMode("/tmp/test5.jpg");
press();
press();
assert.strictEqual(status.camera_mode, true);
advance(300);
press();
assert.strictEqual(status.camera_mode, false);
assert.strictEqual(resets, 5);
camera.enterCameraMode("/tmp/test6.jpg");
press();
press();
advance(1300);
press();
assert.strictEqual(status.camera_mode, true);
advance(6000);
assert.strictEqual(status.camera_mode, false);
assert.strictEqual(resets, 6);
assert.strictEqual(exits, 6);
console.log("PASS: success, duplicate shutter, delayed completion, timeout, late response, long-press cancellation, button reset, immediate failure, click burst, spaced clicks.");
