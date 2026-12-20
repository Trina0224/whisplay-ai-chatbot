const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createPowerController } = require("../device-openai/power");

function fixture() {
  let time = 0;
  let calls = 0;
  let callback = null;
  const controller = createPowerController({
    now: () => time,
    schedule: fn => { callback = fn; return fn; },
    cancel: () => { callback = null; },
    poweroff: () => { calls++; },
  });
  return { controller, advance: ms => { time += ms; }, calls: () => calls,
    async fire() { callback?.(); callback = null; await Promise.resolve(); } };
}

test("shutdown needs two distinct phrases and only executes after the countdown", async () => {
  const f = fixture();
  assert.match(f.controller.handle("確認關機"), /沒有等待/);
  assert.match(f.controller.handle("請關機。"), /一分鐘/);
  assert.equal(f.calls(), 0);
  assert.match(f.controller.handle("確認關機"), /十二秒/);
  assert.equal(f.calls(), 0);
  await f.fire();
  assert.equal(f.calls(), 1);
});

test("ordinary speech clears the pending request; a confirmation cannot be replayed", async () => {
  const f = fixture();
  f.controller.handle("shutdown");
  assert.equal(f.controller.handle("What is my Wi-Fi?"), null);
  assert.match(f.controller.handle("confirm shutdown"), /no pending/);
  await f.fire();
  assert.equal(f.calls(), 0);
});

test("confirmation expires and quoted or incidental commands cannot trigger shutdown", async () => {
  const f = fixture();
  assert.equal(f.controller.handle("How do I say shutdown?"), null);
  f.controller.handle("請關機");
  f.advance(60_001);
  assert.match(f.controller.handle("確認關機"), /沒有等待/);
  await f.fire();
  assert.equal(f.calls(), 0);
});

test("cancel during the countdown prevents poweroff", async () => {
  const f = fixture();
  f.controller.handle("シャットダウンしてください");
  f.controller.handle("シャットダウンを確認");
  assert.match(f.controller.handle("シャットダウンをキャンセル"), /キャンセル/);
  await f.fire();
  assert.equal(f.calls(), 0);
});
