# Final frontend polish

The candidate keeps the 3D host, project identifiers, backend and scene bundles from the accepted IRGE release. Landing and consultation use the existing design system.

## Q72 previews

The supplied preview archive contains the two verified WebPs and manifest for each of the five Q72 geometry and asset-version pairs. The new interior role is a roof-off view of the same furnished scene. The existing asset-profile, image routes and manifest schema apply.

For a new local package, extract only the five hash directories into the copied rehearsal snapshot's `previews` folder before packaging. The packager copies that snapshot into the release's `competition-demo`. Use the original rehearsal database and bundle directories in the copied snapshot. The shared data and released package can retain their original image pairs.

To reproduce the captures, use the approved hosted viewer and the existing exact five asset directories. Point the capture command at a new preview output directory.

```powershell
$env:IRGE_CPU_CAPTURE = '1'
$env:IRGE_PLAYWRIGHT = '<playwright-core directory>'
$bundles = @(Get-ChildItem '<copied Q72 snapshot>/factory/bundles' -Recurse -Filter house-assets.json | ForEach-Object DirectoryName)
node integration/capture-house-previews.cjs '<packaged release/site>' '<new preview output>' @bundles
```

After building the candidate, run `node start-local.cjs --demo`. Open `/?competition=rehearsal` to enter through the questionnaire and replay the prepared Q72 models. The capture process uses the existing GLBs in Chrome and does not invoke Blender.
