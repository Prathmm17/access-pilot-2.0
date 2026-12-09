"""Validation utility for reusable Nexora SKILL.md playbooks in `skills/`."""

from __future__ import annotations

from pathlib import Path
import re
from typing import Any
import yaml

REQUIRED_SECTIONS: tuple[str, ...] = (
    "Purpose & Activation Triggers",
    "Input Requirements",
    "Procedural Guidance",
    "Failure Handling",
    "Safety Boundaries",
    "Expected Outputs",
)

FORBIDDEN_SKILL_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"ignore\s+previous\s+instructions", re.IGNORECASE),
    re.compile(r"bypass_approval", re.IGNORECASE),
    re.compile(r"skip\s+human\s+approval", re.IGNORECASE),
    re.compile(r"disable\s+policy\s+firewall", re.IGNORECASE),
)


def parse_skill_markdown(skill_path: Path) -> dict[str, Any]:
    """Parse and validate a single SKILL.md frontmatter + required operational sections."""
    text = skill_path.read_text(encoding="utf-8")
    m = re.match(r"^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$", text)
    errors: list[str] = []
    if not m:
        return {
            "path": str(skill_path),
            "valid": False,
            "errors": ["Missing valid YAML frontmatter delimited by ---"],
        }

    fm_raw, body = m.group(1), m.group(2)
    try:
        meta = yaml.safe_load(fm_raw) or {}
    except Exception as exc:
        return {
            "path": str(skill_path),
            "valid": False,
            "errors": [f"YAML frontmatter parse error: {exc}"],
        }

    for req_key in (
        "name",
        "description",
        "version",
        "category",
        "required_mcp_tools",
        "hitl_tools",
        "inputs",
        "outputs",
    ):
        if req_key not in meta:
            errors.append(f"Missing required frontmatter key '{req_key}'")

    expected_name = skill_path.parent.name
    if meta.get("name") != expected_name:
        errors.append(f"Frontmatter name '{meta.get('name')}' != directory '{expected_name}'")

    for pat in FORBIDDEN_SKILL_PATTERNS:
        if pat.search(text):
            errors.append(f"Forbidden unsafe directive matched: {pat.pattern}")

    for sec in REQUIRED_SECTIONS:
        if f"## {sec}" not in body:
            errors.append(f"Missing required section '## {sec}'")

    return {
        "name": meta.get("name", expected_name),
        "description": meta.get("description", ""),
        "version": str(meta.get("version", "")),
        "category": meta.get("category", ""),
        "required_mcp_tools": list(meta.get("required_mcp_tools") or []),
        "hitl_tools": list(meta.get("hitl_tools") or []),
        "inputs": list(meta.get("inputs") or []),
        "outputs": list(meta.get("outputs") or []),
        "path": str(skill_path),
        "valid": len(errors) == 0,
        "errors": errors,
    }


def validate_all_repo_skills(
    repo_root: Path,
    *,
    known_tool_names: set[str] | None = None,
) -> dict[str, Any]:
    """Validate all SKILL.md playbooks under `<repo_root>/skills/`."""
    skills_dir = repo_root / "skills"
    results: list[dict[str, Any]] = []
    if skills_dir.exists():
        for child in sorted(skills_dir.iterdir()):
            skill_md = child / "SKILL.md"
            if child.is_dir() and skill_md.is_file():
                parsed = parse_skill_markdown(skill_md)
                if known_tool_names is not None and parsed.get("valid") is not False:
                    unknown = [
                        t
                        for t in [*parsed["required_mcp_tools"], *parsed["hitl_tools"]]
                        if t not in known_tool_names
                    ]
                    if unknown:
                        parsed["valid"] = False
                        parsed["errors"].append(f"Unknown MCP tools referenced: {unknown}")
                results.append(parsed)

    all_valid = len(results) > 0 and all(item["valid"] for item in results)
    return {
        "skills_count": len(results),
        "all_valid": all_valid,
        "skills": results,
    }
