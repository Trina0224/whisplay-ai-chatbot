const path = require("node:path");
const { createPowerController } = require("./power");

module.exports = {
  name: "device-openai",
  displayName: "OpenAI with local device commands",
  version: "1.0.0",
  type: "llm",
  activate() {
    const original = require(path.join(__dirname, "../../dist/cloud-api/openai/openai-llm.js")).default;
    const power = createPowerController();
    return {
      ...original,
      async chatWithLLMStream(messages, partial, end, thinking, invoke) {
        // Only a new direct user message can enter the local command handler.
        // Model-generated function arguments and tool results never reach it.
        const directUserMessages = messages.filter(message => message.role === "user");
        const directTurn = directUserMessages.length === 1 && messages.every(message =>
          message.role === "user" || message.role === "system");
        if (directTurn) {
          const reply = power.handle(directUserMessages[0].content);
          if (reply !== null) {
            partial(reply);
            end();
            return;
          }
        }
        return original.chatWithLLMStream(messages, partial, end, thinking, invoke);
      },
      resetChatHistory() {
        power.reset();
        return original.resetChatHistory();
      },
    };
  },
};
