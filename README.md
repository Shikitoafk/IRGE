# IRGE

IRGE helps a family explore a concept for a single-storey home. Answer five questions or describe the home in one sentence. Compare three floor plans, tour a model, and place it manually on a photo of the plot.

## Run locally

No framework, service credentials, or build step are required. Open `index.html` in a browser, or run a local static server:

```sh
python3 -m http.server 8000
```

Then open `http://localhost:8000`. For offline use, keep the assets next to `index.html`.

## Tests

```sh
node test.cjs
node test-brief.cjs
node test-description.cjs
node test-tour.cjs
```

The project uses a deterministic layout engine. Its output is a concept, not a survey, engineering drawing, or construction plan. The 3D tour and plot preview use the selected plan geometry. The architectural short is an illustration, not a render of the user's plan. Photos remain in browser memory and are not uploaded. The plot dialog can export the photo and positioned model together as a local PNG. Brief settings use local browser storage when available.

The bundled typeface notice is in `typography-license.txt`.
