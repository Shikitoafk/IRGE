"""Audit a fixed graph sample of the official Modified Swiss Dwellings archive."""

import argparse
from collections import Counter, defaultdict
import hashlib
import io
import json
import math
from pathlib import Path
import random
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
import zipfile

import shapely


URL = "https://zenodo.org/records/17294451/files/msd_01_json.zip"
ARCHIVE_SIZE = 319874592
ARCHIVE_MD5 = "3368b047832b541ba2b6b5f71fdd6c86"
SEED = 862470
SAMPLE = 16


class RemoteArchive(io.RawIOBase):
    """A read-only range source, with a small cache for ZIP member headers/bodies."""

    def __init__(self):
        self.position = self.offset = 0
        self.cache = b""

    def seekable(self):
        return True

    def tell(self):
        return self.position

    def seek(self, offset, whence=0):
        self.position = (0, self.position, ARCHIVE_SIZE)[whence] + offset
        if self.position < 0:
            raise ValueError("Invalid ZIP offset")
        return self.position

    def read(self, size=-1):
        start = self.position
        end = min(start + size, ARCHIVE_SIZE) if size >= 0 else ARCHIVE_SIZE
        if end <= start:
            return b""
        if not (self.offset <= start and end <= self.offset + len(self.cache)):
            last = min(max(end, start + 65536), ARCHIVE_SIZE) - 1
            request = Request(f"{URL}?download=1&range={start}-{last}",
                              headers={"Range": f"bytes={start}-{last}"})
            for attempt in range(3):
                try:
                    with urlopen(request, timeout=20) as response:
                        expected = f"bytes {start}-{last}/{ARCHIVE_SIZE}"
                        if response.status != 206 or response.headers.get("Content-Range") != expected:
                            raise ValueError("Unexpected archive range")
                        self.cache = response.read()
                        if len(self.cache) != last - start + 1:
                            raise ValueError("Truncated archive range")
                    break
                except (TimeoutError, URLError) as error:
                    if attempt == 2 or isinstance(error, HTTPError) and error.code not in (429, 500, 502, 503, 504):
                        raise
                    time.sleep(1 + attempt)
            self.offset = start
        self.position = end
        return self.cache[start - self.offset:end - self.offset]


def rooms(vertices, edges):
    units = defaultdict(set)
    unit_by_node = {}
    room_types, connection_types = Counter(), Counter()
    nonrectangular = polygons = 0
    for key, room in vertices.items():
        unit, usage = room.get("unit_id"), room.get("unit_usage")
        if not isinstance(unit, (int, float)) or not math.isfinite(unit) or usage != "RESIDENTIAL":
            continue
        units[unit].add(key)
        unit_by_node[key] = unit
        room_types[room.get("roomtype", "Undefined")] += 1
        wkt = room.get("geom")
        shape = shapely.from_wkt(wkt, on_invalid="ignore") if isinstance(wkt, str) else None
        if shape is not None and shape.is_valid and shape.area > 0:
            polygon = shape.simplify(.04, preserve_topology=True)
            if polygon.area > 0:
                polygons += 1
                nonrectangular += polygon.area / polygon.minimum_rotated_rectangle.area < .90

    edges_by_vertex = defaultdict(set)
    for edge in edges.values():
        a, b = edge["source"], edge["target"]
        if a == b:
            continue
        assert a in vertices and b in vertices, "Unknown graph endpoint"
        if a not in unit_by_node or unit_by_node[a] != unit_by_node.get(b):
            continue
        edges_by_vertex[a].add(b)
        edges_by_vertex[b].add(a)
        connection_types[edge["connectivity"]] += 1

    connected = cyclic = tree = 0
    for keys in units.values():
        if len(keys) < 2:
            continue
        seen, components = set(), 0
        for first in keys:
            if first in seen:
                continue
            todo = [first]
            seen.add(first)
            components += 1
            while todo:
                for vertex in (edges_by_vertex[todo.pop()] & keys) - seen:
                    seen.add(vertex)
                    todo.append(vertex)
        links = sum(len(edges_by_vertex[v] & keys) for v in keys) // 2
        cyclic += links - len(keys) + components > 0
        connected += components == 1
        tree += components == 1 and links == len(keys) - 1
    return Counter({
        "residentialUnits": len(units), "unitsWithMultipleNodes": sum(len(keys) > 1 for keys in units.values()),
        "connectedUnits": connected, "connectedTreeUnits": tree, "unitsWithCycles": cyclic,
        "validRoomPolygons": polygons, "nonRectangularRoomPolygons": nonrectangular,
    }), room_types, connection_types


def audit(archive, full):
    candidates = sorted(info.filename for info in archive.infolist() if info.filename.endswith("_graph.json"))
    random.Random(SEED).shuffle(candidates)
    buildings, plans = set(), set()
    records, aggregate, room_types, edge_types, source_split = [], Counter(), Counter(), Counter(), Counter()
    for member in candidates:
        raw = archive.read(member)  # ZipFile verifies each accessed member's CRC-32.
        graph = json.loads(raw)
        props = graph["properties"]
        building, plan = props["building_id"], props["plan_id"]
        if building in buildings or plan in plans:
            continue
        totals, types, relations = rooms(graph["vertices"], graph["edges"])
        if not totals["residentialUnits"]:
            continue
        buildings.add(building)
        plans.add(plan)
        aggregate.update(totals)
        room_types.update(types)
        edge_types.update(relations)
        source_split[props["ml_type"]] += 1
        records.append({"member": member, "sha256": hashlib.sha256(raw).hexdigest(), "counts": dict(totals)})
        print(f"Verified official member {len(records)}/{SAMPLE}", flush=True)
        if len(records) == SAMPLE:
            break
    assert len(records) == len(buildings) == len(plans) == SAMPLE
    return {
        "source": "Wassim Jabi, Modified Swiss Dwellings JSON Dataset (2025)",
        "sourceDoi": "10.5281/zenodo.17294451", "parentDoi": "10.5281/zenodo.7788422",
        "license": "CC BY 4.0", "archiveMd5Published": ARCHIVE_MD5,
        "wholeArchiveMd5Verified": full, "memberCrcVerified": True, "shuffleSeed": SEED,
        "graphFiles": len(candidates), "sampledFloors": len(records), "distinctBuildings": len(buildings),
        "distinctPlanIds": len(plans), "archiveSplitLabels": dict(source_split),
        "counts": dict(aggregate), "roomTypes": dict(room_types), "sourceEdgeLabels": dict(edge_types),
        "shapely": shapely.__version__, "members": records, "externalTrainingPlans": 0,
        "scope": "Archive sample for domain/topology inspection only. Within-unit published graph links. "
                 "Non-rectangular room proxy: area / minimum rotated rectangle area < 0.90 after 4 cm simplification. "
                 "Aggregates exclude raw coordinates, building identifiers and apartment identifiers.",
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("out", type=Path)
    parser.add_argument("--archive", type=Path, help="Optional complete official ZIP. Otherwise read HTTP ranges.")
    args = parser.parse_args()
    if args.archive:
        with args.archive.open("rb") as handle:
            assert hashlib.file_digest(handle, "md5").hexdigest() == ARCHIVE_MD5, "Wrong official archive bytes"
    with zipfile.ZipFile(args.archive or RemoteArchive()) as archive:
        report = audit(archive, bool(args.archive))
    args.out.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
