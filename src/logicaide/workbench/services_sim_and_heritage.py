"""Wiki, heritage RAG, discovery, and re-exported simulation/staging services for LogicAIDE workbench."""

from __future__ import annotations

from collections.abc import Mapping
from pathlib import Path
import re
import sqlite3
from typing import Any

import yaml

from logicaide.heritage.doc_curator import scrub_pii
from logicaide.heritage.rag_index import DEFAULT_INDEX_DB
from logicaide.heritage.rag_query import (
    _PIN_WARNINGS, get_verified_schematic, lookup_60way_pin, lookup_sci_offset_hybrid, search_heritage_docs,
)
from logicaide.heritage.wiki_sync import (
    CHROME_PARTIALS, _extract_mermaid_blocks, _has_symlink_under, _resolve_wiki_target, _split_frontmatter,
)
from logicaide.rom.manifest import DEFAULT_CATALOG_PATH
from logicaide.workbench.briefs import _validate_no_symlink
from logicaide.workbench.services_sim_replay import (
    _resolve_safe_child, get_staging_candidate_detail, list_sim_fixtures, list_staging_candidates, run_workbench_replay,
)

_SIDEBAR_LINK_RE = re.compile(r"\[[^\]]+\]\(([^)\s]+)\)")
_HEADING_RE = re.compile(r"^\s*#\s+(.+?)\s*$", re.MULTILINE)
_REVIEW_BODY_RE = re.compile(r"\bNEEDS_HUMAN_REVIEW\b|\bunverified\s+schematic\b|Mermaid schematic withheld", re.IGNORECASE)
_PIN11_RE = re.compile(r"\bpin[\s_-]*11\b|\bZ12\b", re.IGNORECASE)

_ECU_ALIASES = {"SMEC_DUAL_BOARD": "SMEC", "SBEC_SINGLE_BOARD": "SBEC", "LM_PM": "LM"}
_TIER_ALIASES = {"1": 1, "tier 1": 1, "tier1": 1, "2": 2, "tier 2": 2, "tier2": 2, "3": 3, "tier 3": 3, "tier3": 3}

__all__ = [
    "get_staging_candidate_detail", "list_discovery_leads", "list_sim_fixtures", "list_staging_candidates",
    "list_wiki_tree", "query_heritage_workbench", "read_wiki_page", "run_workbench_replay",
]

def _extract_pin11_callouts(fm: Mapping[str, Any], body_md: str) -> list[str]:
    tags = {str(t).lower() for t in (fm.get("tags") or [])}
    if "pin-11" not in tags and not _PIN11_RE.search(body_md):
        return []
    callouts = [_PIN_WARNINGS[(11,)]]
    for line in body_md.splitlines():
        stripped = line.strip().lstrip(">").strip()
        if stripped and _PIN11_RE.search(stripped) and ("SMEC" in stripped or "SBEC" in stripped or "Z12" in stripped):
            callouts.append(stripped)
            if len(callouts) >= 4:
                break
    return list(dict.fromkeys(callouts))


def _parse_wiki_file(abs_path: Path, wiki_root: Path) -> dict[str, Any]:
    rel_path = abs_path.relative_to(wiki_root)
    raw_text = abs_path.read_text(encoding="utf-8").replace("\r\n", "\n")
    is_chrome = abs_path.name in CHROME_PARTIALS
    raw_yaml, body_md = _split_frontmatter(raw_text)
    loaded = yaml.safe_load(raw_yaml) if raw_yaml is not None else None
    fm: dict[str, Any] = loaded if isinstance(loaded, dict) else {}
    mermaid_blocks = _extract_mermaid_blocks(rel_path, raw_text)
    heading = _HEADING_RE.search(body_md)
    q_status = str(fm.get("status") or ("chrome" if is_chrome else "unknown"))
    ecu_scope = [str(x) for x in (fm.get("ecu_scope") or [])]
    fm_mer_ver = str(fm.get("mermaid_verification") or fm.get("schematic_status") or "").strip().upper()
    quarantined = bool(
        q_status.strip().lower() in {"needs_human_review", "stub", "unverified", "quarantined"}
        or (fm_mer_ver and fm_mer_ver != "VERIFIED") or _REVIEW_BODY_RE.search(body_md)
    )
    pin11 = _extract_pin11_callouts(fm, body_md)
    return {
        "abs_path": abs_path, "slug": str(fm.get("slug") or abs_path.stem.lower()), "rel_path": rel_path.as_posix(),
        "title": str(fm.get("title") or (heading.group(1) if heading else abs_path.stem.lstrip("_"))),
        "category": str(fm.get("category") or ("chrome" if is_chrome else (rel_path.parent.as_posix() if rel_path.parent != Path(".") else "general"))),
        "source_tier": str(fm["tier"]) if fm.get("tier") else ("chrome" if is_chrome else "Unknown"),
        "quarantine_status": q_status, "ecu_family": ecu_scope, "ecu_scope": ecu_scope,
        "mermaid_count": len(mermaid_blocks), "mermaid_quarantined": quarantined, "is_chrome": is_chrome,
        "frontmatter": fm, "body_markdown": body_md,
        "mermaid_diagrams": [{"index": i, "source": blk, "quarantined": quarantined} for i, blk in enumerate(mermaid_blocks, start=1)],
        "pin11_callouts": pin11, "has_pin11_callout": bool(pin11),
    }


def _sidebar_order(wiki_root: Path, pages: list[dict[str, Any]]) -> list[str]:
    sidebar = wiki_root / "_Sidebar.md"
    if not sidebar.is_file() or sidebar.is_symlink():
        return []
    flat_idx, slug_idx = {}, {}
    for p in pages:
        if not p["is_chrome"]:
            flat_idx.setdefault(p["abs_path"].stem, []).append(p["abs_path"])
            slug_idx.setdefault(p["slug"], []).append(p["abs_path"])
    ordered, seen = [], set()
    for line in sidebar.read_text(encoding="utf-8").splitlines():
        for match in _SIDEBAR_LINK_RE.finditer(line):
            resolved = _resolve_wiki_target(sidebar, wiki_root, match.group(1), flat_idx, slug_idx)
            if resolved is not None and (rel := resolved.relative_to(wiki_root).as_posix()) not in seen:
                seen.add(rel)
                ordered.append(rel)
    return ordered


def list_wiki_tree(wiki_dir: Path | str = Path("wiki")) -> dict[str, Any]:
    """Enumerate all Markdown wiki pages under wiki_dir in _Sidebar.md category order."""
    wiki_root = _validate_no_symlink(wiki_dir, "wiki_dir").resolve()
    if not wiki_root.is_dir():
        raise FileNotFoundError(f"Wiki directory not found: {wiki_dir}")
    parsed_by_rel: dict[str, dict[str, Any]] = {}
    for path in sorted(wiki_root.rglob("*.md")):
        if path.is_symlink() or _has_symlink_under(wiki_root, path) or not path.resolve().is_relative_to(wiki_root):
            raise ValueError(f"Symlink or out-of-tree wiki file forbidden: {path}")
        if path.is_file():
            info = _parse_wiki_file(path.resolve(), wiki_root)
            parsed_by_rel[info["rel_path"]] = info
    sb_rels = _sidebar_order(wiki_root, list(parsed_by_rel.values()))
    ordered_rels = [*sb_rels, *sorted(r for r, p in parsed_by_rel.items() if r not in sb_rels and not p["is_chrome"]), *sorted(r for r, p in parsed_by_rel.items() if p["is_chrome"])]
    keys = ("slug", "rel_path", "title", "category", "source_tier", "quarantine_status", "ecu_family", "mermaid_count", "mermaid_quarantined", "is_chrome")
    pages_out = [{k: parsed_by_rel[r][k] for k in keys} for r in ordered_rels]
    cat_groups: dict[str, list[dict[str, Any]]] = {}
    for item in pages_out:
        cat_groups.setdefault(item["category"], []).append(item)
    return {"wiki_root_name": wiki_root.name, "total_pages": len(pages_out), "content_pages": sum(1 for p in pages_out if not p["is_chrome"]), "pages": pages_out, "categories": [{"category": c, "pages": items} for c, items in cat_groups.items()]}


def read_wiki_page(rel_path: str, *, wiki_dir: Path | str = Path("wiki")) -> dict[str, Any]:
    """Read and parse a single wiki Markdown page strictly inside wiki_dir."""
    wiki_root, resolved = _resolve_safe_child(wiki_dir, rel_path, "wiki")
    if not wiki_root.is_dir():
        raise FileNotFoundError(f"Wiki directory not found: {wiki_dir}")
    if not resolved.is_file():
        raise FileNotFoundError(f"Wiki page not found: {rel_path}")
    parsed = _parse_wiki_file(resolved, wiki_root)
    parsed.pop("abs_path", None)
    return parsed


def query_heritage_workbench(
    query: str, *, heritage_db: Path | str = DEFAULT_INDEX_DB, wiki_dir: Path | str = Path("wiki"),
    rom_catalog_path: Path | str | None = None,
    source_tier: str | None = None, ecu_family: str | None = None, top_k: int = 8,
    action: str = "search", pin: int | str | None = None, offset_hex: str | None = None, schematic_id: str | None = None,
) -> dict[str, Any]:
    """Execute hybrid RAG search, 60-way pin lookup, SCI offset lookup, or verified schematic query."""
    eff_action, min_tier = (action or "search").strip().lower(), 3
    if source_tier is not None and str(source_tier).strip():
        if (key := str(source_tier).strip().lower()) not in _TIER_ALIASES:
            raise ValueError(f"Unsupported source_tier: {source_tier!r}")
        min_tier = _TIER_ALIASES[key]
    eff_ecu = _ECU_ALIASES.get(str(ecu_family).strip(), str(ecu_family).strip()) if ecu_family and str(ecu_family).strip() else None
    if eff_action == "search":
        return {**search_heritage_docs(query, db_path=heritage_db, limit=top_k, ecu=eff_ecu, min_tier=min_tier), "action": "search"}
    if eff_action == "pin":
        return {**lookup_60way_pin(pin if pin is not None else query, ecu=eff_ecu, db_path=heritage_db), "action": "pin"}
    if eff_action == "sci":
        target_sci = str(offset_hex).strip() if offset_hex is not None and str(offset_hex).strip() else query
        cat_cand = Path(rom_catalog_path) if rom_catalog_path is not None else DEFAULT_CATALOG_PATH
        cat_path = cat_cand if cat_cand.is_file() else (DEFAULT_CATALOG_PATH if DEFAULT_CATALOG_PATH.is_file() else (Path(wiki_dir).resolve().parent / "rom" / "manifests" / "catalog.json"))
        return {**lookup_sci_offset_hybrid(target_sci, catalog_path=cat_path, db_path=heritage_db), "action": "sci"}
    if eff_action == "schematic":
        return {**get_verified_schematic(doc_id=schematic_id, query=query.strip() or None, pending_review=False, ecu=eff_ecu, min_tier=min_tier, db_path=heritage_db), "action": "schematic"}
    raise ValueError(f"Unsupported heritage action {action!r}; expected search, pin, sci, or schematic.")


def _read_heritage_index_summary(db_path: Path | str) -> dict[str, Any]:
    path = Path(db_path)
    if not path.is_file() or path.stat().st_size == 0:
        return {"exists": False, "parent_count": 0, "child_count": 0, "tier_counts": {}}
    conn = sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        parents = int(conn.execute("SELECT COUNT(*) FROM heritage_parents").fetchone()[0])
        children = int(conn.execute("SELECT COUNT(*) FROM heritage_children").fetchone()[0])
        tiers = {str(r["trust_tier"]): int(r["n"]) for r in conn.execute("SELECT trust_tier, COUNT(*) AS n FROM heritage_parents GROUP BY trust_tier")}
        return {"exists": True, "parent_count": parents, "child_count": children, "tier_counts": tiers}
    except sqlite3.Error:
        return {"exists": True, "parent_count": 0, "child_count": 0, "tier_counts": {}}
    finally:
        conn.close()


def list_discovery_leads(*, heritage_db: Path | str = DEFAULT_INDEX_DB, knowledge_dir: Path | str = Path("knowledge")) -> dict[str, Any]:
    """Read cleanroom discovery leads and knowledge sources summary read-only without path leaks."""
    k_root = _validate_no_symlink(knowledge_dir, "knowledge_dir").resolve()
    if not k_root.is_dir():
        raise FileNotFoundError(f"Knowledge directory not found: {knowledge_dir}")
    waves, leads = [], []
    for y_path in sorted(k_root.glob("discovery_leads*.yaml")):
        if y_path.is_symlink() or not y_path.resolve().is_relative_to(k_root):
            continue
        doc = yaml.safe_load(y_path.read_text(encoding="utf-8")) or {}
        if not isinstance(doc, dict):
            continue
        wave_name, raw_leads = str(doc.get("wave") or y_path.stem), (doc.get("leads") if isinstance(doc.get("leads"), list) else [])
        status_counts: dict[str, int] = {}
        for item in raw_leads:
            if not isinstance(item, dict):
                continue
            st = str(item.get("status") or "unknown")
            status_counts[st] = status_counts.get(st, 0) + 1
            leads.append({
                "lead_id": str(item.get("lead_id") or ""), "wave": str(item.get("wave") or wave_name),
                "category": str(item.get("category") or ""), "fingerprint": scrub_pii(str(item.get("fingerprint") or "")),
                "status": st, "already_in_vault": bool(item.get("already_in_vault", False)),
                "target_destination": scrub_pii(str(item.get("target_destination") or "")),
                "rationale": scrub_pii(str(item.get("rationale") or "")), "source_file": y_path.relative_to(k_root).as_posix(),
            })
        waves.append({"wave": wave_name, "file": y_path.relative_to(k_root).as_posix(), "lead_count": len(raw_leads), "status_counts": status_counts})
    sources, tier_counts = [], {}
    for tier_dir in ("tier1_oem", "tier2_verified", "tier3_community"):
        t_path, cnt = k_root / tier_dir, 0
        if t_path.is_dir() and not t_path.is_symlink():
            for md in sorted(t_path.glob("*.md")):
                if not md.is_symlink() and md.resolve().is_relative_to(k_root):
                    cnt += 1
                    sources.append({"rel_path": md.relative_to(k_root).as_posix(), "tier": tier_dir, "stem": md.stem, "size_bytes": md.stat().st_size})
        tier_counts[tier_dir] = cnt
    return {"waves": waves, "leads": leads, "total_leads": len(leads), "knowledge_sources": sources, "tier_counts": tier_counts, "heritage_index": _read_heritage_index_summary(heritage_db)}
