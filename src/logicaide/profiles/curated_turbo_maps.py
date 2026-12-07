"""Curated TurboCalc v5 compressor map contours, fuel LHV constants, and efficiency interpolation."""

from __future__ import annotations

import copy
import math
from typing import Any, Mapping

FUEL_LHV_MJ_KG: dict[str, float] = {
    "93_E10": 42.5,
    "91_E10": 42.5,
    "E85": 29.38,
    "RACE_100": 44.0,
}

LB_HR_WATER_CC_MIN: float = 453.59237 / 60.0

_Point = dict[str, float]


def _pts(coords: list[list[float]]) -> list[_Point]:
    return [{"flow_lb_min": float(f), "pressure_ratio": float(pr)} for f, pr in coords]


def _compute_spine(islands_desc: list[tuple[float, list[list[float]]]]) -> list[_Point]:
    """Compute a monotonic low-PR to high-PR peak-efficiency spine from nested islands."""
    ordered = sorted(islands_desc, key=lambda item: item[0])
    lows = [min(pts, key=lambda p: p[1]) for _, pts in ordered]
    highs = [max(pts, key=lambda p: p[1]) for _, pts in reversed(ordered)]
    peak_pts = ordered[-1][1]
    cx = round(sum(p[0] for p in peak_pts) / len(peak_pts), 3)
    cy = round(sum(p[1] for p in peak_pts) / len(peak_pts), 3)
    spine_raw = sorted([*lows, [cx, cy], *highs], key=lambda p: (p[1], p[0]))
    return _pts(spine_raw)


def _build_curated_entry(
    display_name: str,
    role_tag: str,
    showcase_order: int,
    surge: list[list[float]],
    choke: list[list[float]],
    islands_desc: list[tuple[float, list[list[float]]]],
) -> dict[str, Any]:
    islands = [
        {
            "id": f"eff_{int(round(eff * 100))}",
            "efficiency": float(eff),
            "label": f"{int(round(eff * 100))}%",
            "points": _pts(pts),
        }
        for eff, pts in sorted(islands_desc, key=lambda item: item[0], reverse=True)
    ]
    return {
        "display_name": display_name,
        "role_tag": role_tag,
        "showcase_order": showcase_order,
        "surge_line": _pts(surge),
        "choke_boundary": _pts(choke),
        "efficiency_spine_points": _compute_spine(islands_desc),
        "efficiency_islands": islands,
    }


CURATED_TURBO_MAPS: dict[str, dict[str, Any]] = {
    "garrett_t3_40_trim": _build_curated_entry(
        "Garrett T3 40-Trim (Chrysler T1 / Early T03)",
        "Stock Chrysler T1",
        1,
        [[2.8, 1.19], [3.8, 1.43], [5.1, 1.66], [6.8, 1.88], [8.5, 2.14], [10.0, 2.35], [11.3, 2.63], [12.3, 2.90]],
        [[8.5, 1.24], [11.2, 1.35], [13.8, 1.56], [16.2, 1.78], [18.2, 2.00], [19.8, 2.25], [20.1, 2.40], [19.4, 2.60], [17.6, 2.78], [15.4, 2.87], [12.3, 2.90]],
        [
            (0.72, [[9.5, 1.56], [8.9, 1.70], [9.6, 1.88], [11.1, 2.04], [12.9, 2.13], [14.3, 2.13], [14.7, 2.02], [14.0, 1.84], [12.6, 1.67], [10.8, 1.55]]),
            (0.70, [[8.2, 1.38], [6.9, 1.52], [7.2, 1.75], [8.8, 2.03], [11.5, 2.33], [14.5, 2.53], [16.8, 2.49], [17.3, 2.27], [16.4, 2.00], [14.5, 1.72], [12.1, 1.50], [9.8, 1.38]]),
            (0.65, [[6.2, 1.25], [5.0, 1.40], [5.1, 1.66], [6.8, 1.88], [9.2, 2.24], [12.2, 2.62], [15.4, 2.86], [17.8, 2.72], [19.5, 2.45], [18.9, 2.10], [16.8, 1.82], [14.2, 1.54], [11.5, 1.35], [8.5, 1.24]]),
        ],
    ),
    "garrett_t3_50_trim": _build_curated_entry(
        "Garrett T3 50-Trim (Chrysler T2 / 42 mm T03)",
        "Stock Chrysler T2",
        2,
        [[3.0, 1.21], [5.2, 1.46], [7.2, 1.72], [8.9, 1.96], [11.2, 2.20], [13.7, 2.46], [16.3, 2.76], [18.5, 3.05]],
        [[8.5, 1.20], [14.0, 1.34], [18.8, 1.58], [22.8, 1.82], [25.6, 2.04], [27.3, 2.26], [27.9, 2.44], [27.1, 2.68], [24.8, 2.89], [22.0, 3.01], [18.5, 3.05]],
        [
            (0.75, [[10.6, 1.51], [10.0, 1.62], [11.2, 1.82], [13.9, 2.05], [16.8, 2.27], [19.4, 2.38], [21.6, 2.35], [21.5, 2.18], [19.8, 1.97], [16.8, 1.72], [13.5, 1.53], [11.5, 1.50]]),
            (0.70, [[8.0, 1.34], [7.1, 1.50], [8.3, 1.78], [11.2, 2.12], [15.4, 2.48], [20.1, 2.75], [24.2, 2.80], [25.5, 2.58], [25.0, 2.28], [23.0, 1.97], [19.5, 1.68], [14.8, 1.42], [10.5, 1.32]]),
            (0.65, [[5.8, 1.21], [5.1, 1.38], [6.4, 1.70], [8.9, 1.96], [12.5, 2.34], [16.3, 2.76], [20.5, 3.03], [24.8, 2.89], [27.4, 2.55], [26.8, 2.20], [24.2, 1.85], [20.0, 1.52], [14.5, 1.28], [9.5, 1.19]]),
        ],
    ),
    "mitsubishi_te04h_13c11": _build_curated_entry(
        "Mitsubishi TE04H-13C11 (OEM 1988-93)",
        "OEM Mitsu TE04H",
        3,
        [[3.8, 1.32], [5.1, 1.66], [6.5, 1.95], [8.2, 2.26], [10.8, 2.61]],
        [[12.2, 1.21], [16.8, 1.42], [20.5, 1.66], [23.5, 1.90], [24.8, 2.08], [24.5, 2.35], [23.6, 2.60], [21.5, 2.68]],
        [
            (0.74, [[11.8, 1.40], [11.1, 1.48], [12.0, 1.62], [14.1, 1.78], [16.3, 1.88], [17.2, 1.84], [16.5, 1.70], [14.8, 1.54], [13.0, 1.41]]),
            (0.72, [[10.3, 1.32], [11.2, 1.54], [13.5, 1.80], [17.0, 2.08], [20.2, 2.26], [22.2, 2.26], [22.2, 2.06], [20.0, 1.82], [17.0, 1.56], [13.5, 1.34], [11.2, 1.28]]),
            (0.68, [[8.5, 1.27], [10.0, 1.56], [13.2, 1.92], [17.8, 2.28], [21.8, 2.52], [24.4, 2.60], [24.6, 2.35], [23.6, 2.02], [20.8, 1.68], [16.8, 1.40], [12.0, 1.22]]),
        ],
    ),
    "mitsubishi_td04_15g": _build_curated_entry(
        "Mitsubishi TD04H-15G (Bolt-On Upgrade)",
        "Mitsu TD04H Upgrade",
        4,
        [[3.8, 1.38], [5.4, 1.72], [7.2, 2.05], [10.5, 2.40], [15.5, 2.75], [22.0, 2.93]],
        [[16.8, 1.20], [22.5, 1.44], [27.0, 1.70], [30.2, 1.98], [31.8, 2.25], [30.8, 2.52], [29.0, 2.74], [25.6, 2.89], [22.0, 2.93]],
        [
            (0.76, [[16.2, 1.50], [15.8, 1.62], [17.0, 1.78], [18.5, 1.90], [20.2, 1.88], [19.8, 1.72], [18.5, 1.58], [17.0, 1.48]]),
            (0.75, [[14.0, 1.36], [13.5, 1.54], [15.0, 1.78], [17.5, 2.00], [20.5, 2.14], [23.0, 2.13], [22.5, 1.92], [20.5, 1.66], [18.0, 1.42], [15.5, 1.32]]),
            (0.73, [[11.8, 1.28], [11.6, 1.52], [13.5, 1.86], [17.2, 2.22], [22.0, 2.50], [26.6, 2.61], [27.8, 2.42], [26.8, 2.08], [24.2, 1.74], [19.8, 1.42], [14.8, 1.25]]),
            (0.70, [[10.0, 1.25], [9.5, 1.54], [11.5, 1.95], [15.5, 2.38], [20.5, 2.72], [26.8, 2.78], [29.4, 2.52], [29.0, 2.15], [26.5, 1.76], [22.2, 1.42], [16.5, 1.21]]),
        ],
    ),
    "garrett_t3_60_trim_super60": _build_curated_entry(
        "Garrett T3 Super 60 (Chrysler Upgrade)",
        "Garrett Super 60 Upgrade",
        5,
        [[3.8, 1.20], [5.8, 1.42], [7.8, 1.65], [10.4, 1.88], [13.3, 2.11], [17.0, 2.35], [21.7, 2.60], [26.8, 2.84]],
        [[11.8, 1.20], [18.5, 1.38], [24.6, 1.62], [29.2, 1.84], [32.3, 2.08], [33.8, 2.30], [35.3, 2.40], [34.4, 2.58], [31.5, 2.74], [26.8, 2.84]],
        [
            (0.74, [[12.2, 1.34], [11.6, 1.44], [13.5, 1.64], [17.2, 1.88], [21.5, 2.13], [25.0, 2.28], [26.5, 2.25], [25.6, 2.08], [22.8, 1.84], [19.0, 1.58], [15.0, 1.38], [13.0, 1.32]]),
            (0.70, [[9.2, 1.20], [8.3, 1.35], [10.2, 1.64], [14.0, 1.98], [19.0, 2.32], [24.8, 2.62], [28.6, 2.70], [31.1, 2.66], [31.2, 2.42], [29.2, 2.14], [25.5, 1.82], [20.5, 1.48], [14.5, 1.24], [10.6, 1.18]]),
            (0.65, [[5.8, 1.20], [6.5, 1.42], [8.4, 1.65], [11.0, 1.88], [14.0, 2.11], [17.8, 2.35], [22.4, 2.60], [26.8, 2.84], [31.5, 2.74], [34.5, 2.52], [33.5, 2.20], [30.2, 1.86], [24.8, 1.50], [18.0, 1.26], [11.0, 1.16]]),
        ],
    ),
}


def hydrate_curated_turbo_spec(spec_out: dict[str, Any]) -> dict[str, Any]:
    """Populate empty contour lists on calibrated specs matching CURATED_TURBO_MAPS."""
    cid = str(spec_out.get("canonical_turbo_id") or spec_out.get("turbo_id") or "")
    curated = CURATED_TURBO_MAPS.get(cid)
    if curated is None or spec_out.get("calibration_pending") or not spec_out.get("calibrated", True):
        return spec_out
    for key in ("surge_line", "choke_boundary", "efficiency_spine_points", "efficiency_islands"):
        if not spec_out.get(key):
            spec_out[key] = copy.deepcopy(curated[key])
    spec_out.setdefault("curated", True)
    spec_out.setdefault("role_tag", curated["role_tag"])
    spec_out.setdefault("showcase_order", curated["showcase_order"])
    return spec_out


def _point_in_polygon(x: float, y: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    for idx in range(n):
        x1, y1 = poly[idx]
        x2, y2 = poly[(idx + 1) % n]
        if (y1 > y) != (y2 > y):
            x_int = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            if x < x_int:
                inside = not inside
    return inside


def _dist_to_polygon_norm(
    px: float, py: float, poly: list[tuple[float, float]], sx: float, sy: float
) -> float:
    best = math.inf
    n = len(poly)
    for idx in range(n):
        x1, y1 = poly[idx]
        x2, y2 = poly[(idx + 1) % n]
        dx, dy = (x2 - x1) / sx, (y2 - y1) / sy
        pxs, pys = (px - x1) / sx, (py - y1) / sy
        l2 = dx * dx + dy * dy
        t = 0.0 if l2 <= 1e-12 else max(0.0, min(1.0, (pxs * dx + pys * dy) / l2))
        d = math.hypot(pxs - t * dx, pys - t * dy)
        if d < best:
            best = d
    return best


def interpolate_compressor_efficiency(
    turbo_spec: Mapping[str, Any],
    flow_lb_min: float,
    pressure_ratio: float,
    default_eff: float = 0.72,
) -> float:
    """Interpolate compressor isentropic efficiency from closed efficiency islands."""
    if not (math.isfinite(flow_lb_min) and math.isfinite(pressure_ratio)):
        return float(default_eff)
    parsed: list[tuple[float, list[tuple[float, float]]]] = []
    for isl in turbo_spec.get("efficiency_islands") or ():
        if not isinstance(isl, Mapping) or isl.get("efficiency") is None:
            continue
        raw_eff = float(isl["efficiency"])
        eff = raw_eff / 100.0 if raw_eff > 1.0 else raw_eff
        pts_raw = isl.get("points") or isl.get("contour") or isl.get("polygon") or []
        poly = [
            (float(p["flow_lb_min"]), float(p["pressure_ratio"]))
            for p in pts_raw
            if isinstance(p, Mapping) and p.get("flow_lb_min") is not None and p.get("pressure_ratio") is not None
        ]
        if len(poly) >= 3 and math.isfinite(eff) and eff > 0.0:
            parsed.append((eff, poly))
    if not parsed:
        return float(default_eff)

    parsed.sort(key=lambda item: item[0], reverse=True)
    peak_eff, peak_poly = parsed[0]
    outer_eff, outer_poly = parsed[-1]
    sx = max(1.0, (max(p[0] for p in outer_poly) - min(p[0] for p in outer_poly)) * 0.5)
    sy = max(0.25, (max(p[1] for p in outer_poly) - min(p[1] for p in outer_poly)) * 0.5)

    for idx, (eff, poly) in enumerate(parsed):
        if _point_in_polygon(flow_lb_min, pressure_ratio, poly) or _dist_to_polygon_norm(flow_lb_min, pressure_ratio, poly, sx, sy) <= 1e-9:
            if idx == 0:
                return max(0.50, min(peak_eff, peak_eff))
            eff_in, poly_in = parsed[idx - 1]
            d_in = _dist_to_polygon_norm(flow_lb_min, pressure_ratio, poly_in, sx, sy)
            d_out = _dist_to_polygon_norm(flow_lb_min, pressure_ratio, poly, sx, sy)
            t = d_out / max(1e-9, d_in + d_out)
            return max(0.50, min(peak_eff, eff + t * (eff_in - eff)))

    cx = sum(p[0] for p in peak_poly) / len(peak_poly)
    cy = sum(p[1] for p in peak_poly) / len(peak_poly)
    d_poly = _dist_to_polygon_norm(flow_lb_min, pressure_ratio, outer_poly, sx, sy)
    d_cent = math.hypot((flow_lb_min - cx) / sx, (pressure_ratio - cy) / sy)
    falloff = 0.16 * d_poly + 0.02 * max(0.0, d_cent - 1.0)
    return max(0.50, min(peak_eff, outer_eff - falloff))


__all__ = [
    "CURATED_TURBO_MAPS",
    "FUEL_LHV_MJ_KG",
    "LB_HR_WATER_CC_MIN",
    "hydrate_curated_turbo_spec",
    "interpolate_compressor_efficiency",
]
