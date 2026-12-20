# Local Whisplay device control

Two optional external plugins add local status queries and confirmed shutdown to a Whisplay AI Chatbot using OpenAI. They use the existing plugin loader and require no new npm packages or changes to core chatbot files.

## Install on an existing Whisplay

From the root of the chatbot installation, copy the plugin directories into its local `plugins` directory:

```sh
mkdir -p plugins
cp -a examples/local-device-control/device-status plugins/
cp -a examples/local-device-control/device-openai plugins/
```

The status plugin is discovered automatically. To enable the local shutdown commands while retaining the OpenAI conversation provider, set the following in the existing `.env`:

```env
LLM_SERVER=device-openai
```

Keep the existing OpenAI API key, provider model, ASR and TTS settings. The `device-openai` plugin delegates ordinary conversations to the installed OpenAI provider. The settings used in the hardware test included `OPENAI_LLM_MODEL=gpt-6.1-terra`, `OPENAI_API_MODE=responses`, `OPENAI_ASR_MODEL=gpt-transcribe` and `WEB_SEARCH_ENABLED=true`.

Restart using `whisplay service restart`.

## Device queries

The model can use two read-only tools:

- `get_wifi_status` reads the connected Wi-Fi network, signal strength and local IPv4 addresses using NetworkManager. It does not scan for new networks or modify network configuration.
- `get_device_status` reads the PiSugar battery level from its local Unix socket, Raspberry Pi CPU temperature, hostname, uptime and free memory. Unavailable measurements are returned as null.

These return structured data that the conversational model can explain in the user's language. Requested device status is included in the conversation with the configured model provider. They do not read stored Wi-Fi passwords or API keys.

## Shutdown by voice

The local conversation wrapper accepts these exact standalone commands. Hold the physical button to speak each phrase separately.

| Language | Request | Confirm | Cancel |
| --- | --- | --- | --- |
| Traditional Chinese | 請關機 | 確認關機 | 取消關機 |
| Simplified Chinese | 请关机 | 确认关机 | 取消关机 |
| English | shut down | confirm shutdown | cancel shutdown |
| Japanese | シャットダウンして | シャットダウンを確認 | シャットダウンをキャンセル |

The separate confirmation expires after one minute. Other ordinary speech clears a pending request. After confirmation, the shutdown is scheduled for twelve seconds later, during which the cancellation phrase can still stop it. A real shutdown requires physical access to turn the Pi back on.

The shutdown action is handled locally from the direct user message, outside model tool execution. It invokes only the fixed command `/usr/bin/sudo -n /usr/bin/systemctl poweroff` and requires the service account already to have permission to run that command without prompting. No additional sudo permissions are installed by these plugins. Command phrases are currently limited to the languages above; they can be extended in `device-openai/power.js`.

To use status queries without enabling local shutdown, install only `device-status` and retain `LLM_SERVER=openai`.

## Validation

```sh
node --test examples/local-device-control/test/power.test.js
```

The four tests use an injected poweroff function and timer. They cover requesting and separately confirming shutdown, an unrelated utterance, expiration, and cancellation, without actually turning off the test host.

Tested on an original Whisplay HAT with Raspberry Pi Zero 2 W and chatbot v2.1.9 (`509b4462069a1166d59d3192b892b97a4818bac4`). The live voice assistant correctly answered Wi-Fi and uptime queries from local data and returned the shutdown confirmation prompt. The actual poweroff action was not triggered during this test.
