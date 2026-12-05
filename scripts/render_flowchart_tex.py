import json
import math
import os
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
TEX_FILE = ROOT / "tex" / "flowchart-modifiable.tex"
ESCAPES = {
    "\\": r"\textbackslash{}",
    "{": r"\{",
    "}": r"\}",
    "&": r"\&",
    "%": r"\%",
    "$": r"\$",
    "#": r"\#",
    "_": r"\_",
    "~": r"\textasciitilde{}",
    "^": r"\textasciicircum{}",
}
BULLET_PREFIX = re.compile(r"^\s*(?:[-*]\s+|•\s*)")


def fail(message):
    raise SystemExit(message)


def validate_flowchart(state):
    if not isinstance(state, dict) or not isinstance(state.get("nodes"), list):
        fail("Flowchart data must contain a nodes list.")
    nodes = state["nodes"]
    if not nodes:
        fail("Add at least one flowchart step.")

    ids = set()
    for node in nodes:
        if not isinstance(node, dict):
            fail("Every flowchart step must be an object.")
        node_id = node.get("id")
        if isinstance(node_id, bool) or not isinstance(node_id, int) or node_id < 1:
            fail("Flowchart step IDs must be positive integers.")
        if node_id in ids:
            fail("Flowchart step IDs must be unique.")
        ids.add(node_id)
        if node.get("type") not in ("process", "decision"):
            fail(f"Flowchart step {node_id} has an unsupported type.")
        text = node.get("text")
        if not isinstance(text, str) or not text.strip():
            fail(f"Enter text for flowchart step {node_id}.")
        for coordinate in ("x", "y"):
            value = node.get(coordinate)
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                fail(f"Flowchart step {node_id} has an invalid position.")
            if not math.isfinite(value) or value < 0:
                fail(f"Flowchart step {node_id} has an invalid position.")

    for node in nodes:
        outlets = ("next",) if node["type"] == "process" else ("yes", "no")
        for outlet in outlets:
            target = node.get(outlet)
            if node["type"] == "decision" and target is None:
                fail(f"Connect both outputs for decision step {node['id']}.")
            if target is not None and (
                isinstance(target, bool) or not isinstance(target, int) or target not in ids
            ):
                fail(f"Flowchart step {node['id']} has an invalid connection.")


def escape_latex(text):
    return re.sub(r"[\\{}&%$#_~^]", lambda match: ESCAPES[match.group()], text)


def latex_node_text(text):
    output = []
    for line in text.splitlines() or [""]:
        bullet = BULLET_PREFIX.match(line)
        if bullet:
            output.append(r"\textbullet\ " + escape_latex(line[bullet.end():]))
        else:
            output.append(escape_latex(line))
    return "\\\\\n".join(output)


def generated_block(nodes):
    lines = [r"\def\FlowNodeIds{" + ",".join(str(node["id"]) for node in nodes) + "}"]
    edges = []
    for node in nodes:
        node_id = node["id"]
        x = f"{node['x'] / 50:.2f}"
        y = f"{-node['y'] / 50:.2f}"
        lines.extend(
            [
                rf"\expandafter\def\csname FlowNodeType{node_id}\endcsname{{{node['type']}}}",
                rf"\expandafter\def\csname FlowNodeX{node_id}\endcsname{{{x}}}",
                rf"\expandafter\def\csname FlowNodeY{node_id}\endcsname{{{y}}}",
                rf"\expandafter\def\csname FlowNodeText{node_id}\endcsname{{{latex_node_text(node['text'])}}}",
            ]
        )
        if node["type"] == "process":
            target = node.get("next")
            edges.append(f"{node_id}/next/{target if target is not None else 'none'}")
        else:
            for outlet, label in (("yes", "Yes"), ("no", "No")):
                edges.append(f"{node_id}/{label}/{node[outlet]}")
    lines.append(r"\def\FlowEdgeList{" + ",".join(edges) + "}")
    return "\n".join(lines)


def replace_section(source, start_marker, end_marker, content):
    pattern = re.compile(
        rf"({re.escape(start_marker)}\r?\n)([\s\S]*?)(\r?\n{re.escape(end_marker)})"
    )
    updated, count = pattern.subn(lambda match: match.group(1) + content + match.group(3), source, count=1)
    if count != 1:
        fail(f"Missing TeX markers: {start_marker} / {end_marker}.")
    return updated


def main():
    try:
        state = json.loads(os.environ["FLOWCHART_JSON"])
    except KeyError:
        fail("FLOWCHART_JSON input is missing.")
    except json.JSONDecodeError as error:
        fail(f"Invalid flowchart JSON: {error}")
    validate_flowchart(state)

    source = TEX_FILE.read_text(encoding="utf-8")
    state_comment = "% " + json.dumps(state, ensure_ascii=False, separators=(",", ":"))
    source = replace_section(
        source,
        "% FLOWCHART_STATE_START",
        "% FLOWCHART_STATE_END",
        state_comment,
    )
    source = replace_section(
        source,
        "% GENERATED_NODES_START",
        "% GENERATED_NODES_END",
        generated_block(state["nodes"]),
    )
    TEX_FILE.write_text(source, encoding="utf-8")


if __name__ == "__main__":
    main()
