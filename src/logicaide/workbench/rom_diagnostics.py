"""Read-only embedded VIN scanner and DRB-II/MT2500 ECU case sticker metadata helpers."""

from __future__ import annotations

from collections.abc import Mapping
import json
from pathlib import Path
import re
from typing import Any

from logicaide.workbench.readiness import _validate_no_symlink

CASE_STICKER_FIELDS: dict[str, str] = {
    "case_part_number": "Case Part Number",
    "readout_part_number": "Readout Part Number",
    "eprom_sticker_code": "EPROM Sticker Code",
    "pcb_revision": "PCB Revision",
    "transmission_type": "Transmission Type",
    "emissions_package": "Emissions Package",
}

VIN_REMEDIATION = (
    "Keep raw OEM ROM dumps in gitignored rom/inputs/ and scrub or mask diagnostics before sharing."
)

_MAX_STICKER_SHEET_BYTES = 65_536
_VIN_TRANSLIT: dict[str, int] = {
    **{str(d): d for d in range(10)},
    "A": 1, "B": 2, "C": 3, "D": 4, "E": 5, "F": 6, "G": 7, "H": 8,
    "J": 1, "K": 2, "L": 3, "M": 4, "N": 5, "P": 7, "R": 9,
    "S": 2, "T": 3, "U": 4, "V": 5, "W": 6, "X": 7, "Y": 8, "Z": 9,
}
_VIN_WEIGHTS: tuple[int, ...] = (8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2)
_VIN_BYTES_RE = re.compile(
    rb"(?<![A-HJ-NPR-Z0-9])"
    rb"([1-5JKLMNRSTUVWXYZ][A-HJ-NPR-Z0-9]{7}[0-9X][A-HJ-NPR-Y1-9][A-HJ-NPR-Z0-9]{3}[0-9]{4})"
    rb"(?![A-HJ-NPR-Z0-9])"
)
_VIN_TEXT_RE = re.compile(
    r"(?<![A-HJ-NPR-Z0-9])"
    r"([1-5JKLMNRSTUVWXYZ][A-HJ-NPR-Z0-9]{7}[0-9X][A-HJ-NPR-Y1-9][A-HJ-NPR-Z0-9]{3}[0-9]{4})"
    r"(?![A-HJ-NPR-Z0-9])",
    re.IGNORECASE,
)
_STICKER_LINE_RE = re.compile(r"^\s*([^:=]+?)\s*[:=]\s*(.*?)\s*$")
_STICKER_ALIASES: dict[str, str] = {
    "case part number": "case_part_number",
    "case p n": "case_part_number",
    "case pn": "case_part_number",
    "ecu case part number": "case_part_number",
    "ecu case p n": "case_part_number",
    "controller p n": "case_part_number",
    "controller part number": "case_part_number",
    "module p n": "case_part_number",
    "module part number": "case_part_number",
    "readout part number": "readout_part_number",
    "readout p n": "readout_part_number",
    "readout pn": "readout_part_number",
    "drb ii readout p n": "readout_part_number",
    "drb ii readout part number": "readout_part_number",
    "drb2 readout p n": "readout_part_number",
    "drb readout p n": "readout_part_number",
    "mt2500 readout p n": "readout_part_number",
    "mt2500 readout part number": "readout_part_number",
    "scanner readout p n": "readout_part_number",
    "eprom sticker code": "eprom_sticker_code",
    "eprom code": "eprom_sticker_code",
    "eprom sticker": "eprom_sticker_code",
    "eprom": "eprom_sticker_code",
    "prom code": "eprom_sticker_code",
    "prom sticker": "eprom_sticker_code",
    "pcb revision": "pcb_revision",
    "pcb rev": "pcb_revision",
    "board revision": "pcb_revision",
    "board rev": "pcb_revision",
    "transmission type": "transmission_type",
    "transmission": "transmission_type",
    "trans type": "transmission_type",
    "trans": "transmission_type",
    "emissions package": "emissions_package",
    "emissions pkg": "emissions_package",
    "emissions": "emissions_package",
    "emission package": "emissions_package",
}


def mask_vin(vin: str) -> str:
    """Return the 3-char WMI prefix followed by 14 asterisks; never expose raw VINs."""
    normalized = vin.strip().upper()
    prefix = normalized[:3] if len(normalized) >= 3 else normalized
    return f"{prefix}{'*' * 14}"


def check_iso3779_check_digit(vin: str) -> bool:
    """Verify the ISO 3779 check digit at position 9 (index 8) of a 17-char VIN."""
    candidate = vin.strip().upper()
    if len(candidate) != 17 or any(ch not in _VIN_TRANSLIT for ch in candidate):
        return False
    total = sum(_VIN_TRANSLIT[ch] * weight for ch, weight in zip(candidate, _VIN_WEIGHTS))
    remainder = total % 11
    expected = "X" if remainder == 10 else str(remainder)
    return candidate[8] == expected


def scan_embedded_vins(data: bytes) -> dict[str, Any]:
    """Scan ROM bytes read-only for bounded 17-char ASCII VINs and return masked matches."""
    matches: list[dict[str, Any]] = []
    for match in _VIN_BYTES_RE.finditer(data):
        raw_vin = match.group(1).decode("ascii")
        if len(set(raw_vin)) < 5:
            continue
        offset = match.start(1)
        matches.append({
            "masked_vin": mask_vin(raw_vin),
            "offset": offset,
            "offset_hex": f"0x{offset:04X}",
            "iso3779_check_digit_valid": check_iso3779_check_digit(raw_vin),
        })
    masked_vins = [m["masked_vin"] for m in matches]
    vin_detected = bool(matches)
    unique_masked = ", ".join(dict.fromkeys(masked_vins))
    warning = (
        f"Embedded VIN(s) detected ({unique_masked}). {VIN_REMEDIATION}"
        if vin_detected
        else None
    )
    return {
        "vin_detected": vin_detected,
        "vin_status": "Embedded VIN Detected" if vin_detected else "No Embedded VIN Found",
        "vin_count": len(matches),
        "masked_vins": masked_vins,
        "matches": matches,
        "warning": warning,
    }


def _normalize_sticker_key(raw_key: str) -> str | None:
    """Map a raw sticker key or DRB-II/MT2500 alias to its canonical 6-field key."""
    normalized = re.sub(r"[\s_/\-]+", " ", raw_key.strip().lower()).strip()
    return _STICKER_ALIASES.get(normalized)


def _mask_text_vins(value: str) -> str:
    """Mask any accidental 17-char VIN embedded in a sticker text value."""
    def _replace(match: re.Match[str]) -> str:
        candidate = match.group(1)
        return mask_vin(candidate) if len(set(candidate.upper())) >= 5 else candidate

    return _VIN_TEXT_RE.sub(_replace, value)


def _clean_sticker_value(value: str | None) -> str | None:
    """Strip whitespace and mask any accidental VINs in a sticker field value."""
    if value is None:
        return None
    cleaned = _mask_text_vins(str(value).strip())
    return cleaned if cleaned else None


def parse_case_sticker_sheet(sheet_path: Path | str) -> dict[str, str]:
    """Parse a non-symlink DRB-II/MT2500 case sticker sheet (JSON or key-value text)."""
    path = _validate_no_symlink(sheet_path, "sticker_sheet")
    if not path.exists():
        raise FileNotFoundError(f"Case sticker sheet not found: {path}")
    if not path.is_file():
        raise ValueError(f"Case sticker sheet must be a regular file: {path}")
    if path.stat().st_size > _MAX_STICKER_SHEET_BYTES:
        raise ValueError(f"Case sticker sheet exceeds {_MAX_STICKER_SHEET_BYTES} bytes: {path}")
    raw_text = path.read_text(encoding="utf-8")
    parsed: dict[str, str] = {}
    if path.suffix.lower() == ".json" or raw_text.lstrip().startswith("{"):
        try:
            payload = json.loads(raw_text)
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON in case sticker sheet {path}: {exc}") from exc
        if not isinstance(payload, Mapping):
            raise ValueError(f"Case sticker JSON sheet must be an object/mapping: {path}")
        for raw_key, raw_val in payload.items():
            canonical_key = _normalize_sticker_key(str(raw_key))
            cleaned = _clean_sticker_value(None if raw_val is None else str(raw_val))
            if canonical_key is not None and cleaned is not None:
                parsed[canonical_key] = cleaned
        return parsed
    for line in raw_text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith(("#", ";", "//")):
            continue
        match = _STICKER_LINE_RE.match(line)
        if match is None:
            continue
        canonical_key = _normalize_sticker_key(match.group(1))
        cleaned = _clean_sticker_value(match.group(2)) if canonical_key is not None else None
        if canonical_key is not None and cleaned is not None:
            parsed[canonical_key] = cleaned
    return parsed


def merge_case_sticker_metadata(
    cli_metadata: Mapping[str, str | None] | None = None,
    sheet_path: Path | str | None = None,
) -> dict[str, Any]:
    """Merge optional sticker sheet and CLI metadata into the canonical 6-field schema."""
    fields: dict[str, str | None] = {key: None for key in CASE_STICKER_FIELDS}
    if sheet_path is not None:
        for key, value in parse_case_sticker_sheet(sheet_path).items():
            fields[key] = value
    if cli_metadata is not None:
        for raw_key, raw_val in cli_metadata.items():
            canonical_key = _normalize_sticker_key(str(raw_key))
            if canonical_key is None:
                continue
            cleaned = _clean_sticker_value(raw_val)
            if cleaned is not None:
                fields[canonical_key] = cleaned
    return {
        "fields": fields,
        "configured_count": sum(1 for v in fields.values() if v is not None),
        "labels": dict(CASE_STICKER_FIELDS),
    }


def enrich_rom_inspection(
    result: dict[str, Any],
    data: bytes,
    *,
    case_sticker_metadata: Mapping[str, str | None] | None = None,
    sticker_sheet: Path | str | None = None,
) -> dict[str, Any]:
    """Attach embedded VIN scan and optional case sticker metadata to a valid ROM result."""
    vin_check = scan_embedded_vins(data)
    enriched: dict[str, Any] = {
        **result,
        "vin_check": vin_check,
        "vin_detected": vin_check["vin_detected"],
        "vin_status": vin_check["vin_status"],
        "masked_vins": vin_check["masked_vins"],
        "vin_warning": vin_check["warning"],
    }
    if case_sticker_metadata is not None or sticker_sheet is not None:
        enriched["case_sticker"] = merge_case_sticker_metadata(cli_metadata=case_sticker_metadata, sheet_path=sticker_sheet)
    if vin_check["vin_detected"]:
        enriched["status"] = "warn"
        enriched["message"] = f"{result['message']} Embedded VIN alert: {vin_check['warning']}"
        existing_remed = result.get("remediation")
        enriched["remediation"] = f"{existing_remed} {VIN_REMEDIATION}" if existing_remed else VIN_REMEDIATION
    return enriched


__all__ = [
    "CASE_STICKER_FIELDS",
    "VIN_REMEDIATION",
    "check_iso3779_check_digit",
    "enrich_rom_inspection",
    "mask_vin",
    "merge_case_sticker_metadata",
    "parse_case_sticker_sheet",
    "scan_embedded_vins",
]
