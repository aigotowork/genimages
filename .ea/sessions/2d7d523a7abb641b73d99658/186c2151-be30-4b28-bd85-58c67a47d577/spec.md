# M19 规格书：人类评审打分、局部定点评论、「一键复制给 Agent」与胜率驱动创意引擎

> 版本：v1.0 · 日期：2026-12-21 · 对应 Roadmap：M19（T-43, T-44）· 关联决策：`ADR-009`

## 1. 产品目标与核心旅程

### 1.1 人类用户旅程（Studio 快速评阅 → 精准反馈给 Agent）
1. **单图 / Run 级快速评阅**：用户在 `GalleryViewer`（大图模式）或 `RunDetailModal`（任务详情）审图时，1-click 给出 **1–5 星综合分**（可选展开子维度：审美 / 创意 / 可用性 / 还原度）、**决策结论**（`adopt` 采纳 / `revise` 需修改 / `reject` 驳回）、**原因标签**（`reason_tags`）与一句话总评。
2. **局部定点批注（Spatial Pinned Comments）**：用户直接在图片预览画布上**点击落点**或**拖拽画框**（归一化 `[x,y,w,h]`），写下针对具体位置的修改意见（如左上角标题对比度不足、右侧栏拥挤），支持标记严重度（`issue` / `suggestion` / `praise`）与已解决状态。
3. **一键复制给 Agent（Copy for Agent）**：点一下「复制给 Agent」按钮，立刻生成高信息密度、零歧义的 Markdown 反馈包（含精确 `run_id`、`artifact_id`、`group`、图片本地绝对路径、评分结论、原因标签、每条定点批注的归一化坐标与像素坐标、以及下一步 CLI 提示）。用户直接粘贴进任意对话 Agent，Agent 无需追问“哪张图、哪个位置”，可直接看图并精准重绘或修改代码。

### 1.2 协作 Agent 旅程（拉取反馈 → 精准迭代 → 自动反哺创意引擎）
1. **拉取历史反馈**：通过 `genimages review list --decision revise --group <g>` 或 `genimages review feedback --run <id> --artifact <aid>` 直接获取结构化 JSON 或 Markdown 反馈包。
2. **写入/读取自发现**：`genimages schema review` 暴露完整 JSON Schema；SQLite FTS5 索引同步 `review_score`、`review_decision`、`reason_tags` 与评论文本，支持 `genimages search` 按评阅维度过滤。
3. **胜率驱动且防审美茧房的抽签引擎**：每次采纳（`adopt`）、驳回（`reject`）、打分或绑定 `baseline` 自动更新所属 `world_id` 的反馈统计（`usage.json`）。`catalog roll` 在 `grounded` / `wide-spectrum` 中依据贝叶斯平滑胜率与均分调权，同时**强制保留至少 1 个探索扰动位（野卡槽，忽略胜率偏置）**，`moonshot` 寄存器完全关闭胜率偏置，彻底防止审美茧房。

## 2. 价值锚点
- **A1 · 契约单一事实源（SSOT）**：`ArtifactReview` / `RunReview` 持久化在 `manifest.json`，派生同步至 SQLite `assets.db` 与 `StyleCatalog` `usage.json`，与旧 `review_status`（`approved`/`rejected`/`pending`）自动双向一致。
- **A2 · 零歧义人机交接**：Copy-for-Agent 反馈包同时给出归一化坐标与像素坐标及绝对路径，外部 Agent 一次读懂。
- **A3 · 越用越懂审美且绝不陷入茧房**：贝叶斯平滑胜率 + 冷却衰减 + 强制野卡槽，经单元测试确定性验证。
- **A4 · 零打扰高频交互**：评阅面板紧凑嵌入 `RunDetailModal` 与 `GalleryViewer` 抽屉，所有控件热区 `>= 28px`，`hard_defect_count == 0`。

## 3. 核心契约（Contracts）

### 3.1 领域模型（`src/genimages/contracts/review.py`）
- `ReviewDecision`: `adopt` | `revise` | `reject`
- `CommentSeverity`: `issue` | `suggestion` | `praise`
- `ReviewScores`: `aesthetics`, `creativity`, `usability`, `fidelity` (each `1..5 | None`)
- `PinnedComment`: `id`, `text`, `bbox` (`[x,y,w,h]` optional), `point` (`[x,y]` optional), `severity`, `resolved`, `author`, `created_at`
- `ArtifactReview` & `RunReview`: `score` (`1..5 | None`), `dimensions`, `decision`, `reason_tags`, `summary`, `comments`, `world_id`, `updated_at`
- `WorldFeedbackStats` & `compute_world_feedback_weight(stats) -> float`
- `build_agent_feedback_packet(...)` & `format_agent_feedback_markdown(...)`

### 3.2 CLI 与 REST API 契约
- **CLI (`genimages review`)**:
  - `genimages review set --run <id> [--artifact <aid>] [--score 1..5] [--decision adopt|revise|reject] [--reason <tag>]... [--summary "..."] [--comment "..." --bbox x,y,w,h] [--world-id <wid>] [--dir output]`
  - `genimages review feedback --run <id> [--artifact <aid>] [--format markdown|json] [--dir output]`
  - `genimages review list [--group <g>] [--decision adopt|revise|reject] [--min-score N] [--limit 30] [--dir output]`
- **REST API**:
  - `PATCH /api/runs/<run_id>/review`（更新 Run 级评审与评论，返回更新后的 `RunManifest` 与 feedback summary）
  - `PATCH /api/runs/<run_id>/artifacts/<artifact_id>/review`（更新单图评审、追加/切换/删除定点评论，自动同步 `review_status`、FTS5 与 `StyleCatalog` 反馈统计）
  - `GET /api/runs/<run_id>/feedback[?artifact_id=<aid>&format=json|markdown]`（返回一键复制给 Agent 的结构化反馈包 + Markdown 文本）
  - `GET /api/reviews[?group=<g>&decision=<d>&min_score=<n>&limit=30]`（跨 Run 评审列表）

## 4. 模块划分与排他写权限（Disjoint Modules）

| 模块 | 负责 | 排他可写路径 | 依赖契约 |
|---|---|---|---|
| **M19-Core (DESIGN)** | 主控 | `src/genimages/contracts/review.py`, `src/genimages/contracts/__init__.py`, `tests/test_review_contracts.py` | 本规格书 |
| **M19-Backend (BUILD)** | 子 Agent A | `src/genimages/contracts/models.py`, `src/genimages/contracts/schemas.py`, `src/genimages/storage/workspace.py`, `src/genimages/storage/asset_index.py`, `src/genimages/catalog/store.py`, `src/genimages/cli.py`, `src/genimages/cli_commands/review_cmds.py`, `src/genimages/gallery/routes/asset_routes.py`, `tests/test_m19_review_feedback.py` | `contracts/review.py` |
| **M19-Frontend (BUILD)** | 子 Agent B | `web/src/shared/api/types.ts`, `web/src/shared/api/queries.ts`, `web/src/features/reviews/ArtifactReviewPanel.tsx`, `web/src/features/reviews/PinnedCommentCanvas.tsx`, `web/src/features/reviews/feedbackFormat.ts`, `web/src/features/reviews/feedbackFormat.test.ts`, `web/src/features/run-detail/RunDetailModal.tsx`, `web/src/features/gallery-viewer/GalleryViewer.tsx` | REST API 契约 |
| **M19-Skill (BUILD)** | 主控 | `/home/long/.config/opencode/skills/visual-direction-studio/SKILL.md` | CLI 契约 |
