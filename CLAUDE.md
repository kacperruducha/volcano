# Volcano

Web guitar effect: fuzz inside the delay feedback loop. Design in `SPEC.md`.

## Rules
- Never commit `display/`, `image/` or `gitara - komputer.jpg`: they are the
  user's private reference material (`.gitignore` covers them).
- Everything in the repo is in English: UI text, code, comments, docs, commits.
  Conversation with the user stays in Polish.
- After every iteration, save a screenshot of the UI to `screenshots/` as
  `NN-short-name.png` (next number). Headless Chrome works:
  `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars --window-size=1280,1000 --screenshot="$PWD/screenshots/NN-name.png" http://localhost:8001/Volcano/`
- Presets live in `src/presets.js`. Whenever the engine changes (mappings,
  ranges, new stages), review every preset so it still sounds as its name says.

## Run
`python3 -m http.server 8001` in `instrumenty/`, then http://localhost:8001/Volcano/

## The user's setup
Ibanez AF55 → Focusrite Scarlett Solo 3rd gen (input 2 INST, INST switch on)
→ monitors. Alternative: Blackstar HT-5R MK III XLR out → Scarlett input 1.
