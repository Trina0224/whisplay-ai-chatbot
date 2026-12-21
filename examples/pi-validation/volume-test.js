const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
const { createVolumeController, matchVolumeCommand } = require(path.join(root, "plugins/device-status/volume-commands.js"));

let value = 80;
const volume = { get: () => value, set: percent => (value = percent) };
const cases = [
  ["喇叭音量調到 30%", 30], ["請把音量調到百分之八十", 80],
  ["大聲一點", 90], ["再大聲一點", 100], ["大聲一點", 100],
  ["小聲一點", 90], ["幫我把聲音調到百分之二十", 20],
  ["set the volume to 65 percent", 65], ["turn down the volume", 55],
  ["音量を40パーセントにして", 40], ["音量を少し上げて", 50],
  ["音量を下げて", 40], ["音量調到0%", 0], ["小聲一點", 0],
  ["音量調到100%", 100],
  ["目前音量是多少？", 100], ["what's the current volume?", 100], ["今の音量は何パーセントですか？", 100],
];
for (const [text, expected] of cases) {
  assert.ok(matchVolumeCommand(text, volume), text);
  assert.equal(value, expected, text);
}
for (const text of ["螢幕亮度調到 80%", "音量120%", "你覺得音量怎麼樣", "我家有個喇叭"]) {
  assert.equal(matchVolumeCommand(text, volume), null, text);
}
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "whisplay-volume-test-"));
try {
  const settings = path.join(folder, "volume.json");
  value = 80;
  const backend = { getCurrentLogPercent: () => value, setVolumeByAmixer: percent => { value = percent; } };
  const control = createVolumeController(backend, settings);
  assert.ok(control.match("音量調到30%"));
  value = 80;
  createVolumeController(backend, settings);
  assert.equal(value, 30);
  assert.equal(JSON.parse(fs.readFileSync(settings)).percent, 30);

  const hardware = require(path.join(root, "dist/utils/volume.js"));
  const original = hardware.getCurrentLogPercent();
  const hardwareSettings = path.join(folder, "hardware.json");
  try {
    const physical = createVolumeController(hardware, hardwareSettings);
    const target = original === 40 ? 50 : 40;
    console.log("Actual mixer:", original, "->", target);
    assert.ok(physical.match(`音量調到${target}%`));
    assert.equal(hardware.getCurrentLogPercent(), target);
    assert.ok(physical.match("大聲一點"));
    assert.equal(hardware.getCurrentLogPercent(), target + 10);
  } finally {
    hardware.setVolumeByAmixer(original, false);
    assert.equal(hardware.getCurrentLogPercent(), original);
    console.log("Actual mixer restored:", original);
  }
} finally {
  fs.rmSync(folder, { recursive: true, force: true });
}
console.log("PASS:", cases.length, "voice commands, unrelated and out-of-range phrases, persistence, physical mixer.");
