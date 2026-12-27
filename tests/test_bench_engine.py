"""Schema and budget checks for the QT-103 engine benchmark summaries."""
import copy
import importlib.util
import os
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("bench_engine", os.path.join(ROOT, "scripts", "bench-engine.py"))
bench = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bench)


def case(cid, group, budget, median, gated=True):
    return {
        "id": cid, "group": group, "label": cid, "budget_ms": budget, "gated": gated,
        "iterations": 15, "work": 1, "min_ms": median * 0.9, "median_ms": median, "p95_ms": median * 1.1,
    }


def sample():
    return {
        "schema": bench.SCHEMA,
        "profile": "release",
        "toolchain": "blood 0.0.21",
        "cases": [
            case("eval_poly_100k", "eval", 2.0, 0.5),
            case("eval_sin_100k", "eval", 2.0, 1.2),
            case("eval_cubic_100k", "eval", 2.0, 2.1, gated=False),
            case("viewport_20_curves", "viewport", 8.0, 0.12),
            case("implicit_circle_128", "implicit", 12.0, 9.0),
            case("solve_quadratic", "solve", 50.0, 0.07),
            case("calculus_diff", "solve", 50.0, 0.005),
        ],
    }


class SchemaTests(unittest.TestCase):
    def test_valid_document_passes(self):
        self.assertEqual(bench.validate(sample()), [])

    def test_wrong_schema_is_rejected(self):
        doc = sample()
        doc["schema"] = "other"
        self.assertTrue(bench.validate(doc))

    def test_debug_profile_is_rejected(self):
        doc = sample()
        doc["profile"] = "dev"
        self.assertTrue(bench.validate(doc))

    def test_missing_field_is_rejected(self):
        doc = sample()
        del doc["cases"][0]["median_ms"]
        self.assertTrue(bench.validate(doc))

    def test_missing_required_case_is_rejected(self):
        doc = sample()
        doc["cases"] = [c for c in doc["cases"] if c["id"] != "eval_sin_100k"]
        self.assertIn("missing required case eval_sin_100k", bench.validate(doc))

    def test_ungated_required_case_is_rejected(self):
        doc = sample()
        doc["cases"][1]["gated"] = False
        self.assertTrue(bench.validate(doc))

    def test_changed_budget_is_rejected(self):
        doc = sample()
        doc["cases"][0]["budget_ms"] = 20.0
        self.assertTrue(bench.validate(doc))

    def test_zero_work_is_rejected(self):
        doc = sample()
        doc["cases"][3]["work"] = 0
        self.assertTrue(bench.validate(doc))

    def test_unordered_timings_are_rejected(self):
        doc = sample()
        doc["cases"][0]["min_ms"] = 5.0
        self.assertTrue(bench.validate(doc))

    def test_duplicate_case_is_rejected(self):
        doc = sample()
        doc["cases"].append(copy.deepcopy(doc["cases"][0]))
        self.assertTrue(bench.validate(doc))


class BudgetTests(unittest.TestCase):
    def test_all_within_budget_passes(self):
        doc = sample()
        doc["cases"][2]["median_ms"] = 1.9
        doc["cases"][2]["p95_ms"] = 2.0
        self.assertEqual(bench.judge(doc), [])
        self.assertTrue(doc["passed"])

    def test_gated_miss_fails(self):
        doc = sample()
        doc["cases"][1]["median_ms"] = 2.5
        doc["cases"][1]["p95_ms"] = 2.6
        failures = bench.judge(doc)
        self.assertEqual([c["id"] for c in failures], ["eval_sin_100k"])
        self.assertFalse(doc["passed"])

    def test_ungated_miss_is_reported_but_does_not_fail(self):
        doc = sample()
        self.assertEqual(bench.judge(doc), [])
        self.assertTrue(doc["passed"])
        self.assertFalse(doc["cases"][2]["pass"])

    def test_median_equal_to_budget_passes(self):
        doc = sample()
        doc["cases"][4]["median_ms"] = 12.0
        doc["cases"][4]["p95_ms"] = 12.5
        self.assertEqual(bench.judge(doc), [])

    def test_markdown_table_lists_every_case(self):
        doc = sample()
        bench.judge(doc)
        table = bench.markdown(doc)
        for c in doc["cases"]:
            self.assertIn("| " + c["label"] + " |", table)
        self.assertIn("over budget (not gated)", table)
        self.assertNotIn("\u2014", table)


if __name__ == "__main__":
    unittest.main()
