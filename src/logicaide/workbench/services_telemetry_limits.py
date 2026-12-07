"""Vehicle catalog enrichment helper for compiled profile safety and sensor limits."""

from __future__ import annotations

from collections.abc import Mapping
import json
import math
from pathlib import Path
from typing import Any

from logicaide.catalog.sqlite_store import get_vehicle_and_latest_revision

_UNCOMPILED_LIMITS: dict[str, Any] = {
    "compiled": False,
    "rev_limit_rpm": None,
    "overboost_fuel_cut_kpa": None,
    "max_boost_ceiling_kpa": None,
    "map_sensor_bar": None,
}


def _opt_pos_float(value: Any) -> float | None:
    """Return a positive finite float, or ``None`` when absent or invalid."""
    if value is None or isinstance(value, bool):
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    return num if math.isfinite(num) and num > 0.0 else None


def _opt_pos_int(value: Any) -> int | None:
    """Return a positive finite integer, or ``None`` when absent or invalid."""
    num = _opt_pos_float(value)
    if num is None:
        return None
    ival = int(round(num))
    return ival if ival > 0 else None


def _extract_compiled_limits(latest_revision: Mapping[str, Any] | None) -> dict[str, Any]:
    """Parse ``profile_json`` from a revision row into a normalized limits dict."""
    if not isinstance(latest_revision, Mapping):
        return dict(_UNCOMPILED_LIMITS)
    raw_json = latest_revision.get("profile_json")
    profile: Any = None
    if isinstance(raw_json, Mapping):
        profile = raw_json
    elif isinstance(raw_json, str) and raw_json.strip():
        try:
            profile = json.loads(raw_json)
        except (TypeError, ValueError):
            profile = None
    if not isinstance(profile, Mapping):
        return dict(_UNCOMPILED_LIMITS)

    ecu_raw = profile.get("ecu_and_sensors")
    turbo_raw = profile.get("turbo_and_intercooler")
    ecu = ecu_raw if isinstance(ecu_raw, Mapping) else {}
    turbo = turbo_raw if isinstance(turbo_raw, Mapping) else {}
    return {
        "compiled": True,
        "rev_limit_rpm": _opt_pos_int(ecu.get("rev_limit_rpm")),
        "overboost_fuel_cut_kpa": _opt_pos_float(ecu.get("overboost_fuel_cut_kpa")),
        "max_boost_ceiling_kpa": _opt_pos_float(turbo.get("max_boost_ceiling_kpa")),
        "map_sensor_bar": _opt_pos_int(ecu.get("map_sensor_bar")),
    }


def enrich_vehicles_with_compiled_limits(
    vehicles: list[dict[str, Any]],
    db_path: Path | str,
) -> list[dict[str, Any]]:
    """Return shallow copies of ``vehicles`` with ``compiled_limits`` attached."""
    enriched: list[dict[str, Any]] = []
    for vehicle in vehicles:
        row = dict(vehicle)
        car_id = row.get("car_id")
        record = (
            get_vehicle_and_latest_revision(str(car_id), db_path)
            if car_id is not None and str(car_id).strip()
            else None
        )
        latest = record.get("latest_revision") if isinstance(record, Mapping) else None
        row["compiled_limits"] = _extract_compiled_limits(latest)
        enriched.append(row)
    return enriched
