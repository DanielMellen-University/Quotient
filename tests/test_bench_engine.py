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


class SinRunsTest(unittest.TestCase):
    def runs(self, medians):
        docs = []
        for m in medians:
            doc = sample()
            doc["cases"][1]["median_ms"] = m
            doc["cases"][1]["p95_ms"] = m * 1.1
            docs.append(doc)
        return docs

    def test_sin_uses_median_of_runs(self):
        self.assertEqual(bench.SIN_RUNS, 5)
        doc = bench.combine_sin_runs(self.runs([1.9, 2.4, 1.8, 2.5, 1.95]))
        sin = doc["cases"][1]
        self.assertAlmostEqual(sin["median_ms"], 1.95)
        self.assertEqual(doc["sin_runs_ms"], [1.9, 2.4, 1.8, 2.5, 1.95])
        self.assertLessEqual(sin["min_ms"], sin["median_ms"])
        self.assertLessEqual(sin["median_ms"], sin["p95_ms"])
        self.assertEqual(bench.validate(doc), [])
        self.assertEqual(bench.judge(doc), [])

    def test_sin_limit_is_unchanged(self):
        doc = bench.combine_sin_runs(self.runs([2.1, 2.2, 2.3, 2.4, 2.5]))
        failures = bench.judge(doc)
        self.assertEqual([c["id"] for c in failures], ["eval_sin_100k"])
        self.assertEqual(doc["cases"][1]["budget_ms"], 2.0)

    def test_other_cases_keep_first_run(self):
        docs = self.runs([1.0, 1.1, 1.2, 1.3, 1.4])
        docs[3]["cases"][0]["median_ms"] = 1.7
        doc = bench.combine_sin_runs(docs)
        self.assertEqual(doc["cases"][0]["median_ms"], 0.5)


    def test_slow_runner_passes_within_ratio(self):
        doc = sample()
        doc["cases"][0]["median_ms"] = 0.692
        doc["cases"][0]["min_ms"] = 0.682
        doc["cases"][0]["p95_ms"] = 0.722
        doc["cases"][1]["median_ms"] = 2.002
        doc["cases"][1]["min_ms"] = 1.998
        doc["cases"][1]["p95_ms"] = 2.007
        self.assertEqual(bench.judge(doc), [])
        self.assertAlmostEqual(doc["cases"][1]["ratio"], 2.002 / 0.692, places=4)

    def test_normal_runner_regression_below_2ms_fails_ratio(self):
        doc = sample()
        doc["cases"][0]["median_ms"] = 0.420
        doc["cases"][0]["min_ms"] = 0.410
        doc["cases"][0]["p95_ms"] = 0.440
        doc["cases"][1]["median_ms"] = 1.800
        doc["cases"][1]["min_ms"] = 1.780
        doc["cases"][1]["p95_ms"] = 1.820
        failures = bench.judge(doc)
        self.assertEqual([c["id"] for c in failures], ["eval_sin_100k"])

    def test_ratio_equal_to_budget_passes(self):
        doc = sample()
        doc["cases"][0]["median_ms"] = 0.450
        doc["cases"][1]["median_ms"] = 1.800
        doc["cases"][1]["min_ms"] = 1.700
        doc["cases"][1]["p95_ms"] = 1.900
        self.assertEqual(bench.judge(doc), [])
        self.assertAlmostEqual(doc["cases"][1]["ratio"], 4.0)

    def test_combine_sin_runs_uses_median_of_per_run_ratios(self):
        docs = []
        for poly_m, sin_m in [(0.4, 1.0), (0.6, 1.8), (0.5, 1.25), (0.7, 2.0), (0.45, 1.17)]:
            doc = sample()
            doc["cases"][0]["median_ms"] = poly_m
            doc["cases"][1]["median_ms"] = sin_m
            doc["cases"][1]["p95_ms"] = sin_m * 1.1
            docs.append(doc)
        combined = bench.combine_sin_runs(docs)
        # Per-run ratios: 2.5, 3.0, 2.5, 2.8571..., 2.6 -> median 2.6
        self.assertAlmostEqual(combined["cases"][1]["ratio"], 2.6, places=4)
        self.assertEqual(len(combined["sin_runs_ratio"]), 5)
        self.assertEqual(bench.judge(combined), [])

    def test_markdown_shows_sin_ratio_budget(self):
        doc = sample()
        bench.judge(doc)
        table = bench.markdown(doc)
        self.assertIn("2.40x / 4.0x", table)

    def test_missing_baseline_fails_sin_ratio(self):
        doc = sample()
        doc["cases"] = [c for c in doc["cases"] if c["id"] != "eval_poly_100k"]
        failures = bench.judge(doc)
        self.assertEqual([c["id"] for c in failures], ["eval_sin_100k"])

if __name__ == "__main__":
    unittest.main()
