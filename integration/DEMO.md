# IRGE integrated staging demo

Extract the ZIP, install Node.js 24 or use Node.js 22.22.3, and double-click `Start IRGE.cmd` on Windows. On any supported platform run `node serve.cjs` from the extracted folder. Open http://127.0.0.1:18789 in Chrome or Edge. The server binds to the local machine and works without internet access after extraction. Keep the terminal open during the demo.

Try the description “Нас четверо, 118 м², 3 спальни, 2 санузла, без котельной.” Open the exact result’s 3D view. Switch between exterior, roofless view, walking, flight, and the 2D plan. WASD moves the camera, dragging looks around, and Space and C change flight altitude. The room picker switches to walk mode. The explorer’s “Базовая 3D” button opens the checksum-verified reference of the same plan. Use “Детальная 3D” to return to PBR.

The other verified requests are 96 m² with two bedrooms and 160 m² with four bedrooms, both with two bathrooms and no utility room. The included Node backend, asset bundles, and frontend stay local. A writable `offers.sqlite` preserves offers between starts. Start on another port with `node serve.cjs 18900` if needed. Independently downloadable offline HTML walkthroughs need only a WebGL2 browser.
