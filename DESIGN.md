# IRGE Design

The house is the subject. The architecture takes the largest visual area, with a clear next step and only the controls that apply to the current task.

## Foundations

| Role | Value |
|---|---|
| Canvas | `#F5F6FA` |
| Surface | `#FFFFFF` |
| Text | `#202433` |
| Secondary text | `#555E73` |
| Line | `#DDE2EF` |
| Primary action and focus | `#4859DA` |
| Primary hover | `#3948BF` |
| Active control wash | `#EDF0FF` |
| Floating panel | `rgba(251,252,255,.90)`, border `#DDE2EF`, blur 16px |
| In-scene shadows | `0 12px 36px #20274a21` |
| Type | Inter Variable 100–900, self-hosted, followed by system-ui |
| Controls | 44px minimum target. 12px radius, buttons in a shared dock 10px |
| Panels | 18px radius. 26px for large images and consultation or scene boundaries |
| Rhythm | 4, 8, 12, 16, 24, 32, 48, 64 px |
| Motion | Opacity and 8–12px of translation, 260–380ms, ease out. Reduced-motion and offline modes expose the same content immediately |

- Landing. White navigation over the application canvas. A wide editorial photograph carries the opening proposition, clearly captioned as a reference illustration. The actual public path starts with the consultation on a clean visit. Demo is an explicit action.
- Consultation. A focused native dialog with a static image, visible step count and questions on desktop. Mobile collapses the image to a short banner so options and navigation remain close together.
- Preparation. A single calm status view. Counts are based on backend states and visible copy distinguishes waiting for a model, waiting for its images, and a partial result. Render the gallery after a terminal outcome. Do not display plans until the customer asks for them.
- Gallery. Open on facades. Keep interior and plan views one action away. Capture new interiors as furnished cutaways from the same verified scenes and a comparable camera angle. Use the same room measurements under each image, with the drawing available on request. A missing image has a labelled placeholder. Opening 3D is a preview. The separate confirmation creates the workspace.
- Workspace. The selected verified scene fills the available viewport. Position the project summary and shared project dock above it near the edges. Room tools are contextual and belong to the 3D viewer. Budget, Land, project files and assistant retain the selected project. Keep the budget estimate qualified and retain the existing export, version history and clear retry or unavailable message for the verified detailed scene.
- Budget. Put the overall range and the two calculated categories above the editable rates. Name the questionnaire estimate separately. Keep dimensions and assumptions in disclosures.
- Land. Let the registered photo and overlay occupy the large left track on desktop and full width on phones. Group calibration by house placement, camera, lighting and foreground. Keep the photo and its overlay at the same aspect ratio.
- At 390px, use one column for browse and consultation, a two-row coordination of the project actions and scene tools, readable labels, visible focus and no page-width horizontal scroll.

## Sources and use

- [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) and [MIT license](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/LICENSE). Ran the locally installed Python generator for IRGE with `--design-system -p IRGE --variance 6 --motion 3 --density 4 -f markdown`. Used the proposed accessible narrative, small entrance offset and quick ease-out. The founder's cool palette and multilanguage font replace the dark palette and the suggested typography. No installation scripts run.
- [Awesome Design MD](https://github.com/VoltAgent/awesome-design-md), [Apple analysis](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/apple/DESIGN.md), [Linear analysis](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/linear.app/DESIGN.md) and [MIT license](https://github.com/VoltAgent/awesome-design-md/blob/main/LICENSE). Followed its central design-system document pattern, Apple's restrained image-led composition and Linear's sparing use of the accent for focus and actions. The reference catalog adds no runtime dependency.
- [21st Animated Hero](https://contact_2a72bbaa.21st.dev/%40ravikatiyar162/components/animated-hero-section-1), [Native Dialog](https://21st.dev/%40lailai0916/components/dialog), [Image Card](https://docs.21st.dev/%40hero_ui/components/heroui-card/with-images) and [Floating Dock](https://dev.21st.dev/@manuarora700/components/floating-dock). Adapted side-aligned hero text, dialog hierarchy, image-led cards and grouped touch controls with original HTML/CSS. Tools keep a fixed size on hover. The examples target React/Tailwind and individual licenses apply to their code. No component code or assets copied.
- [Magic MCP](https://github.com/21st-dev/magic-mcp). Reviewed the ISC repository, client and account setup. No authorized connection was available during this implementation. Used public component examples instead.
- [React Bits Animated Content](https://reactbits.dev/animations/animated-content), [React Bits source and installation](https://github.com/DavidHDev/react-bits) and [MIT with Commons Clause license](https://github.com/DavidHDev/react-bits/blob/main/LICENSE.md). Used the one-time soft reveal pattern in a new vanilla implementation. The published example targets React and its installation paths were reviewed without running them.
- [GSAP installation](https://gsap.com/docs/v3/Installation/) and [Standard license](https://gsap.com/community/standard-license/). Vendored the original GSAP 3.13.0 browser build with its notice after verifying the package's npm SHA-512 integrity. Use its small transition lifecycle inside the existing HTML and JS. No plugins, CDN requests or runtime setup.
- [Inter source and SIL OFL notice](https://github.com/google/fonts/tree/main/ofl/inter). The local variable font and license travel with the offline browser assets.
- Founder's two references informed the high photographic coverage, light header and cool floating project tools. The landing photograph is an editorial illustration commissioned for IRGE. Gallery scenes and every project surface remain tied to their own verified assets.
