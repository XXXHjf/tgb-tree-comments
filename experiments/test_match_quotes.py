import unittest
from match_quotes import match_quote, reject_cycles


def row(ident, text="相同正文", floor=1, quote=None):
    return dict(id=ident, text=text, floor=floor, userId="u1", time="2026-11-03 10:00", images=[], quote=quote)


class QuoteMatchingTest(unittest.TestCase):
    def test_exact_evidence_is_provisional(self):
        p = row("p", "正文\n继续")
        c = row("c", floor=2, quote=dict(userId="u1", time=p["time"], text="正文 继续", images=[]))
        result = match_quote(c, {"p": p, "c": c})
        self.assertEqual(result["parent"], "p")
        self.assertFalse(result["confirmed"])

    def test_same_minute_duplicate_never_chooses_nearest(self):
        p, other = row("p"), row("other", floor=2)
        c = row("c", floor=3, quote=dict(userId="u1", time=p["time"], text=p["text"], images=[]))
        result = match_quote(c, {r["id"]: r for r in (p, other, c)})
        self.assertEqual(result["status"], "ambiguous")
        self.assertIsNone(result["parent"])

    def test_known_unloaded_parent_remains_placeholder(self):
        c = row("c", quote={"id": "missing"})
        self.assertEqual(match_quote(c, {"c": c})["status"], "id_parent_unloaded")

    def test_image_and_punctuation_differences_do_not_match(self):
        p = row("p", "你好！")
        c = row("c", floor=2, quote=dict(userId="u1", time=p["time"], text="你好!", images=[]))
        self.assertIsNone(match_quote(c, {"p": p, "c": c})["parent"])
        c["quote"]["text"] = p["text"]
        c["quote"]["images"] = ["image.png"]
        self.assertIsNone(match_quote(c, {"p": p, "c": c})["parent"])

    def test_empty_or_absent_quote_not_root(self):
        self.assertEqual(match_quote(row("c"), {})["status"], "no_quote_target_unknown")
        c = row("c", quote=dict(userId="u1", time="t", text="", images=["image.png"]))
        self.assertEqual(match_quote(c, {})["status"], "insufficient_evidence")

    def test_cycle_is_quarantined(self):
        relations = {"a": {"parent": "b"}, "b": {"parent": "a"}, "c": {"parent": "a"}}
        reject_cycles(relations)
        self.assertEqual(relations["a"]["status"], "cycle_conflict")
        self.assertIsNone(relations["b"]["parent"])
        self.assertEqual(relations["c"]["parent"], "a")

    def test_prefix_requires_actual_truncation_control(self):
        p = row("p", "明确引用的前半段以及后续正文")
        c = row("c", floor=2, quote=dict(userId="u1", time=p["time"], text="明确引用的前半段", images=[]))
        rows = {"p": p, "c": c}
        self.assertIsNone(match_quote(c, rows)["parent"])
        c["quote"]["hasExpand"] = True
        self.assertEqual(match_quote(c, rows)["parent"], "p")


if __name__ == "__main__":
    unittest.main()
