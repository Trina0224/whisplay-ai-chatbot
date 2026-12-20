const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const execute = promisify(execFile);
const phrases = new Map();
for (const [language, actions] of Object.entries({
  zh: { request: ["關機", "請關機", "幫我關機", "請幫我關機", "关机", "请关机", "帮我关机", "请帮我关机"],
    confirm: ["確認關機", "确认关机"], cancel: ["取消關機", "取消关机"] },
  en: { request: ["shutdown", "shut down", "power off", "please shut down", "please power off"],
    confirm: ["confirm shutdown", "confirm shut down"], cancel: ["cancel shutdown"] },
  ja: { request: ["シャットダウン", "シャットダウンして", "シャットダウンしてください", "電源を切って", "電源を切ってください"],
    confirm: ["シャットダウンを確認"], cancel: ["シャットダウンをキャンセル"] },
})) {
  for (const [action, values] of Object.entries(actions)) {
    for (const value of values) phrases.set(value, { language, action });
  }
}

const replies = {
  zh: { request: "真的要關機嗎？請在一分鐘內再按住按鈕，說確認關機。", expired: "目前沒有等待確認的關機指令。請先說請關機。", confirm: "已確認，十二秒後關機。再見！", cancel: "已取消關機。", executing: "關機已經開始。" },
  en: { request: "Do you really want to shut down? Press and hold the button again and say confirm shutdown within one minute.", expired: "There is no pending shutdown request. Please say shut down first.", confirm: "Confirmed. Shutting down in twelve seconds. Goodbye!", cancel: "Shutdown cancelled.", executing: "Shutdown has already started." },
  ja: { request: "本当に電源を切りますか？一分以内にもう一度ボタンを押して、シャットダウンを確認、と言ってください。", expired: "確認待ちのシャットダウンはありません。先にシャットダウンして、と言ってください。", confirm: "確認しました。十二秒後に電源を切ります。さようなら。", cancel: "シャットダウンをキャンセルしました。", executing: "シャットダウンを開始しました。" },
};

function normalize(text) {
  const cleaned = text.toLowerCase().trim().replace(/[。！？!?.,，、]+$/u, "").trim();
  return /[\u3040-\u30ff\u3400-\u9fff]/u.test(cleaned) ? cleaned.replace(/\s+/gu, "") : cleaned.replace(/\s+/gu, " ");
}

function createPowerController({ now = Date.now, schedule = setTimeout, cancel = clearTimeout,
  poweroff = () => execute("/usr/bin/sudo", ["-n", "/usr/bin/systemctl", "poweroff"], { timeout: 5000 }),
} = {}) {
  let pendingUntil = null;
  let timer = null;
  let executing = false;

  return {
    reset() { pendingUntil = null; },
    handle(text) {
      if (typeof text !== "string") return null;
      if (pendingUntil !== null && now() > pendingUntil) pendingUntil = null;
      const command = phrases.get(normalize(text));
      if (!command) { pendingUntil = null; return null; }
      const reply = replies[command.language];
      if (executing) return reply.executing;
      if (command.action === "cancel") {
        pendingUntil = null;
        if (timer !== null) cancel(timer);
        timer = null;
        return reply.cancel;
      }
      if (timer !== null) return reply.confirm;
      if (command.action === "request") {
        pendingUntil = now() + 60_000;
        return reply.request;
      }
      if (pendingUntil === null) return reply.expired;

      pendingUntil = null;
      timer = schedule(() => {
        timer = null;
        executing = true;
        console.log("[DeviceControl] Confirmed local shutdown.");
        Promise.resolve().then(poweroff).catch(error => {
          executing = false;
          console.error("[DeviceControl] Shutdown failed:", error.message);
        });
      }, 12_000);
      return reply.confirm;
    },
  };
}

module.exports = { createPowerController };
