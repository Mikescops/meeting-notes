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

- A web page cannot record with the phone locked. For that, use the phone's own recorder and open the file here.
- The first use downloads about 80 MB (speech model and voice model), then it is kept in the browser and works offline.
- Recordings, transcripts and names are kept in this browser only, until you delete them. Clearing the site's data removes them, and they don't sync between devices. On an iPhone, add the page to the home screen: Safari may clear data of sites it hasn't seen for a while.
- Online meetings need Chrome, Edge or another Chromium browser on Windows and macOS: Firefox and Safari can't record shared sound. Choose "In a browser tab", or "In an app" for Discord, Zoom and others, then Entire screen with its audio switched on. Use headphones, or the others are heard twice. Your microphone and the meeting are kept on separate channels (left and right), so your own words are labelled for you. On Linux the app option works in Firefox too, and needs this once per session:

      pactl load-module module-remap-source master="$(pactl get-default-sink).monitor" source_name=computer_sound source_properties=device.description=Computer-sound

  To undo it: `pactl unload-module module-remap-source`.
- On a computer: Space records, stops and plays; audio files can be dropped anywhere.

## Files

- `src/App.jsx` the interface (React, Google's Material 3 components); `src/Shapes.jsx` the animated shapes; `src/tokens.css` the colour scheme; `src/engine.js` speech and voices; `src/recorder.js` microphone; `src/recordings.js` storage; `src/text.js` French and English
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
