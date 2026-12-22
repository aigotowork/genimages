"""Comprehensive v2 contract, strict gate, teardown mode & flywheel tests."""

from __future__ import annotations

import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
JUDGMENT_DIR = ROOT_DIR / "judgment"
sys.path.insert(0, str(JUDGMENT_DIR))

import engine  # noqa: E402


def _make_base_verdict(mode: str = "audit", expectation_id: str = "editorial-light-craft") -> dict:
    return {
        "schema_version": 2,
        "target": "specimen-workbench",
        "mode": mode,
        "archetypes": ["operational-workbench"],
        "expectation_id": expectation_id,
        "benchmark_refs": ["Linear Issue Triage"],
        "evidence_artifacts": {
            "url": "http://192.168.10.10:8818/",
            "viewports": ["1440x900", "390x844"],
            "screenshots": ["shot-desktop.png"],
            "interactive_checks": ["J/K 切换标本并核验并排对比视图"],
        },
        "dimension_scores": [
            {"id": "D1", "score": 86, "band": "crafted", "evidence": "1440 首屏 3 秒内主舞台截图与拍板栏聚焦明确", "gap_or_signature": "暖纸编辑感鲜明，主舞台落点唯一"},
            {"id": "D2", "score": 85, "band": "crafted", "evidence": "暖纸底 + 单一钴蓝主动作 + 紧凑速览栏形成清晰签名", "gap_or_signature": "通过遮标测试，区别于通用后台模板"},
            {"id": "D3", "score": 88, "band": "crafted", "evidence": "单屏主焦点仅 1 个，高级选项默认折叠减少 60% 噪音", "gap_or_signature": "高信噪比，低频治理项彻底收敛"},
            {"id": "D4", "score": 89, "band": "crafted", "evidence": "支持 J/K 切条、并排对比与一键复制给 Agent，单条 <=2 步", "gap_or_signature": "高频连续分诊流顺手无切屏损耗"},
            {"id": "D5", "score": 86, "band": "crafted", "evidence": "1px 细线三栏无大卡片堆砌，390px 切三态重排 0px 溢出", "gap_or_signature": "三栏空间亲疏清晰，双端结构重排合理"},
            {"id": "D6", "score": 85, "band": "crafted", "evidence": "#FAF7F2 暖纸表面与等宽元数据层级一致，对比度达标", "gap_or_signature": "材质与等宽排版细节统一克制"},
            {"id": "D7", "score": 86, "band": "crafted", "evidence": "空队列、采集失败态、未保存脏提示与图片加载态均完整", "gap_or_signature": "关键边缘态与错误恢复达到商业完备度"},
            {"id": "D8", "score": 85, "band": "crafted", "evidence": "无装饰性动效，所有统计计数与标本资产一一对应", "gap_or_signature": "数据展示与界面行为高度诚实"},
        ],
        "expectation_checks": [
            {"clause_id": "ELC-MH1", "kind": "must_have", "passed": True, "evidence": "实测背景为 #FAF7F2 暖纸色基底"},
            {"clause_id": "ELC-MH2", "kind": "must_have", "passed": True, "evidence": "全页 1px 细线分区，零嵌套大卡片"},
            {"clause_id": "ELC-MH3", "kind": "must_have", "passed": True, "evidence": "J/K 切换与无漂移拍板按钮即时反馈"},
            {"clause_id": "ELC-MH4", "kind": "must_have", "passed": True, "evidence": "截图与暖纸表面过渡自然无硬框"},
            {"clause_id": "ELC-HT1", "kind": "hard_taboo", "passed": True, "evidence": "全页采用细线分区，无嵌套厚重卡片"},
            {"clause_id": "ELC-HT2", "kind": "hard_taboo", "passed": True, "evidence": "全页为紧凑短标签，无长段落功能解释"},
            {"clause_id": "ELC-HT3", "kind": "hard_taboo", "passed": True, "evidence": "无蓝紫渐变模板感"},
            {"clause_id": "ELC-HT4", "kind": "hard_taboo", "passed": True, "evidence": "静态初始态即可读懂核心结论"},
        ],
        "mediocrity_findings": [],
        "upgrade_opportunities": [
            {"current_expression": "顶栏纯数字统计", "upgraded_expression": "增加紧凑状态分布色带", "impact": "medium", "pattern_id": "UP-KPI-VISUAL-STRIP"}
        ],
        "ledger_proposals": [],
    }


class JudgmentSystemTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.sandbox = Path(self.tmp.name) / "judgment"
        shutil.copytree(JUDGMENT_DIR, self.sandbox)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_validate_live_bundle_passes(self) -> None:
        errors, counts = engine.validate_all(JUDGMENT_DIR)
        self.assertEqual(errors, [])
        self.assertEqual(counts["archetypes"], 10)
        self.assertEqual(counts["presets"], 4)
        self.assertGreaterEqual(counts["anti_patterns"], 16)
        self.assertGreaterEqual(counts["upgrade_patterns"], 16)

    def test_compile_mixed_archetypes_and_emit_skeleton(self) -> None:
        brief = engine.compile_brief(
            archetype_ids=["creation-studio", "catalog-gallery"],
            expectation_spec="editorial-light-craft",
            mode="audit",
            target="genimages-studio",
            base_dir=self.sandbox,
        )
        self.assertEqual(sum(w["weight"] for w in brief["weights"]), 100)
        # Cross-archetype high-impact upgrade UP-KPI-VISUAL-STRIP must surface automatically
        cross_ids = {u["id"] for u in brief["cross_archetype_upgrades"]}
        self.assertIn("UP-KPI-VISUAL-STRIP", cross_ids)
        skeleton = engine.build_verdict_skeleton(brief)
        self.assertEqual(skeleton["schema_version"], 2)
        self.assertEqual(len(skeleton["expectation_checks"]), 8)
        self.assertEqual(skeleton["expectation_checks"][0]["clause_id"], "ELC-MH1")

    def test_verdict_gate_enforces_coverage_refs_fluff_and_quoted_citations(self) -> None:
        v = _make_base_verdict()
        # Quoted literal copy containing '体验流畅' must NOT be falsely flagged
        v["dimension_scores"][0]["evidence"] = "首屏按钮文案写着「体验流畅」，但实测点击响应延迟 420ms"
        # Missing clause_id coverage + bad upgrade_ref + unquoted fluff
        v["expectation_checks"] = v["expectation_checks"][:2]
        v["dimension_scores"][1]["score"] = 72
        v["dimension_scores"][1]["band"] = "mediocre"
        v["dimension_scores"][1]["gap_or_signature"] = "视觉高级但缺少交互签名"
        v["mediocrity_findings"] = [
            {"dimension": "D2", "symptom": "遮标后偏通用", "evidence": "首屏左侧排版与常规工具无差异", "upgrade_ref": "TBD"}
        ]
        vpath = self.sandbox / "bad.json"
        vpath.write_text(json.dumps(v, ensure_ascii=False), encoding="utf-8")
        ok, summary = engine.check_verdict(vpath, base_dir=self.sandbox)
        self.assertFalse(ok)
        self.assertFalse(any("D1.evidence" in e for e in summary["errors"]))
        self.assertTrue(any("D2.gap_or_signature" in e and "vague fluff" in e for e in summary["errors"]))
        self.assertTrue(any("missing must_have clause_id" in e for e in summary["errors"]))
        self.assertTrue(any("upgrade_ref 'TBD'" in e for e in summary["errors"]))

    def test_teardown_mode_uses_expectation_as_lens_not_blocker(self) -> None:
        v = _make_base_verdict(mode="teardown", expectation_id="precision-dark-instrument")
        v["expectation_checks"] = [
            {"clause_id": "PDI-MH1", "kind": "must_have", "passed": True, "evidence": "1px 高光描边分层清晰"},
            {"clause_id": "PDI-MH2", "kind": "must_have", "passed": True, "evidence": "等宽数字与翡翠绿状态胶囊对齐"},
            {"clause_id": "PDI-MH3", "kind": "must_have", "passed": True, "evidence": "29 个 tab 支持键盘导航"},
            {"clause_id": "PDI-HT1", "kind": "hard_taboo", "passed": True, "evidence": "heavyGlowCount=0"},
            {"clause_id": "PDI-HT2", "kind": "hard_taboo", "passed": False, "evidence": "有意使用 #000 纯黑 OLED 底色配 #F0F0F0 柔和正文"},
            {"clause_id": "PDI-HT3", "kind": "hard_taboo", "passed": True, "evidence": "单视口信号色仅 1-2 处"},
        ]
        v["teardown_synthesis"] = {
            "top_dimensions": ["D2", "D6"],
            "core_techniques": ["96px Domaine 衬线体搭配零霓虹暗黑界面"],
            "intentional_tradeoffs": ["首屏牺牲功能直出换取品牌魔方记忆点"],
            "intentional_deviations": ["PDI-HT2: 采用纯黑 OLED 画布配合柔和正文建立精密感"],
        }
        vpath = self.sandbox / "teardown.json"
        vpath.write_text(json.dumps(v, ensure_ascii=False), encoding="utf-8")
        ok, summary = engine.check_verdict(vpath, base_dir=self.sandbox)
        self.assertTrue(ok, summary)
        self.assertEqual(summary["status"], "BENCHMARK_ANALYZED")

    def test_ingest_proposals_and_curate_flywheel_end_to_end(self) -> None:
        v = _make_base_verdict()
        v["dimension_scores"][7]["score"] = 70
        v["dimension_scores"][7]["band"] = "mediocre"
        v["mediocrity_findings"] = [
            {
                "dimension": "D8",
                "symptom": "4 张纯数字 KPI 卡片缺少分布比例",
                "evidence": "顶栏仅展示孤立数字计数，无基线与色带",
                "upgrade_ref": "UP-TEST-INGEST-FLOW",
            }
        ]
        v["ledger_proposals"] = [
            {
                "kind": "upgrade-pattern",
                "id": "UP-TEST-INGEST-FLOW",
                "title": "用紧凑健康度色带替代纯数字卡片",
                "archetypes": ["analytics-dashboard"],
                "dimensions": ["D1", "D8"],
                "severity_or_impact": "high",
                "source": "unit-test",
                "mediocre_default": "4 张纯数字卡片",
                "upgraded_expression": "单行比例色带 + 点击筛选",
                "why_better": "0.5 秒判断健康度",
            }
        ]
        vpath = self.sandbox / "ingest.json"
        vpath.write_text(json.dumps(v, ensure_ascii=False), encoding="utf-8")
        res = engine.ingest_proposals(vpath, base_dir=self.sandbox)
        self.assertEqual(res["added"], ["UP-TEST-INGEST-FLOW"])
        # Idempotent second ingest
        res2 = engine.ingest_proposals(vpath, base_dir=self.sandbox)
        self.assertEqual(res2["skipped"], ["UP-TEST-INGEST-FLOW"])

        approved = engine.curate_proposal("UP-TEST-INGEST-FLOW", "approve", base_dir=self.sandbox)
        self.assertEqual(approved["status"], "approved")
        errors, _ = engine.validate_all(self.sandbox)
        self.assertEqual(errors, [])
        brief = engine.compile_brief(["analytics-dashboard"], base_dir=self.sandbox)
        self.assertIn("UP-TEST-INGEST-FLOW", {u["id"] for u in brief["upgrade_patterns"]})

    def test_diff_verdicts_and_taste_calibration_injection(self) -> None:
        v1 = _make_base_verdict()
        v1["dimension_scores"][2]["score"] = 70
        v1["dimension_scores"][2]["band"] = "mediocre"
        v1["mediocrity_findings"] = [
            {"dimension": "D3", "symptom": "卡片堆叠过多字段", "evidence": "单卡 5 层标签噪声", "upgrade_ref": "UP-MEDIA-FIRST-GALLERY-TILE"}
        ]
        v2 = _make_base_verdict()
        p1, p2 = self.sandbox / "v1.json", self.sandbox / "v2.json"
        p1.write_text(json.dumps(v1, ensure_ascii=False), encoding="utf-8")
        p2.write_text(json.dumps(v2, ensure_ascii=False), encoding="utf-8")
        diff = engine.diff_verdicts(p1, p2, base_dir=self.sandbox)
        self.assertTrue(diff["both_valid"])
        self.assertGreater(diff["score_delta"], 0)
        self.assertEqual(diff["resolved_mediocre"], ["D3"])
        self.assertEqual(diff["regressions"], [])

        cal = engine.add_calibration(
            target="resend-com",
            dimension="D6",
            direction="underestimate",
            note="纯黑 OLED 底色配合柔和 #F0F0F0 正文在精密暗黑开发工具中可接受，不应一刀切扣分",
            archetypes=["product-launch-site"],
            base_dir=self.sandbox,
        )
        self.assertEqual(cal["id"], "CAL-0001")
        brief = engine.compile_brief(["product-launch-site"], base_dir=self.sandbox)
        self.assertEqual(len(brief["taste_calibrations"]), 1)
        md = engine.format_brief_markdown(brief)
        self.assertIn("人机审美分歧校准", md)
        self.assertIn("纯黑 OLED 底色", md)


if __name__ == "__main__":
    unittest.main()
