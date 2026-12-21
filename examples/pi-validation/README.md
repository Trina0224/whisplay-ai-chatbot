# Raspberry Pi Zero 2 W integration snapshot

This branch preserves the application source and optional plugins tested on a Raspberry Pi Zero 2 W, the original Whisplay HAT and an IMX708 Camera Module 3 Wide. Its base is upstream commit `509b4462069a1166d59d3192b892b97a4818bac4`.

The snapshot excludes API keys, Wi-Fi credentials, local language overrides, recordings, images, memory data, generated output and dependency directories.

## Setup

Install the application dependencies using the normal project instructions. The optional local device plugins are included under `plugins/`. Install the pinned optional transcription dependency with `npm ci --prefix .local-language`. Configure credentials locally and build TypeScript normally.

Suggested configuration:

```dotenv
LOCAL_DEVICE_COMMANDS_ENABLED=true
WHISPLAY_IDLE_BRIGHTNESS=10
WHISPLAY_IDLE_LED_OFF=true
WHISPLAY_ACTIVE_BRIGHTNESS=100
WHISPLAY_TRADITIONAL_CHINESE=true
OPENAI_API_MODE=responses
OPENAI_ASR_MODEL=gpt-transcribe
WEB_SEARCH_ENABLED=true
```

Set an API-supported chat model in `OPENAI_LLM_MODEL` and configure the preferred language in `SYSTEM_PROMPT` and `OPENAI_ASR_PROMPT`.

The separate Whisplay driver experiment is documented in `examples/native-backlight-pwm/`. It requires the matching driver version and should be reviewed independently.

## Validation

- The physical camera generated 2304 × 1296 JPEG stills. A standalone measurement produced approximately 15 preview frames per second and three successful still captures in under one second each.
- The user verified physical double-click preview, single-click capture, long-press speech and recovery after intentionally terminating the camera daemon.
- The watchdog test covers successful and delayed capture, timeouts, late events, long-press cancellation, immediate failures, rapid repeated presses and separated presses.
- The volume test covers 18 voice commands, bounds, unrelated commands, persistence and physical ALSA mixer changes.
- Local voice shutdown request and cancellation, display brightness, idle dimming, camera brightness, speaker volume and transcription preference were verified on the device.
- The native PWM example was tested separately with a mock-output timing test and visual evaluation of the physical LCD.

Run the watchdog and volume tests after TypeScript compilation. The camera hardware test requires exclusive camera access; stop the chatbot and its camera daemon before running it. It uses local temporary files.
