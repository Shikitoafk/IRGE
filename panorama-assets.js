'use strict';
// Eye-level path-traced panoramas of the exact fixed IRGE 118 plan, rendered in Blender.
// +Y is centered in every sphere. The room's preferred look direction may differ.
const IRGEPanoramaAssets=[
  {
    "approved": true,
    "kind": "geometry-render",
    "geometryVersion": "irge-pano-geometry-v1",
    "planHash": "1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406",
    "hotspotId": "room-1",
    "eye": [
      5.151549154227194,
      2.1969769699788446,
      1.53
    ],
    "yaw": 0,
    "pitch": 0,
    "imageYaw": 0,
    "image": "panoramas/irge-118-room-1.webp",
    "depth": "panoramas/irge-118-room-1.bin"
  },
  {
    "approved": true,
    "kind": "geometry-render",
    "geometryVersion": "irge-pano-geometry-v1",
    "planHash": "1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406",
    "hotspotId": "room-2",
    "eye": [
      5.773873438529844,
      5.063953939957689,
      1.53
    ],
    "yaw": -1.42,
    "pitch": 0,
    "imageYaw": 0,
    "image": "panoramas/irge-118-room-2.webp",
    "depth": "panoramas/irge-118-room-2.bin"
  },
  {
    "approved": true,
    "kind": "geometry-render",
    "geometryVersion": "irge-pano-geometry-v1",
    "planHash": "1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406",
    "hotspotId": "room-3",
    "eye": [
      3.3,
      3.41,
      1.53
    ],
    "yaw": -2.32,
    "pitch": 0,
    "imageYaw": 0,
    "image": "panoramas/irge-118-room-3.webp",
    "depth": "panoramas/irge-118-room-3.bin"
  },
  {
    "approved": true,
    "kind": "geometry-render",
    "geometryVersion": "irge-pano-geometry-v1",
    "planHash": "1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406",
    "hotspotId": "room-6",
    "eye": [
      2.56,
      7.12,
      1.53
    ],
    "yaw": -0.32,
    "pitch": 0,
    "imageYaw": 0,
    "image": "panoramas/irge-118-room-6.webp",
    "depth": "panoramas/irge-118-room-6.bin"
  },
  {
    "approved": true,
    "kind": "geometry-render",
    "geometryVersion": "irge-pano-geometry-v1",
    "planHash": "1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406",
    "hotspotId": "outside",
    "eye": [
      6.5,
      -6.12,
      1.53
    ],
    "yaw": -0.21686991766604255,
    "pitch": 0.035,
    "imageYaw": 0,
    "image": "panoramas/irge-118-outside.webp",
    "depth": "panoramas/irge-118-outside.bin"
  }
];
if(typeof module!=='undefined')module.exports=IRGEPanoramaAssets;
