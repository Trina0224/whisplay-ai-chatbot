# Pi Zero 2 W camera double-click fix

This branch records the repair tested on a Raspberry Pi Zero 2 W with the original Whisplay HAT and an IMX708 Wide camera. It uses the actual installed chatbot revision, `509b4462069a1166d59d3192b892b97a4818bac4` (Whisplay AI Chatbot v2.1.9),.

## What changed

- The chatbot accepts short button presses up to 650 ms and double clicks within 1500 ms. The minimum manual-recording duration is 700 ms so short taps do not enter speech recognition.
- The separate PiSugar/Whisplay driver moves button callbacks to a FIFO dispatch thread. Its GPIO polling thread records edges even when a callback waits on the hardware daemon's lock. The driver logs capture time and dispatch delay.

The driver patch in this directory is for PiSugar/Whisplay commit `736975188ebbe146d319e450aad19c218a310611`. Both changes are required to reproduce the tested repair.

## Reproduce on clean checkouts

Build the chatbot from this branch with its normal build command. Apply the driver patch to a clean checkout of the matching driver revision:

```bash
cd ~/Whisplay
git apply --check ~/whisplay-ai-chatbot/docs/device-fixes/whisplay-button-event-queue.patch
git apply ~/whisplay-ai-chatbot/docs/device-fixes/whisplay-button-event-queue.patch
sudo systemctl restart whisplay-daemon
```

The running test device already has these edits. No network settings, API credentials, runtime data, or user photos are included.

## Validation

- Python compilation and JavaScript syntax checks passed.
- Simulated two quick presses with a 200 ms delay in each callback and verified that all four ordered GPIO transitions were retained.
- On hardware, a rapid double-click captured all four transitions. The second press waited 408 ms for dispatch and was retained. The chatbot entered camera mode.
- One shutter press produced a valid 560 × 480 JPEG. A subsequent long press transcribed a voice question, OpenAI Vision analyzed the photograph, and all six audio response segments played. The chatbot returned to standby.
