# LogicAIDE `.claude/` Harness Guide

The `.claude/` directory configures specialized subagents, path-scoped safety rules, and repeatable workflows for **LogicAIDE** (*Logic Module + Agentic IDE*). Every agent role and skill here mirrors deterministic `uv run logicaide ...` CLI entrypoints so Claude Code, Antigravity, Cursor, Codex CLI, and VS Code Copilot users operate under identical safety and verification guarantees.

## Directory Layout

- `settings.json` — Active day-1 **Read-Only ECU Protection** permission deny rules (do not weaken or bypass).
- `agents/` — Focused subagent definitions (`rom-disassembly-analyst`, `telemetry-duckdb-analyst`, `hc11-emulator-tester`, `firmware-safety-reviewer`, `ui-visual-reviewer`).
- `commands/` — Slash commands (`/employ`, `/test-drill`, `/develop`).
- `rules/` — Path-scoped guardrails automatically loaded when touching `rom/`/`emulator/`/`staging/`, `src/logicaide/` (`telemetry/`, `rom/`, `sim/`, `workbench/static/`), `mcp_servers/`/`issues/`/`data/`, or `docs/showcase/`.
- `skills/` — Repeatable workflow playbooks (`kickoff-interview`, `diagnose-drive`, `stage-rom-candidate`, `verify-ui`).

## Active Day-1 Read-Only ECU Protection (`settings.json`)

`.claude/settings.json` enforces a non-negotiable read-only boundary around live vehicle flashing, secrets, and stock ROM baselines. Blocking serial devices and flash tools inside Claude Code is **intentional safety**, not a setup failure; `uv run logicaide doctor` verifies Read-Only ECU Protection presence read-only.

- **Denied Flashing / Serial Bash patterns**: `*ostrich2*`, `*flash_ecu*`, `*boostbutton*`, `*mptun*`, `*minipro*`, `*xgpro*`, `*stm32flash*`, physical serial paths (`*/dev/ttyUSB*`, `*/dev/ttyACM*`, `*/dev/ttyS*`, `*/dev/cu.*`, `*COM[0-9]*`), serial redirection/tools (`*dd */dev/tty*`, `*> /dev/tty*`, `*tee */dev/tty*`, `*cp */dev/tty*`, `*cat */dev/tty*`, `*minicom*`, `*picocom*`, `*socat*`, `*stty */dev/tty*`), plus `Bash` mutation patterns against `rom/inputs` and `rom/stock_baselines`. *(Note: `pyserial` package installation via `uv add pyserial` and offline `pyserial` `loop://` unit tests are intentionally allowed.)*
- **Denied Secret Access (`Read` / `Grep` / `Bash`)**: `./.env`, `./.env.*`, `./secrets.env`, nested `**/.env*`, `**/secrets.env`, `**/*.pem`, `**/*.key`
- **Denied Baseline Edits/Writes (`Edit` / `Write`)**: `./rom/inputs/**`, `./rom/stock_baselines/**`

All candidate firmware outputs MUST land in the Candidate ROM Folder (`staging/candidates/<build_id>/`) with an audited `REPORT.md`. A human operator reviews `REPORT.md` and executes any physical EPROM/Ostrich2/flash command outside AI agent control (**Manual Bench Burn Only**).

### Optional Per-Machine Shell Guard Hooks (`Stop` / `PreToolUse`)

`.claude/settings.json` ships the active cross-platform `permissions.deny` firewall above. Teams wanting additional per-machine shell hook enforcement can add `PreToolUse` and `Stop` script hooks in a local `.claude/settings.local.json` (gitignored):

1. **`PreToolUse` (`Bash`)**: Reject any indirect subshell script writing outside `staging/candidates/` with `.bin`/`.s19` extensions or opening raw serial descriptors.
2. **`PreToolUse` (`Edit|Write`)**: Reject writes containing raw `lat`/`lon` GPS columns in `tests/fixtures/**` or `staging/candidates/**`, and reject `.asm` edits without an accompanying `rom/models/*_twin.py` parity test run.
3. **`Stop`**: Run `uv run pytest -q` or `git diff --name-only` verification to ensure no staged `.bin` or unverified `.asm` edits were left without a `REPORT.md` check.

## Active `.mcp.json` Configuration

`.mcp.json` is **already active** at the repository root and launches each FastMCP server via `uv run --offline python mcp_servers/<server>.py --stdio`. Run `uv sync` **before** opening Claude Code so the offline environment is ready before MCP servers start:

```json
{
  "mcpServers": {
    "ecu-telemetry": {
      "command": "uv",
      "args": ["run", "--offline", "python", "mcp_servers/ecu_telemetry.py", "--stdio"],
      "env": {
        "LOGICAIDE_DATA_DIR": "./data"
      }
    },
    "hc11-emulator": {
      "command": "uv",
      "args": ["run", "--offline", "python", "mcp_servers/hc11_emulator.py", "--stdio"],
      "env": {
        "LOGICAIDE_ROM_DIR": "./rom",
        "LOGICAIDE_STAGING_DIR": "./staging"
      }
    },
    "chrysler-heritage": {
      "command": "uv",
      "args": ["run", "--offline", "python", "mcp_servers/chrysler_heritage.py", "--stdio"],
      "env": {
        "LOGICAIDE_KNOWLEDGE_DIR": "./knowledge"
      }
    }
  }
}
```

## CLI-First Parity for Non-Claude Agents

Every FastMCP server maps 1:1 to deterministic `uv run logicaide` commands so non-Claude agents and CI runners get identical behavior without MCP overhead:

| FastMCP Server | CLI Equivalent | Primary Responsibilities |
| :--- | :--- | :--- |
| `ecu-telemetry` | `uv run logicaide telemetry ...` | Query Saved Drive Logs (30s Zstd Parquet files), `load_cell_rollups`, `tuning_issues`, GPS-stripped fixture export |
| `hc11-emulator` | `uv run logicaide sim ...` | Run `$8000`–`$FFFF` `m68hc11` recorded pull clip replays, Python Calibration Model parity, Sobol / Optuna sweeps, stage checks |
| `chrysler-heritage` | `uv run logicaide heritage ...` | Hybrid BM25 + dense RAG across Tier 1/2/3 `knowledge/` digests with provenance tags |
| *(Quickstart)* | `uv run logicaide quickstart [--seed-demo \| --clean]` | Initialize workspace layout, local store, and optional demo dataset |
| *(Diagnostics)* | `uv run logicaide doctor [--rom-dump ...]` | Read-only check verifying Read-Only ECU Protection rules in `.claude/settings.json`, environment readiness, and ROM inputs |
| *(Visual Gate)* | `uv run pytest tests/test_workbench_web.py` | Verify workbench UI/API behavior against `docs/specs/UI_AND_VISUAL_CONTRACT.md` (plus external `quiet-ui-skills` / `visual-architecture-system` scripts if installed) |
