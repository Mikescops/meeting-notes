# Meeting notes

Record a conversation (or open an audio file), get a transcript with speakers, paste it into Claude.
A live preview shows the words while you record; the final transcript is a second, more accurate pass.
Transcription and speaker separation run in the browser. No server and no account.

## Put it online

The microphone only works on an https page.

- **GitHub Pages:** push this folder to a repository's `main` branch and set Settings > Pages > Source to "GitHub Actions". Every push then publishes the site (`.github/workflows/pages.yml`).
- **Any other static host:** `npm ci && npm run build`, then upload `dist/`.

To work on it: `npm ci && npm run dev`, then open the address shown.

## Know before you rely on it

- A web page cannot record with the screen locked. For that, use the phone's own recorder and open the file here.
- The first use downloads about 85 MB (speech model and voice model), then it is kept in the browser.
- Recordings are saved in the browser every 5 seconds and offered again if the page closes. One that was copied, shared or saved is removed when the next recording starts.
- Online meetings: on a computer, tick "also record a browser tab" and share the meeting's tab with its audio.

## Files

- `src/App.jsx` the interface (React, Google's Material 3 components); `src/Shapes.jsx` the animated shapes; `src/tokens.css` the colour scheme; `src/engine.js` speech and voices; `src/recorder.js` microphone; `src/recordings.js` storage
- `public/asr-*.js` and `public/speaker-worker.js` run the models in workers; `public/sw.js` offline use and threads
- `public/engine/` small engine files, unchanged copies from tinyasr, sherpa-onnx, pyannote and Silero (licences below)
- Remote files are pinned to exact versions and checked by SHA-256 (list at the top of `src/engine.js`)

## Licences

This code: Apache-2.0. It uses:

- tinyasr and its models, Apache-2.0, https://github.com/dkaraush/tinyasr (`asr-*.js` contain its code)
- sherpa-onnx, Apache-2.0, https://github.com/k2-fsa/sherpa-onnx
- pyannote segmentation 3.0, MIT, https://huggingface.co/pyannote/segmentation-3.0
- CAM++ voice model from 3D-Speaker, Apache-2.0, https://github.com/modelscope/3D-Speaker
- Silero VAD, MIT, https://github.com/snakers4/silero-vad
- React, MIT; @material/web and Material Symbols, Apache-2.0; Roboto Flex, SIL Open Font License
