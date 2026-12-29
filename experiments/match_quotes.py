"""Offline, deterministic quote matching experiment. No network or AI calls."""
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent


def normalize(text):
    # Presentation whitespace only; preserve punctuation and case.
    return re.sub(r"\s+", "", unicodedata.normalize("NFC", text or ""))


def match_quote(row, rows, ignore_id=False):
    quote = row.get("quote")
    if not quote:
        return {"status": "no_quote_target_unknown", "parent": None}
    if quote.get("id") and not ignore_id:
        parent = str(quote["id"])
        return {"status": "id_confirmed" if parent in rows else "id_parent_unloaded",
                "parent": parent, "evidence": "data-quote-id"}
    if not quote.get("userId") or not quote.get("time") or not normalize(quote.get("text")):
        return {"status": "insufficient_evidence", "parent": None}
    # ID value is hidden during holdout; its presence came from an actual
    # expandable quote control, so the saved display is known to be truncated.
    truncated = bool(quote.get("hasExpand") or (ignore_id and quote.get("id")))
    candidates = [p for p in rows.values()
                  if p["id"] != row["id"]
                  and p.get("userId") == quote["userId"]
                  and p.get("time") == quote["time"]
                  and (normalize(p.get("text")) == normalize(quote.get("text"))
                       or (truncated and normalize(p.get("text")).startswith(normalize(quote.get("text")))))
                  and p.get("images", []) == quote.get("images", [])]
    ids = [p["id"] for p in candidates]
    if not ids:
        return {"status": "not_found_in_sample", "parent": None}
    if len(ids) > 1:
        return {"status": "ambiguous", "parent": None, "candidates": ids}
    parent = candidates[0]
    if parent.get("floor", 0) >= row.get("floor", 0):
        return {"status": "inconsistent_order", "parent": None, "candidates": ids}
    return {"status": "unique_in_sample", "parent": parent["id"],
            "evidence": "author_id+minute+exact_text+images",
            "confirmed": False}


def reject_cycles(relations):
    bad = set()
    for start in relations:
        positions, path = {}, []
        current = start
        while current in relations and relations[current].get("parent"):
            if current in positions:
                bad.update(path[positions[current]:])
                break
            positions[current] = len(path)
            path.append(current)
            current = relations[current]["parent"]
    for ident in bad:
        relation = relations[ident]
        relation.update(status="cycle_conflict", rejected_parent=relation["parent"], parent=None)


def analyze(data):
    rows = {}
    for sample in data["samples"]:
        for row in sample["rows"]:
            if row["id"] in rows:
                raise ValueError("Duplicate sample ID; reconcile snapshots before matching")
            rows[row["id"]] = dict(row, source=sample["url"])
    relations = {ident: match_quote(row, rows) for ident, row in rows.items()}
    reject_cycles(relations)
    holdout = []
    for ident, row in rows.items():
        if (row.get("quote") or {}).get("id"):
            result = match_quote(row, rows, ignore_id=True)
            holdout.append({"id": ident, "expected": row["quote"]["id"], **result})
    children = defaultdict(list)
    for ident, relation in relations.items():
        if relation.get("parent"):
            children[relation["parent"]].append(ident)
    chains = []
    for ident in rows:
        if children[ident] or not relations[ident].get("parent"):
            continue
        chain, current = [ident], ident
        while relations.get(current, {}).get("parent"):
            current = relations[current]["parent"]
            chain.append(current)
        if len(chain) >= 3:
            chains.append(list(reversed(chain)))
    floors = sorted(row["floor"] for row in rows.values())
    return {"complete": False, "counts": dict(Counter(r["status"] for r in relations.values())),
            "comments": len(rows), "quoted": sum(bool(r.get("quote")) for r in rows.values()),
            "floor_range": [min(floors), max(floors)],
            "floor_gaps": sorted(set(range(min(floors), max(floors)+1)) - set(floors)),
            "relations": relations, "holdout": holdout,
            "chains": sorted(chains, key=len, reverse=True)}


if __name__ == "__main__":
    data = json.loads((HERE / "sample-pages-41-50.json").read_text(encoding="utf-8"))
    result = analyze(data)
    (HERE / "matching-results.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: v for k, v in result.items() if k not in {"relations", "chains", "holdout"}}, ensure_ascii=False, indent=2))
    print("Holdout:", dict(Counter((r["status"], r.get("parent") == r["expected"]) for r in result["holdout"])))
    print("Longest chains:", result["chains"][:4])
