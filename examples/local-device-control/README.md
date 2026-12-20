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

The model can use read-only tools:

- `get_wifi_status` reads the connected Wi-Fi network, signal strength and local IPv4 addresses using NetworkManager. It does not scan for new networks or modify network configuration.
- `get_device_status` reads the PiSugar battery level from its local Unix socket, Raspberry Pi CPU temperature, hostname, uptime and free memory. Unavailable measurements are returned as null.
- `get_shutdown_commands` lists the active request, confirmation and cancellation phrases in each configured language when the local shutdown provider is enabled. It does not execute any command.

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

The shutdown action is handled locally from the direct user message, outside model tool execution. It invokes only the fixed command `/usr/bin/sudo -n /usr/bin/systemctl poweroff` and requires the service account already to have permission to run that command without prompting. No additional sudo permissions are installed by these plugins.

### Customize the language and phrases

The bundled `languages.default.json` contains Chinese, English and Japanese. To add a language or change its commands, copy the editable Spanish example:

```sh
cp plugins/device-openai/languages.local.example.json plugins/device-openai/languages.local.json
```

Edit `languages.local.json`. Each entry in `languages` includes lists of `request`, `confirm` and `cancel` commands, plus five spoken replies. Multiple phrases can perform the same action. The first phrase for each action is the one used in the spoken instructions. The placeholders `{request}`, `{confirm}` and `{cancel}` insert the corresponding phrase in a reply.

With `includeDefaults: true` (the default), new languages are added to the bundled languages. An entry with an existing language code replaces that complete language pack. Set `includeDefaults: false` to enable only your own language packs. Restart the chatbot after editing the file. Keep `languages.local.json` when upgrading the plugin.

Request, confirmation and cancellation phrases must be different after normalization. Ambiguous or incomplete configurations disable local voice shutdown while allowing normal OpenAI chat and local status queries to continue. The local command guide reports the active phrases after restart, so the assistant can explain how to use your chosen language.

To use status queries without enabling local shutdown, install only `device-status` and retain `LLM_SERVER=openai`.

## Validation

```sh
node --test examples/local-device-control/test/power.test.js
```

The nine tests cover separately requesting and confirming shutdown, unrelated utterances, expiration, cancellation, custom languages, phrase normalization, configuration merging and validation, and the read-only command guide. Poweroff tests inject a mock function and timer without actually turning off the test host.

Tested on an original Whisplay HAT with Raspberry Pi Zero 2 W and chatbot v2.1.9 (`509b4462069a1166d59d3192b892b97a4818bac4`). The live voice assistant correctly answered Wi-Fi and uptime queries from local data and returned the shutdown confirmation prompt. The actual poweroff action was not triggered during this test.

The custom-language update passed all nine automated tests on that Pi. A live voice test used a local English override (`prepare to power off`, `confirm power off`, `cancel power off`), loaded alongside the Spanish example and the original languages. The device spoke the custom confirmation prompt, the read-only guide returned the active phrases, and the device recognized and spoke the cancellation response. One misrecognized cancellation attempt cleared the pending request without entering the shutdown countdown. The actual poweroff action was deliberately left to the simulated tests.
