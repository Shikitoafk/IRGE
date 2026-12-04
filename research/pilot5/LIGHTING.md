# Pilot 5 lighting comparison

This experiment uses variant five from the [verified Pilot 5 five-house gallery](https://github.com/Shikitoafk/IRGE/tree/4ece9d634a1138e091cfd3c4649c9e4a97f852c2/research/pilot5/results). It uses the original canonical 60 m² HouseSpec `d8d8fef028515aa3b65d49759993843dd107a4dfb84e020b7ee4b4e0e7f85dd2`. The experiment runs in its own output folder and leaves the accepted competition archive and four-sample product evidence intact.

Both bakes use the packaged exporter and licensed surfaces, the same recorded HouseSpec bytes, OPTIX, full textures, a 2048 px atlas and denoising. The verification hashes every GLB accessor buffer, primitive layout and node transform, and checks both exact-version preview pairs against the same camera positions and modes.

The four-sample bake took **9.6 seconds**. The 256-sample bake took **63.3 seconds**. At the same living-room camera, the 256-sample view reduces mottling on the sofa and the slatted cabinet. This is a visual comparison of one scene.

[4 samples](results/lighting/interior-4.webp) · [256 samples](results/lighting/interior-256.webp) · [File hashes and timings](results/lighting/comparison.json) · [Offline verification](results/lighting/offline.json)

The GPU bake completed and saved the original denoised PNG before an unrelated Blender process caused the watchdog to interrupt GLB export. The recovery uses that PNG and the logged lightmap scale. It keeps the binary GLB chunks from the four-sample control and updates only the lightmap exposure metadata. The upgraded scene is a separate asset version.

## Reproduce

Build the [local Pilot 5 package](README.md#run-the-candidate-locally). Run the comparison in a fresh short output directory while the renderer is free.

```powershell
node integration/pilot5/quality-bake.cjs '<Blender executable>' '<packaged Pilot 5>' research/pilot5/results/lighting/house-spec.json '<short output directory>'
```

If a separate Blender process starts on Windows, the test stops its own render. To reuse a completed four-sample control after an interruption, rerun the same command with `--resume`. The report records the final render folders. Capture both with the same packaged viewer and pass the capture directory to the comparison verifier.

When an interrupted 256-sample output contains a fully denoised PNG and the exporter has logged the scale and entered export, recover it without another GPU bake.

```powershell
node integration/pilot5/recover-baked-lighting.cjs '<packaged Pilot 5>' '<short output directory>' '<interrupted 256-sample render>'
```

```powershell
$env:IRGE_CPU_CAPTURE='1'
$env:IRGE_PLAYWRIGHT='<packaged Pilot 5>/viewer/source/node_modules/playwright-core'
node integration/capture-house-previews.cjs '<packaged Pilot 5>/release/site' '<preview output>' '<four-sample render>' '<256-sample render>'
node integration/pilot5/verify-bake-comparison.cjs '<short output directory>' '<preview output>' '<comparison evidence directory>'
```

To build the offline interactive scene from the verified 256-sample asset directory, run this from the repository root.

```powershell
$env:NODE_PATH='<packaged Pilot 5>/viewer/source/node_modules'
node viewer/source/package-viewer.cjs factory '<256-sample render>' '<offline-demo.html>'
```
