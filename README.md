# pi-speak

Local text-to-speech for Pi.

## Install

```bash
pi install ssh://git@github.com/s1m0n38/pi-speak
```

## Usage

The extension registers:

- `speak` tool that the agent can use to synthesize speech locally via Kokoro;
- `/speak` for voice, speed, and backend settings;
- `Ctrl+Alt+X` to speak the last agent message;
- `Ctrl+Alt+S` to stop the currently playing speech and drop queued audio.

By default speech is synthesized in-process with a downloaded Kokoro model. In `/speak` → `Backend` you can instead point at a remote Kokoro server exposing the OpenAI-compatible `/v1/audio/speech` endpoint (e.g. kokoro-fastapi in Docker at `http://localhost:8880`); voice and speed are sent with each request.

To develop or run it from a checkout:

```bash
npm install --ignore-scripts
pi -e /absolute/path/to/pi-speak
```

While iterating on setup, enable the debug-only onboarding command when starting Pi:

```bash
PI_SPEAK_DEBUG=1 pi -e /absolute/path/to/pi-speak
```

Then run `/speak-onboarding` to replay the complete onboarding flow. The command is not registered unless `PI_SPEAK_DEBUG=1`.

## Development

```bash
npm run check   # tsc --noEmit
npm test        # check + node scripts/run-tests.mjs
```
