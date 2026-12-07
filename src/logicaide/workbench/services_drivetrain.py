"""Workbench drivetrain catalog, compressor-map spec, and build evaluator services."""

from __future__ import annotations

import copy
import json
import math
from pathlib import Path
import re
from typing import Any

from logicaide.profiles.compiler import (
    DOHC_SWAP_HEADS, HYBRID_FULL_SWAP_MODS, HYBRID_K_DOHC_MODS, K_BLOCKS, NATIVE_HEADS,
    ProfileCompilationError, SG_REF, SWAP_BLOCKS, crosscheck_injector_batoff,
    evaluate_mopar_compatibility, resolve_turbo_spec, verify_fuel_scaling,
)
from logicaide.profiles.curated_turbo_maps import (
    CURATED_TURBO_MAPS, FUEL_LHV_MJ_KG, LB_HR_WATER_CC_MIN,
    hydrate_curated_turbo_spec, interpolate_compressor_efficiency,
)
from logicaide.profiles.turbo_importer import KG_S_TO_LB_MIN, LB_MIN_TO_KG_S, RHO_AIR_REF_KG_M3

_SAFE_TURBO_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_.-]*$")
_PSI_TO_KPA, _R_AIR_KJ_KG_K, _CP_AIR_KJ_KG_K = 6.894757293168361, 0.287058, 1.005
_GAMMA_EXP, _T_REF_K, _P_REF_KPA, _KMH_PER_MPH = 0.4 / 1.4, 298.15, 101.325, 1.609344

_BLOCKS: tuple[dict[str, Any], ...] = tuple(
    {"id": bid, "block_code": bid, "label": lbl, "nominal_bore_mm": 87.5, "stroke_mm": st, "bore_center_spacing_mm": 101.6, "displacement_cc": cc, "displacement_l": dl, "block_family": fam, "default_head_bolt_mm": hb, "cross_drilled_block": xd}
    for bid, lbl, st, cc, dl, fam, hb, xd in (
        ("2.2L_K", "2.2L K-Block (87.5 x 92.0 mm)", 92.0, 2212.86, 2.213, "K_BLOCK", 11, True),
        ("2.5L_K", "2.5L K-Block (87.5 x 104.0 mm)", 104.0, 2501.5, 2.501, "K_BLOCK", 11, True),
        ("2.0L_ECC", "2.0L Neon ECC Block (87.5 x 83.0 mm)", 83.0, 1996.4, 1.996, "SWAP_BLOCK", 10, False),
        ("2.4L_EDZ", "2.4L EDZ / SRT-4 Block (87.5 x 101.0 mm)", 101.0, 2429.3, 2.429, "SWAP_BLOCK", 10, False),
    )
)
_HEADS: tuple[dict[str, Any], ...] = tuple(
    {"id": hid, "head_code": hid, "label": lbl, "valves": v, "cam_architecture": cam, "head_group": grp, "default_ve_peak": ve}
    for hid, lbl, v, cam, grp, ve in (
        ("8V_445_BATHTUB", "8V SOHC Open (#445 Bathtub)", 8, "SOHC", "NATIVE", 0.80),
        ("8V_782_SWIRL", "8V SOHC Fast-Burn Swirl (#782)", 8, "SOHC", "NATIVE", 0.84),
        ("LOTUS_16V_T3", "1991-1993 Lotus 16V DOHC (Turbo III)", 16, "DOHC", "NATIVE", 0.92),
        ("MASERATI_16V_TC", "1988-1991 Maserati 16V DOHC (TC)", 16, "DOHC", "NATIVE", 0.90),
        ("NEON_ECC_20_DOHC", "Neon ECC 2.0L 16V DOHC", 16, "DOHC", "DOHC_SWAP", 0.94),
        ("EDZ_24_DOHC", "2.4L EDZ / SRT-4 16V DOHC", 16, "DOHC", "DOHC_SWAP", 0.94),
    )
)
_TRANSAXLES: tuple[dict[str, Any], ...] = tuple(
    {"id": tid, "transaxle_code": tid, "label": lbl, "type": tp, "forward_ratios": gr, "final_drive_ratio": fd, "available_final_drives": fds}
    for tid, lbl, tp, gr, fd, fds in (
        ("A525", "A525 5-Speed Manual", "5-spd Manual", [3.20, 2.08, 1.36, 1.00, 0.72], 3.56, [3.05, 3.56, 3.85]),
        ("A555", "A555 Getrag HD 5-Speed", "5-spd Getrag HD", [3.25, 2.08, 1.36, 1.03, 0.72], 3.85, [3.85]),
        ("A568", "A568 Getrag/NPG 5-Speed", "5-spd Getrag/NPG", [3.52, 2.08, 1.35, 0.97, 0.73], 3.85, [3.50, 3.85, 3.94]),
        ("NV_T350", "NV-T350 (A578) 5-Speed", "5-spd Manual", [3.50, 1.95, 1.36, 0.97, 0.72], 3.94, [3.55, 3.94]),
        ("A413", "A413 3-Speed TorqueFlite", "3-spd Automatic", [2.74, 1.54, 1.00], 3.02, [3.02, 3.22, 3.56]),
    )
)
_FUELS: tuple[dict[str, Any], ...] = tuple(
    {"id": fid, "fuel_grade": fid, "label": lbl, "stoich_afr": afr, "specific_gravity": sg, "latent_heat_vap_kj_kg": lh, "wot_target_afr": wot, "lhv_mj_kg": FUEL_LHV_MJ_KG[fid]}
    for fid, lbl, afr, sg, lh, wot in (
        ("93_E10", "93 Octane E10 Pump", 14.1, 0.742, 360.0, 11.6),
        ("91_E10", "91 Octane E10 Pump", 14.1, 0.742, 360.0, 11.5),
        ("E85", "E85 (85% Ethanol)", 9.8, 0.785, 840.0, 8.0),
        ("RACE_100", "100 Octane Unleaded Race", 14.6, 0.735, 340.0, 12.0),
    )
)
_DEFAULT_PROFILE: dict[str, Any] = {
    "identity_and_chassis": {"car_id": "workbench_draft_build", "year": 1990, "make": "Dodge", "model": "Shadow", "trim": "Workbench Draft", "chassis_code": "P-body", "curb_weight_kg": 1195.0, "drag_area_cda_m2": 0.69},
    "engine_bottom_end": {"block_code": "2.2L_K", "nominal_bore_mm": 87.5, "overbore_in": 0.0, "actual_bore_mm": 87.5, "stroke_mm": 92.0, "bore_center_spacing_mm": 101.6, "displacement_cc": 2212.86, "compression_ratio": 8.1, "head_bolt_size_mm": 11, "cross_drilled_block": True, "piston_valve_reliefs": False, "deck_modifications": []},
    "cylinder_head_and_cam": {"head_code": "8V_782_SWIRL", "valves": 8, "cam_architecture": "SOHC", "compatibility_tier": "BOLT_ON_NATIVE", "required_swap_mods": []},
    "transaxle_and_gearing": {"transaxle_code": "A555", "assembly_tag": "P4539555_T2_385", "forward_ratios": [3.25, 2.08, 1.36, 1.03, 0.72], "final_drive_ratio": 3.85, "tire_spec": {"section_width_mm": 205, "aspect_ratio_pct": 55, "rim_diameter_in": 15, "loaded_radius_factor": 0.97, "rollout_circumference_in": 72.76}, "vss_pulses_per_rev": 8},
    "fuel_system": {
        "fuel_grade": "93_E10", "stoich_afr": 14.1, "specific_gravity": 0.742, "latent_heat_vap_kj_kg": 360.0,
        "regulator_topology": "MANIFOLD_REFERENCED_1_TO_1", "fmu_ratio": None, "base_fuel_pressure_psi": 55.0,
        "rated_injector_pressure_psi": 43.5, "rated_injector_flow_lb_hr": 46.0, "effective_flow_lb_hr": 51.72, "injector_impedance": "LOW_Z_PEAK_HOLD",
        "batoff_deadtime_ms": {"voltage_points_v": [8, 9, 10, 11, 12, 13, 14, 15], "deadtime_ms": [1.75, 1.42, 1.15, 0.94, 0.78, 0.66, 0.56, 0.49], "pressure_slope_ms_per_psi": 0.0065, "short_pulse_knee_ms": 1.05, "min_linear_pw_ms": 1.35},
        "fuel_pump": {"model": "Walbro GSS342 255 HP", "rewired": True, "flow_lph_at_13_5v": 228.0, "voltage_derated_curve": [{"voltage_v": 13.5, "pressure_psi": 55.0, "flow_lph": 228.0}]},
    },
    "turbo_and_intercooler": {"turbo_id": "garrett_t3_super60_t2", "turbo_spec_ref": "profiles/turbo/garrett_t3_super60_t2/turbo_spec.json", "wastegate_type": "INTERNAL_ACTUATOR", "base_spring_psi": 10.0, "max_boost_ceiling_kpa": 190.0, "intercooler": {"type": "STOCK_TURBO_II_SIDE_MOUNT", "effectiveness": 0.64, "pressure_drop_kpa": 9.0}, "intake_tract_loss_kpa": 4.0, "bov_bypass_valve": "Compressor bypass valve"},
    "ecu_and_sensors": {"ecu_family": "SBEC_SINGLE_BOARD", "ecu_part_number": "P5234890", "eprom_size_bytes": 32768, "rom_manifest_ref": "rom/rom_manifest.json", "pin11_continuity_verified": True, "pin2_3_25_45_verified": True, "fuel_table_architecture": "CHRYSLER_2D_PEFTBL", "iat_reference_c": 60, "map_sensor_bar": 2, "rev_limit_rpm": 6500, "overboost_fuel_cut_kpa": 200.0, "sci_baud": 62500},
}


def _load_json_dict(path: Path, label: str) -> dict[str, Any]:
    if not path.is_file():
        raise FileNotFoundError(f"{label} not found: {path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"{label} must decode to a JSON object: {path}")
    return data


def _finite_float(val: Any, name: str, *, positive: bool = False, non_negative: bool = False) -> float:
    if isinstance(val, bool) or not isinstance(val, (int, float)) or not math.isfinite(float(val)):
        raise ValueError(f"'{name}' must be a finite number.")
    num = float(val)
    if (positive and num <= 0.0) or (non_negative and num < 0.0):
        raise ValueError(f"'{name}' out of range (got {num}).")
    return num


def _validate_turbo_id(turbo_id: Any) -> str:
    if not isinstance(turbo_id, str) or not turbo_id.strip():
        raise ProfileCompilationError("turbo", ["Missing or invalid 'turbo_id'."])
    tid = turbo_id.strip()
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in tid) or any(tok in tid for tok in ("/", "\\", "..", ":")):
        raise ProfileCompilationError("turbo", [f"Unsafe 'turbo_id' (path traversal forbidden): {turbo_id!r}."])
    if not _SAFE_TURBO_ID_RE.fullmatch(tid):
        raise ProfileCompilationError("turbo", [f"Invalid 'turbo_id' format: {turbo_id!r}."])
    return tid


def _resolve_catalog_context(turbo_catalog_path: Path) -> tuple[Path, Path, dict[str, Any]]:
    cat_path = Path(turbo_catalog_path).resolve()
    catalog = _load_json_dict(cat_path, "Turbo catalog")
    is_std = cat_path.parent.name == "turbo" and cat_path.parent.parent.name == "profiles"
    return cat_path, (cat_path.parent.parent.parent if is_std else cat_path.parent), catalog


def _normalize_turbo_entry(entry: dict[str, Any]) -> dict[str, Any]:
    tid = str(entry.get("turbo_id") or "")
    company, family = str(entry.get("company_name") or "Unknown"), (str(entry["family_name"]) if entry.get("family_name") else None)
    product, calibrated = str(entry.get("product_name") or tid), bool(entry.get("calibrated", False))
    pending = bool(entry.get("axis_calibration_pending", not calibrated)) or not calibrated
    parts = [company] + ([family] if family else []) + [product]
    curated = CURATED_TURBO_MAPS.get(tid) if not pending else None
    return {
        "id": tid, "turbo_id": tid, "display_name": curated["display_name"] if curated else " — ".join(parts), "company": company,
        "family": family or "Uncategorized", "product_name": product, "calibrated": calibrated,
        "calibration_pending": pending, "calibration_status": "CALIBRATION_PENDING" if pending else "CALIBRATED",
        "curated": curated is not None, "role_tag": curated["role_tag"] if curated else None,
        "showcase_order": curated["showcase_order"] if curated else None,
        "spec_ref": entry.get("spec_ref"), "figure_path": entry.get("figure_path"), "figure_sha256": entry.get("figure_sha256"),
    }


def _load_example_profiles(examples_dir: Path | None, turbo_catalog_path: Path) -> list[dict[str, Any]]:
    ex_dir = Path(examples_dir) if examples_dir is not None else (Path(turbo_catalog_path).resolve().parent.parent / "examples")
    if not ex_dir.is_dir():
        return []
    examples: list[dict[str, Any]] = []
    for path in sorted(ex_dir.glob("*.json")):
        data = _load_json_dict(path, f"Example profile {path.name}")
        ident, bottom = data.get("identity_and_chassis") or {}, data.get("engine_bottom_end") or {}
        head, trans = data.get("cylinder_head_and_cam") or {}, data.get("transaxle_and_gearing") or {}
        fuel, turbo = data.get("fuel_system") or {}, data.get("turbo_and_intercooler") or {}
        examples.append({
            "id": str(ident.get("car_id") or path.stem), "car_id": str(ident.get("car_id") or path.stem),
            "label": f"{ident.get('year', '')} {ident.get('make', '')} {ident.get('model', '')} {ident.get('trim', '')}".strip(),
            "block_id": bottom.get("block_code"), "head_id": head.get("head_code"), "transaxle_id": trans.get("transaxle_code"),
            "fuel_id": fuel.get("fuel_grade"), "turbo_id": turbo.get("turbo_id"), "compatibility_tier": head.get("compatibility_tier"),
            "notes": ident.get("notes"), "profile": data,
        })
    return examples


def get_drivetrain_catalog(*, presets_dir: Path, turbo_catalog_path: Path, examples_dir: Path | None = None) -> dict[str, Any]:
    """Load modular Mopar hardware BOMs, injectors, flowbench data, examples, and turbo catalog."""
    p_dir = Path(presets_dir)
    boms_raw = _load_json_dict(p_dir / "hardware_boms.json", "Hardware BOMs")
    inj_raw = _load_json_dict(p_dir / "injectors_batoff.json", "Injector BATOFF presets")
    flow_raw = _load_json_dict(p_dir / "cylinder_head_flowbench.json", "Cylinder head flowbench")
    _, _, turbo_cat = _resolve_catalog_context(turbo_catalog_path)
    turbos = [_normalize_turbo_entry(e) for e in (turbo_cat.get("entries") or []) if isinstance(e, dict) and e.get("turbo_id")]
    pending_n = sum(1 for t in turbos if t["calibration_pending"])
    injectors = [
        {"id": str(i["preset_id"]), "preset_id": str(i["preset_id"]), "label": str(i.get("label") or i["preset_id"]), "rated_flow_lb_hr": i.get("rated_flow_lb_hr"), "rated_flow_cc_min": i.get("rated_flow_cc_min"), "rated_pressure_psi": i.get("rated_pressure_psi"), "flow_at_55psi_lb_hr": i.get("flow_at_55psi_lb_hr"), "impedance_ohm": i.get("impedance_ohm"), "batoff_deadtime_ms": i.get("batoff_deadtime_ms")}
        for i in (inj_raw.get("presets") or []) if isinstance(i, dict) and i.get("preset_id")
    ]
    return {
        "blocks": list(boms_raw.get("blocks") or _BLOCKS), "heads": list(boms_raw.get("heads") or _HEADS),
        "transaxles": list(boms_raw.get("transaxles") or _TRANSAXLES), "fuels": list(boms_raw.get("fuels") or _FUELS),
        "hardware_boms": list(boms_raw.get("presets") or []), "injectors": injectors,
        "injector_nominal_defaults": inj_raw.get("nominal_defaults") or {}, "flowbench": flow_raw,
        "examples": _load_example_profiles(examples_dir, turbo_catalog_path), "turbos": turbos,
        "turbo_aliases": dict(turbo_cat.get("aliases") or {}), "chrysler_oem_turbos": list(turbo_cat.get("chrysler_oem_turbos") or []),
        "turbo_summary": {"total_count": len(turbos), "calibrated_count": len(turbos) - pending_n, "pending_count": pending_n, "alias_count": len(turbo_cat.get("aliases") or {})},
    }


def get_turbo_map_spec(turbo_id: str, *, turbo_catalog_path: Path) -> dict[str, Any]:
    """Safely resolve a turbo_id and return NIST SP 811 bounds, contours, or pending status."""
    tid = _validate_turbo_id(turbo_id)
    cat_path, repo_root, catalog = _resolve_catalog_context(turbo_catalog_path)
    aliases = catalog.get("aliases") or {}
    entries_by_id = {str(e["turbo_id"]): e for e in (catalog.get("entries") or []) if isinstance(e, dict) and e.get("turbo_id")}
    canonical_id = str(aliases.get(tid, tid))
    entry = entries_by_id.get(canonical_id)
    if entry is None:
        raise ProfileCompilationError("turbo", [f"Turbo '{tid}' not found in catalog."])

    spec_ref, spec_tid = str(entry.get("spec_ref") or f"profiles/turbo/{canonical_id}/turbo_spec.json"), canonical_id
    if tid != canonical_id:
        prefix = str(Path(spec_ref).parent.parent).replace("\\", "/")
        cand = f"{prefix}/{tid}/turbo_spec.json" if prefix not in {"", "."} else f"{tid}/turbo_spec.json"
        if (repo_root / cand).is_file():
            spec_ref, spec_tid = cand, tid

    resolved = resolve_turbo_spec({"turbo_id": spec_tid, "turbo_spec_ref": spec_ref}, repo_root, catalog_path=cat_path)
    spec = _load_json_dict(repo_root / resolved["resolved_spec_path"], f"Turbo spec {tid}")
    calibrated = bool(spec.get("calibrated", resolved["calibrated"]))
    pending = bool(spec.get("axis_calibration_pending", resolved["axis_calibration_pending"])) or not calibrated
    bounds = (spec.get("source_bounds") or {}) if not pending else {}
    norm = spec.get("nist_sp811_normalization") or {}
    fmin, fmax, pmin, pmax = bounds.get("airflow_min_lb_min"), bounds.get("airflow_max_lb_min"), bounds.get("pr_min"), bounds.get("pr_max")
    comp = spec.get("company_name") or resolved.get("company_name") or "Unknown"
    fam, prod = spec.get("family_name") or resolved.get("family_name"), spec.get("product_name") or resolved.get("product_name") or tid
    curated = CURATED_TURBO_MAPS.get(canonical_id) if not pending else None
    spec_out: dict[str, Any] = {
        "turbo_id": tid, "canonical_turbo_id": canonical_id, "is_alias": tid != canonical_id or bool(spec.get("is_alias", False)),
        "display_name": curated["display_name"] if curated else " — ".join([str(comp)] + ([str(fam)] if fam else []) + [str(prod)]),
        "company_name": comp, "family_name": fam, "product_name": prod,
        "calibrated": calibrated and not pending, "calibration_pending": pending,
        "calibration_status": "CALIBRATION_PENDING" if pending else "CALIBRATED",
        "pending_reason": "Axis calibration pending: TurboCalc v5 raster map has not yet been digitized with 4-point affine bounds (efficiency islands and surge/choke boundaries unavailable)." if pending else None,
        "figure_path": spec.get("figure_path"), "figure_sha256": resolved.get("figure_sha256"),
        "flow_min_lb_min": fmin, "flow_max_lb_min": fmax, "pr_min": pmin, "pr_max": pmax,
        "nist_sp811_bounds": {
            "flow_min_lb_min": fmin, "flow_max_lb_min": fmax,
            "flow_min_kg_s": round(float(fmin) * LB_MIN_TO_KG_S, 6) if fmin is not None else None,
            "flow_max_kg_s": round(float(fmax) * LB_MIN_TO_KG_S, 6) if fmax is not None else None,
            "pr_min": pmin, "pr_max": pmax, "source_airflow_unit": norm.get("source_airflow_unit"),
            "target_airflow_unit": "lb/min", "secondary_airflow_unit": "kg/s",
            "rho_ref_kg_m3": norm.get("rho_ref_kg_m3", RHO_AIR_REF_KG_M3), "t_ref_k": norm.get("t_ref_k", _T_REF_K), "p_ref_kpa": norm.get("p_ref_kpa", _P_REF_KPA),
        },
        "efficiency_islands": [] if pending else list(spec.get("efficiency_islands") or []),
        "efficiency_spine_points": [] if pending else list(spec.get("efficiency_spine_points") or []),
        "surge_line": [] if pending else list(spec.get("surge_line") or []),
        "choke_boundary": [] if pending else list(spec.get("choke_boundary") or []),
        "envelope_points": [] if pending else list(spec.get("envelope_points") or []),
        "geometry": spec.get("geometry") or {}, "source_notes": spec.get("source_notes") or "",
    }
    return hydrate_curated_turbo_spec(spec_out)


def _apply_engine_and_transaxle(profile: dict[str, Any], payload: dict[str, Any], catalog: dict[str, Any]) -> tuple[float, dict[str, Any]]:
    blocks, heads, txs = {b["id"]: b for b in catalog["blocks"]}, {h["id"]: h for h in catalog["heads"]}, {t["id"]: t for t in catalog["transaxles"]}
    bottom, head_sec = profile["engine_bottom_end"], profile["cylinder_head_and_cam"]
    block_id = str(payload.get("block_id") or bottom["block_code"])
    if block_id not in blocks:
        raise ValueError(f"Unknown block_id: {block_id!r}")
    b_info = blocks[block_id]
    bottom.update({"block_code": block_id, "stroke_mm": b_info["stroke_mm"], "head_bolt_size_mm": int(payload.get("head_bolt_size_mm", b_info["default_head_bolt_mm"])), "cross_drilled_block": bool(b_info.get("cross_drilled_block", True))})
    disp_l = _finite_float(payload.get("displacement_l", b_info["displacement_l"]), "displacement_l", positive=True)
    bottom["displacement_cc"] = round(disp_l * 1000.0, 2)

    head_id = str(payload.get("head_id") or head_sec["head_code"])
    if head_id not in heads:
        raise ValueError(f"Unknown head_id: {head_id!r}")
    h_info = heads[head_id]
    head_sec.update({"head_code": head_id, "valves": h_info["valves"], "cam_architecture": h_info["cam_architecture"]})
    if block_id in K_BLOCKS and head_id in NATIVE_HEADS:
        head_sec["compatibility_tier"], head_sec["required_swap_mods"] = "BOLT_ON_NATIVE", []
        bottom["piston_valve_reliefs"] = bool(payload.get("piston_valve_reliefs", False))
    elif block_id in K_BLOCKS and head_id in DOHC_SWAP_HEADS:
        head_sec["compatibility_tier"], head_sec["required_swap_mods"] = "HYBRID_MACHINING_REQUIRED", list(HYBRID_K_DOHC_MODS)
        bottom["piston_valve_reliefs"] = bool(payload.get("piston_valve_reliefs", True))
    elif block_id in SWAP_BLOCKS and head_id in DOHC_SWAP_HEADS:
        head_sec["compatibility_tier"], head_sec["required_swap_mods"] = "HYBRID_MACHINING_REQUIRED", list(HYBRID_FULL_SWAP_MODS)
        bottom["piston_valve_reliefs"] = bool(payload.get("piston_valve_reliefs", False))
    if isinstance(payload.get("required_swap_mods"), list):
        head_sec["required_swap_mods"] = [str(x) for x in payload["required_swap_mods"]]

    tx_id = str(payload.get("transaxle_id") or profile["transaxle_and_gearing"]["transaxle_code"])
    if tx_id not in txs:
        raise ValueError(f"Unknown transaxle_id: {tx_id!r}")
    tx_info = txs[tx_id]
    profile["transaxle_and_gearing"].update({"transaxle_code": tx_id, "forward_ratios": list(tx_info["forward_ratios"]), "final_drive_ratio": _finite_float(payload.get("final_drive_ratio", tx_info["final_drive_ratio"]), "final_drive_ratio", positive=True)})
    return disp_l, h_info


def _apply_fuel_and_boost(
    profile: dict[str, Any], payload: dict[str, Any], catalog: dict[str, Any], turbo_spec: dict[str, Any], disp_l: float, h_info: dict[str, Any]
) -> dict[str, Any]:
    fuels, injectors, fuel_sec = {f["id"]: f for f in catalog["fuels"]}, {i["id"]: i for i in catalog["injectors"]}, profile["fuel_system"]
    fuel_id = str(payload.get("fuel_id") or fuel_sec["fuel_grade"])
    if fuel_id not in fuels:
        raise ValueError(f"Unknown fuel_id: {fuel_id!r}")
    f_info = fuels[fuel_id]
    fuel_sec.update({"fuel_grade": fuel_id, "stoich_afr": f_info["stoich_afr"], "specific_gravity": f_info["specific_gravity"], "latent_heat_vap_kj_kg": f_info["latent_heat_vap_kj_kg"]})
    if payload.get("injector_id") is not None:
        inj_id = str(payload["injector_id"])
        if inj_id not in injectors:
            raise ValueError(f"Unknown injector_id: {inj_id!r}")
        inj = injectors[inj_id]
        imp = inj.get("impedance_ohm")
        fuel_sec.update({"rated_injector_flow_lb_hr": float(inj["rated_flow_lb_hr"]), "rated_injector_pressure_psi": float(inj["rated_pressure_psi"]), "batoff_deadtime_ms": copy.deepcopy(inj["batoff_deadtime_ms"]), "injector_impedance": "LOW_Z_PEAK_HOLD" if (imp is not None and float(imp) <= 5.0) else "HIGH_Z_SATURATED"})

    fp_psi = _finite_float(payload.get("fuel_pressure_psi", fuel_sec["base_fuel_pressure_psi"]), "fuel_pressure_psi", positive=True)
    fuel_sec["base_fuel_pressure_psi"] = fp_psi
    fuel_sec["effective_flow_lb_hr"] = (
        _finite_float(payload["effective_flow_lb_hr"], "effective_flow_lb_hr", positive=True)
        if payload.get("effective_flow_lb_hr") is not None
        else round(float(fuel_sec["rated_injector_flow_lb_hr"]) * math.sqrt(fp_psi / float(fuel_sec["rated_injector_pressure_psi"])) * math.sqrt(float(fuel_sec["specific_gravity"]) / SG_REF), 4)
    )
    boost_psi = _finite_float(payload.get("boost_target_psi", profile["turbo_and_intercooler"]["base_spring_psi"]), "boost_target_psi", non_negative=True)
    redline = int(round(_finite_float(payload.get("redline_rpm", profile["ecu_and_sensors"]["rev_limit_rpm"]), "redline_rpm", positive=True)))
    if redline < 2000:
        raise ValueError(f"'redline_rpm' must be >= 2000 (got {redline}).")
    raw_ve = _finite_float(payload.get("ve_peak", h_info["default_ve_peak"]), "ve_peak", positive=True)
    iat_c = _finite_float(payload.get("iat_c", 45.0), "iat_c")
    if iat_c <= -200.0:
        raise ValueError(f"'iat_c' out of physical range: {iat_c}")
    profile["turbo_and_intercooler"].update({"turbo_id": turbo_spec["turbo_id"], "turbo_spec_ref": f"profiles/turbo/{turbo_spec['canonical_turbo_id']}/turbo_spec.json", "base_spring_psi": boost_psi})
    profile["ecu_and_sensors"]["rev_limit_rpm"] = redline
    return {"displacement_l": disp_l, "boost_target_psi": boost_psi, "redline_rpm": redline, "ve_peak": raw_ve / 100.0 if raw_ve > 1.5 else raw_ve, "iat_c": iat_c, "wot_target_afr": float(f_info["wot_target_afr"]), "lhv_mj_kg": float(f_info.get("lhv_mj_kg") or FUEL_LHV_MJ_KG.get(fuel_id, 42.5)), "is_dohc": h_info["cam_architecture"] == "DOHC"}


def _interp_curve_x(pts: list[dict[str, float]], pr: float) -> float | None:
    if len(pts) < 2:
        return None
    ordered = sorted(pts, key=lambda p: float(p["pressure_ratio"]))
    if pr <= ordered[0]["pressure_ratio"]:
        return float(ordered[0]["flow_lb_min"])
    if pr >= ordered[-1]["pressure_ratio"]:
        return float(ordered[-1]["flow_lb_min"])
    for p0, p1 in zip(ordered, ordered[1:]):
        if p0["pressure_ratio"] <= pr <= p1["pressure_ratio"]:
            span = p1["pressure_ratio"] - p0["pressure_ratio"]
            return float(p0["flow_lb_min"]) + ((pr - p0["pressure_ratio"]) / span if span > 0 else 0.0) * (float(p1["flow_lb_min"]) - float(p0["flow_lb_min"]))
    return None


def _classify_point_zone(flow_lb_min: float, pr: float, turbo_spec: dict[str, Any]) -> str:
    if turbo_spec.get("calibration_pending"):
        return "CALIBRATION_PENDING"
    if (sf := _interp_curve_x(turbo_spec.get("surge_line") or [], pr)) is not None and flow_lb_min < sf:
        return "SURGE_RISK"
    if (cf := _interp_curve_x(turbo_spec.get("choke_boundary") or [], pr)) is not None and flow_lb_min > cf:
        return "CHOKE_RISK"
    f_max, pr_max = turbo_spec.get("flow_max_lb_min"), turbo_spec.get("pr_max")
    if (f_max is not None and flow_lb_min > float(f_max)) or (pr_max is not None and pr > float(pr_max)):
        return "OUT_OF_MAP_BOUNDS"
    return "IN_ENVELOPE"


def _inlet_context(profile: dict[str, Any], payload: dict[str, Any]) -> tuple[float, float, float, float, float, float]:
    p_amb = _finite_float(payload.get("ambient_pressure_kpa", _P_REF_KPA), "ambient_pressure_kpa", positive=True)
    t_amb_k = _finite_float(payload.get("ambient_temp_c", 25.0), "ambient_temp_c") + 273.15
    turbo_sec = profile["turbo_and_intercooler"]
    ic = turbo_sec.get("intercooler") or {}
    p1 = max(20.0, p_amb - float(turbo_sec.get("intake_tract_loss_kpa", 4.0)))
    return p_amb, t_amb_k, float(ic.get("pressure_drop_kpa", 7.5)), float(ic.get("effectiveness", 0.70)), p1, math.sqrt(t_amb_k / _T_REF_K) / (p1 / _P_REF_KPA)


def _compute_operating_line(profile: dict[str, Any], params: dict[str, Any], turbo_spec: dict[str, Any], payload: dict[str, Any]) -> list[dict[str, Any]]:
    p_amb, t_amb_k, dp_ic, ic_eff, p1, corr = _inlet_context(profile, payload)
    t_ch_k, redline, vd_m3 = params["iat_c"] + 273.15, params["redline_rpm"], params["displacement_l"] / 1000.0
    rpms = list(range(2000, redline + 1, 250)) + ([redline] if redline % 250 != 0 else [])
    peak_ve_rpm = 5200.0 if params["is_dohc"] else 4400.0
    points: list[dict[str, Any]] = []
    for rpm in rpms:
        boost_psi = params["boost_target_psi"] * min(1.0, max(0.20, (rpm - 1400.0) / 2000.0))
        p_man = p_amb + boost_psi * _PSI_TO_KPA
        pr = (p_man + dp_ic) / p1
        ve = max(0.55, params["ve_peak"] * (1.0 - 0.12 * min(1.2, ((rpm - peak_ve_rpm) / max(1500.0, redline - 2000.0)) ** 2)))
        m_act = (vd_m3 * (rpm / 120.0) * p_man * ve) / (_R_AIR_KJ_KG_K * t_ch_k)
        m_corr = m_act * corr
        flow_lb = m_corr * KG_S_TO_LB_MIN
        eta_c = interpolate_compressor_efficiency(turbo_spec, flow_lb, pr)
        t2_k = t_amb_k * (1.0 + ((pr ** _GAMMA_EXP) - 1.0) / eta_c)
        t3_k = t2_k - ic_eff * (t2_k - t_amb_k)
        points.append({
            "rpm": rpm, "source": "model_curve", "flow_lb_min": round(flow_lb, 4), "flow_kg_s": round(m_corr, 6),
            "actual_flow_lb_min": round(m_act * KG_S_TO_LB_MIN, 4), "pressure_ratio": round(pr, 4),
            "boost_psi": round(boost_psi, 2), "manifold_kpa": round(p_man, 2), "ve": round(ve, 4),
            "compressor_efficiency": round(eta_c, 4),
            "compressor_discharge_c": round(t2_k - 273.15, 2), "intercooler_outlet_c": round(t3_k - 273.15, 2),
            "zone": _classify_point_zone(flow_lb, pr, turbo_spec),
        })
    return points


def _evaluate_telemetry_points(raw_points: Any, profile: dict[str, Any], params: dict[str, Any], turbo_spec: dict[str, Any], payload: dict[str, Any]) -> list[dict[str, Any]]:
    if not isinstance(raw_points, list):
        return []
    p_amb, _, dp_ic, _, p1, corr = _inlet_context(profile, payload)
    vd_m3 = params["displacement_l"] / 1000.0
    out: list[dict[str, Any]] = []
    for item in raw_points:
        if not isinstance(item, dict) or not isinstance(item.get("rpm"), (int, float)) or isinstance(item.get("rpm"), bool):
            continue
        rpm = float(item["rpm"])
        if not math.isfinite(rpm) or rpm <= 0.0:
            continue
        if item.get("map_kpa") is not None or item.get("boost_psi") is not None:
            p_man = _finite_float(item["map_kpa"], "map_kpa", positive=True) if item.get("map_kpa") is not None else max(20.0, p_amb + _finite_float(item["boost_psi"], "boost_psi") * _PSI_TO_KPA)
            pr = _finite_float(item["pressure_ratio"], "pressure_ratio", positive=True) if item.get("pressure_ratio") is not None else (p_man + dp_ic) / p1
        elif item.get("pressure_ratio") is not None:
            pr = _finite_float(item["pressure_ratio"], "pressure_ratio", positive=True)
            p_man = max(20.0, pr * p1 - dp_ic)
        else:
            continue
        raw_iat = _finite_float(item["iat_c"], "iat_c") if item.get("iat_c") is not None else float(params["iat_c"])
        t_ch_k = raw_iat + 273.15
        if not math.isfinite(t_ch_k) or t_ch_k <= 0.0:
            raise ValueError(f"Telemetry point charge temperature must exceed -273.15 C (got {raw_iat!r}).")
        ve_pt = _finite_float(item.get("ve", params["ve_peak"]), "ve", positive=True)
        flow_lb = _finite_float(item["flow_lb_min"], "flow_lb_min", non_negative=True) if item.get("flow_lb_min") is not None else ((vd_m3 * (rpm / 120.0) * p_man * ve_pt) / (_R_AIR_KJ_KG_K * t_ch_k)) * corr * KG_S_TO_LB_MIN
        out.append({"rpm": int(round(rpm)), "source": "measured_telemetry", "flow_lb_min": round(flow_lb, 4), "flow_kg_s": round(flow_lb * LB_MIN_TO_KG_S, 6), "pressure_ratio": round(pr, 4), "manifold_kpa": round(p_man, 2), "zone": _classify_point_zone(flow_lb, pr, turbo_spec)})
    return out


def _compute_summaries(profile: dict[str, Any], params: dict[str, Any], op_line: list[dict[str, Any]], turbo_spec: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any], list[str]]:
    fuel_sec, tx = profile["fuel_system"], profile["transaxle_and_gearing"]
    peak_pt, wot_afr = max(op_line, key=lambda p: p["actual_flow_lb_min"]), params["wot_target_afr"]
    req_fuel, total_cap = (peak_pt["actual_flow_lb_min"] * 60.0) / wot_afr, 4.0 * float(fuel_sec["effective_flow_lb_hr"])
    duty_pct = (req_fuel / total_cap) * 100.0 if total_cap > 0 else 999.0
    evap_delta_c = (float(fuel_sec["latent_heat_vap_kj_kg"]) * 0.75) / (wot_afr * _CP_AIR_KJ_KG_K)
    rollout_in, fd = float((tx.get("tire_spec") or {}).get("rollout_circumference_in", 72.76)), float(tx["final_drive_ratio"])
    gear_mph = [round((params["redline_rpm"] * rollout_in * 60.0) / (float(r) * fd * 63360.0), 1) for r in tx["forward_ratios"]]
    warnings: list[str] = []
    if turbo_spec.get("calibration_pending"):
        warnings.append(f"CALIBRATION PENDING: {turbo_spec['turbo_id']} lacks digitized compressor map bounds.")
    if any(p["zone"] == "SURGE_RISK" for p in op_line):
        warnings.append("Surge margin warning: low-RPM operating points cross left of compressor surge_line.")
    if any(p["zone"] == "CHOKE_RISK" for p in op_line):
        warnings.append("Choke boundary warning: high-RPM airflow exceeds compressor choke_boundary.")
    if duty_pct > 100.0:
        warnings.append(f"Injector capacity exceeded ({duty_pct:.1f}% duty cycle at peak airflow).")
    elif duty_pct > 85.0:
        warnings.append(f"Injector duty cycle high ({duty_pct:.1f}% > 85% headroom threshold).")
    rated_flow_cc_min = round((float(fuel_sec["rated_injector_flow_lb_hr"]) * LB_HR_WATER_CC_MIN) / SG_REF, 1)
    effective_flow_cc_min = round((float(fuel_sec["effective_flow_lb_hr"]) * LB_HR_WATER_CC_MIN) / float(fuel_sec["specific_gravity"]), 1)
    base_eta = 0.315 if params["is_dohc"] else 0.295
    temp_adj = 1.0 - 0.0012 * max(-15.0, min(60.0, float(peak_pt["intercooler_outlet_c"]) - 35.0))
    eta_brake = max(0.22, base_eta * temp_adj)
    enrich = 1.0 + 0.85 * max(0.0, (float(fuel_sec["stoich_afr"]) / max(1.0, wot_afr)) - 1.0)
    bsfc = ((2.6845195 / (float(params["lhv_mj_kg"]) * eta_brake)) * 2.20462262) * enrich
    estimated_peak_hp = max(0, int(round(req_fuel / bsfc)))
    fuel_summary = {
        "fuel_grade": fuel_sec["fuel_grade"], "stoich_afr": fuel_sec["stoich_afr"], "wot_target_afr": wot_afr,
        "specific_gravity": fuel_sec["specific_gravity"], "latent_heat_vap_kj_kg": fuel_sec["latent_heat_vap_kj_kg"],
        "evap_cooling_delta_c": round(evap_delta_c, 2), "peak_airflow_lb_min": peak_pt["flow_lb_min"],
        "peak_fuel_required_lb_hr": round(req_fuel, 2), "total_injector_capacity_lb_hr": round(total_cap, 2),
        "estimated_duty_cycle_pct": round(duty_pct, 2), "rated_flow_cc_min": rated_flow_cc_min,
        "effective_flow_cc_min": effective_flow_cc_min, "bsfc_lb_hp_hr": round(bsfc, 4),
        "estimated_peak_hp": estimated_peak_hp,
    }
    tx_summary = {"transaxle_code": tx["transaxle_code"], "forward_ratios": tx["forward_ratios"], "final_drive_ratio": fd, "tire_rollout_in": rollout_in, "gear_max_mph_at_redline": gear_mph, "gear_max_kmh_at_redline": [round(m * _KMH_PER_MPH, 1) for m in gear_mph]}
    return fuel_summary, tx_summary, warnings


def evaluate_drivetrain_build(payload: dict[str, Any], *, presets_dir: Path, turbo_catalog_path: Path, examples_dir: Path | None = None) -> dict[str, Any]:
    """Assemble a vehicle build profile, evaluate compatibility/fuel gates, and compute compressor operating line."""
    catalog = get_drivetrain_catalog(presets_dir=presets_dir, turbo_catalog_path=turbo_catalog_path, examples_dir=examples_dir)
    ex_by_id = {ex["id"]: ex["profile"] for ex in catalog["examples"]}
    example_id = payload.get("example_id")
    base_profile = ex_by_id[str(example_id)] if (example_id and str(example_id) in ex_by_id) else _DEFAULT_PROFILE
    turbo_spec = get_turbo_map_spec(str(payload.get("turbo_id") or base_profile["turbo_and_intercooler"]["turbo_id"]), turbo_catalog_path=turbo_catalog_path)
    profile = copy.deepcopy(base_profile)
    disp_l, h_info = _apply_engine_and_transaxle(profile, payload, catalog)
    params = _apply_fuel_and_boost(profile, payload, catalog, turbo_spec, disp_l, h_info)
    try:
        compat = evaluate_mopar_compatibility(profile)
        compat["compatible"], compat["errors"] = True, []
    except ProfileCompilationError as exc:
        b_code, h_code = profile["engine_bottom_end"]["block_code"], profile["cylinder_head_and_cam"]["head_code"]
        incompat = (b_code in SWAP_BLOCKS and h_code in NATIVE_HEADS) or any("INCOMPATIBLE" in e for e in exc.details)
        compat = {"block_code": b_code, "head_code": h_code, "compatibility_tier": "INCOMPATIBLE" if incompat else str(profile["cylinder_head_and_cam"].get("compatibility_tier") or "INCOMPATIBLE"), "compatible": False, "advisory_level": "CRITICAL", "swap_checklist": [], "required_swap_mods": [], "declared_swap_mods": list(profile["cylinder_head_and_cam"].get("required_swap_mods") or []), "piston_valve_reliefs": bool(profile["engine_bottom_end"].get("piston_valve_reliefs")), "errors": list(exc.details)}

    fuel_scaling = verify_fuel_scaling(profile["fuel_system"])
    injector_batoff = crosscheck_injector_batoff(profile["fuel_system"], Path(presets_dir) / "injectors_batoff.json")
    op_line = _compute_operating_line(profile, params, turbo_spec, payload)
    meas_pts = _evaluate_telemetry_points(payload.get("telemetry_points"), profile, params, turbo_spec, payload)
    fuel_summary, tx_summary, env_warnings = _compute_summaries(profile, params, op_line, turbo_spec)
    isa_status = "CRITICAL" if (not compat["compatible"] or fuel_summary["estimated_duty_cycle_pct"] > 100.0) else ("AMBER" if (compat["compatibility_tier"] == "HYBRID_MACHINING_REQUIRED" or env_warnings) else "NOMINAL")
    return {
        "isa101_status": isa_status, "compatibility": compat, "fuel_scaling": fuel_scaling, "injector_batoff": injector_batoff,
        "fuel_summary": fuel_summary, "transaxle": tx_summary, "turbo": turbo_spec, "operating_line": op_line,
        "telemetry_points": meas_pts, "map_overlay_points": [*op_line, *meas_pts], "warnings": env_warnings, "assembled_profile": profile,
    }


__all__ = ["evaluate_drivetrain_build", "get_drivetrain_catalog", "get_turbo_map_spec"]
