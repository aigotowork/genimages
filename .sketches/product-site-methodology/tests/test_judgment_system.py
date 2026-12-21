"""Comprehensive contract & flywheel tests for the Product Taste & Judgment System."""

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

    def test_compile_mixed_archetypes_blends_weights_to_100(self) -> None:
        brief = engine.compile_brief(
            archetype_ids=["operational-workbench", "analytics-dashboard"],
            expectation_spec="editorial-light-craft",
            mode="audit",
            target="specimen-workbench",
            ratios=[0.6, 0.4],
            base_dir=self.sandbox,
        )
        total = sum(w["weight"] for w in brief["weights"])
        self.assertEqual(total, 100)
        self.assertEqual(brief["expectation"]["id"], "editorial-light-craft")
        up_ids = {u["id"] for u in brief["upgrade_patterns"]}
        self.assertIn("UP-KPI-VISUAL-STRIP", up_ids)
        self.assertIn("UP-INLINE-QUICK-TRIAGE", up_ids)
        md = engine.format_brief_markdown(brief)
        self.assertIn("浅色编辑光学高工艺", md)
        self.assertIn("UP-KPI-VISUAL-STRIP", md)

    def test_verdict_gate_rejects_vague_fluff_and_unexplained_mediocrity(self) -> None:
        bad_verdict = {
            "schema_version": 1,
            "target": "demo-app",
            "mode": "audit",
            "archetypes": ["operational-workbench"],
            "expectation_id": "editorial-light-craft",
            "benchmark_refs": ["Linear Issue Triage"],
            "dimension_scores": [
                {"id": "D1", "score": 82, "band": "crafted", "evidence": "界面整体不错，看起来很简洁现代", "gap_or_signature": "视觉统一"},
                {"id": "D2", "score": 70, "band": "mediocre", "evidence": "顶部导航使用默认灰框，遮标后与普通后台无差异", "gap_or_signature": "缺少设计签名"},
                {"id": "D3", "score": 84, "band": "crafted", "evidence": "同屏仅 1 个主按钮，右侧低频项收入折叠抽屉", "gap_or_signature": "信噪比高"},
                {"id": "D4", "score": 85, "band": "crafted", "evidence": "支持 J/K 切换与同屏速览条，单条决策 2 次点击", "gap_or_signature": "高频流顺手"},
                {"id": "D5", "score": 81, "band": "crafted", "evidence": "三栏比例 22/54/24，细线分区无大卡片堆砌", "gap_or_signature": "构图克制"},
                {"id": "D6", "score": 83, "band": "crafted", "evidence": "暖纸底 #FAF7F2 与 1px 细线一致，等宽字体对齐计数", "gap_or_signature": "材质统一"},
                {"id": "D7", "score": 82, "band": "crafted", "evidence": "空状态给出引导动作，失败项带重试与原因摘要", "gap_or_signature": "边缘态完整"},
                {"id": "D8", "score": 80, "band": "crafted", "evidence": "无装饰性动效，所有数据均对应真实采集文件", "gap_or_signature": "形式诚实"},
            ],
            "expectation_checks": [
                {"clause": "大段厚重卡片套小卡片堆砌", "kind": "hard_taboo", "passed": False, "evidence": "左侧与右侧均存在嵌套重阴影卡片"}
            ],
            "mediocrity_findings": [],
            "upgrade_opportunities": [],
            "ledger_proposals": [],
        }
        vpath = self.sandbox / "bad_verdict.json"
        vpath.write_text(json.dumps(bad_verdict, ensure_ascii=False), encoding="utf-8")
        ok, summary = engine.check_verdict(vpath, base_dir=self.sandbox)
        self.assertFalse(ok)
        self.assertEqual(summary["status"], "BLOCKED")
        self.assertTrue(any("vague fluff" in e for e in summary["errors"]))
        self.assertTrue(any("mediocrity-as-defect" in e for e in summary["errors"]))

    def test_verdict_gate_passes_clean_crafted_report(self) -> None:
        good_verdict = {
            "schema_version": 1,
            "target": "specimen-workbench",
            "mode": "audit",
            "archetypes": ["operational-workbench"],
            "expectation_id": "editorial-light-craft",
            "benchmark_refs": ["Linear Issue Triage"],
            "dimension_scores": [
                {"id": "D1", "score": 86, "band": "crafted", "evidence": "1440 首屏 3 秒内主舞台 1440 截图与拍板栏聚焦明确", "gap_or_signature": "暖纸编辑感鲜明"},
                {"id": "D2", "score": 85, "band": "crafted", "evidence": "暖纸底 + 单一钴蓝主动作 + 紧凑速览栏形成清晰视觉签名", "gap_or_signature": "通过遮标测试"},
                {"id": "D3", "score": 88, "band": "crafted", "evidence": "单屏主焦点仅 1 个，高级选项默认折叠减少 60% 表单噪音", "gap_or_signature": "高信噪比"},
                {"id": "D4", "score": 89, "band": "crafted", "evidence": "支持 J/K 切条、并排对比与一键复制给 Agent，单条拍板 <=2 步", "gap_or_signature": "高频流顺滑"},
                {"id": "D5", "score": 86, "band": "crafted", "evidence": "1px 细线三栏无大卡片堆砌，390px 切三态结构重排 0px 溢出", "gap_or_signature": "空间关系清晰"},
                {"id": "D6", "score": 85, "band": "crafted", "evidence": "#FAF7F2 暖纸表面与等宽元数据层级一致，对比度达标", "gap_or_signature": "细节克制"},
                {"id": "D7", "score": 86, "band": "crafted", "evidence": "空队列、采集失败态、未保存脏提示与图片加载态均完整", "gap_or_signature": "商业级完备"},
                {"id": "D8", "score": 85, "band": "crafted", "evidence": "无装饰性动效，所有统计计数与标本资产一一对应", "gap_or_signature": "形式诚实"},
            ],
            "expectation_checks": [
                {"clause": "浅色纸张基底", "kind": "must_have", "passed": True, "evidence": "实测背景为 #FAF7F2 暖纸色"},
                {"clause": "大段厚重卡片套小卡片堆砌", "kind": "hard_taboo", "passed": True, "evidence": "全页采用 1px 细线分区，无嵌套重阴影卡片"},
            ],
            "mediocrity_findings": [],
            "upgrade_opportunities": [
                {"current_expression": "顶栏纯数字统计", "upgraded_expression": "增加紧凑状态分布色带", "impact": "medium", "pattern_id": "UP-KPI-VISUAL-STRIP"}
            ],
            "ledger_proposals": [],
        }
        vpath = self.sandbox / "good_verdict.json"
        vpath.write_text(json.dumps(good_verdict, ensure_ascii=False), encoding="utf-8")
        ok, summary = engine.check_verdict(vpath, base_dir=self.sandbox)
        self.assertTrue(ok, summary)
        self.assertEqual(summary["status"], "CRAFTED_PASS")
        self.assertGreaterEqual(summary["weighted_score"], 85.0)

    def test_self_maintaining_propose_and_curate_flywheel(self) -> None:
        prop = engine.add_proposal(
            {
                "kind": "upgrade-pattern",
                "id": "UP-TEST-RADIAL-HEALTH",
                "title": "用紧凑健康度胶囊替代多行状态表",
                "archetypes": ["analytics-dashboard"],
                "dimensions": ["D1", "D8"],
                "severity_or_impact": "high",
                "source": "unit-test",
                "mediocre_default": "6 行纯文本状态列表",
                "upgraded_expression": "单行比例胶囊带 + 点击筛选",
                "why_better": "降低扫描时间 80%",
            },
            base_dir=self.sandbox,
        )
        self.assertEqual(prop["status"], "proposed")

        approved = engine.curate_proposal("UP-TEST-RADIAL-HEALTH", "approve", base_dir=self.sandbox)
        self.assertEqual(approved["status"], "approved")

        # Validate sandbox still passes all integrity checks and brief immediately picks up new rule
        errors, _ = engine.validate_all(self.sandbox)
        self.assertEqual(errors, [])
        brief = engine.compile_brief(["analytics-dashboard"], base_dir=self.sandbox)
        self.assertIn("UP-TEST-RADIAL-HEALTH", {u["id"] for u in brief["upgrade_patterns"]})


if __name__ == "__main__":
    unittest.main()
