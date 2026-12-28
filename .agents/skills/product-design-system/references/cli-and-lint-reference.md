# Product Design System — CLI / REST 原子契约与 Lint 细则

本手册为 `product-design-system/SKILL.md` 的按需查阅附表，仅在构造复杂 `ChangeSet`、调用细粒度原子端点、排查 `LINT-001..016` 或初始化 `.pm/ux-scene-graph.yaml` 时按需读取。

## 一、ChangeSet 17 种跨层原子操作

一次 `genimages product propose <project_id> --file <ops.json> [--apply] [--expected-rev <N>]` 支持以下全部操作（完整 Schema 见 `genimages schema changeset`）：

- 概念与规划：`set_brief`、`upsert_iteration`、`upsert_feedback`、`upsert_exploration`
- 功能与领域：`upsert_feature`、`upsert_entity`、`upsert_rule`、`upsert_journey`
- 页面与组件：`upsert_screen`、`upsert_edge`、`upsert_component`、`link_screen`
- 协作与删除：`upsert_thread`、`delete_screen`、`delete_feature`、`delete_entity`、`delete_component`

最小合法 `<ops.json>` 示例：
```json
{
  "title": "新增收藏夹功能与页面",
  "rationale_md": "补齐复听留存闭环",
  "ops": [
    {"op": "upsert_feature", "data": {"feature_id": "feat-vault", "title": "唱片收藏架", "scope": "mvp", "acceptance_criteria": ["支持按日期浏览已收到的歌"]}},
    {"op": "upsert_screen", "data": {"screen_id": "vault", "title": "收藏架", "route": "/vault", "role": "companion", "spec_md": "# 收藏架规约\n\n展示全部收到的唱片。"}},
    {"op": "link_screen", "data": {"screen_id": "vault", "implements_features": ["feat-vault"], "touches_entities": ["song-gift"]}},
    {"op": "upsert_edge", "data": {"from_screen": "home", "to_screen": "vault", "trigger": "进入收藏架", "kind": "primary"}}
  ]
}
```

## 二、细粒度原子写操作与乐观并发

日常增量演进携带 `expected_rev`（取自上次读取的 `ProductProject.rev`）；遇到 `409 Conflict` 必须重新读取合并后再提交。仅 0→1 初始化时使用整块 `set-concept` / `set-features` / `set-architecture` / `set-flow`。

| 领域资源 | CLI 原子命令 | REST 原子端点（支持 `expected_rev`） |
|---|---|---|
| 视觉参考与切片 | `genimages references list\|add\|remove` | `GET\|POST /api/references` · `PATCH /api/references/<id>` · `POST /api/references/<id>/crop` · `POST /api/references/<id>/capture` · `DELETE /api/references/<id>` |
| 迭代容器 | `genimages product iteration <id> --add\|--update\|--activate ...` | `POST /api/products/<id>/iterations` · `PATCH\|DELETE /api/products/<id>/iterations/<iter_id>` |
| 反馈闭环 | `genimages product feedback <id> --add\|--status\|--promote ...` | `POST /api/products/<id>/feedbacks` · `PATCH\|DELETE /api/products/<id>/feedbacks/<fb_id>` · `POST /api/products/<id>/feedbacks/<fb_id>/promote` |
| 探索与晋升 | `genimages product explore <id> --add\|--update\|--decide [--promote-to-screen <sid>]` | `POST /api/products/<id>/explorations` · `PATCH\|DELETE /api/products/<id>/explorations/<topic_id>` · `POST /api/products/<id>/explorations/<topic_id>/decide` |
| 功能 / 实体 | `genimages product feature\|entity <id> --add\|--update\|--delete ...` | `POST /api/products/<id>/{features,entities}` · `PATCH\|DELETE /api/products/<id>/{features,entities}/<rid>` |
| 规则 / 旅程 | `genimages product rule\|journey <id> --add\|--delete ...` | `POST\|PATCH\|DELETE /api/products/<id>/{rules,journeys}[/:rid]` |
| 页面与活原型 | `genimages product screen <id> --add\|--update\|--delete [--prototype-html @file]` | `POST /api/products/<id>/screens` · `PATCH\|DELETE /api/products/<id>/screens/<sid>` |
| 活体组件沙盒 | `genimages product component <id> --add\|--update\|--delete [--preview-html @file]` | `POST /api/products/<id>/components` · `PATCH\|DELETE /api/products/<id>/components/<cid>` |
| 协作与删除 | `genimages product thread\|decision\|proposal <id> ...` · `genimages product delete <id>` | `POST\|PATCH /api/products/<id>/{threads,decisions,proposals}` · `DELETE /api/products/<id>` |

补充读命令、影响面与 Schema 自查：
```bash
genimages product show <project_id> --view summary [--sections concept,features,flow] --dir <workspace-dir>
genimages product impact <project_id> --ref feature|entity|screen|feedback|topic:<id> --dir <workspace-dir>
genimages schema changeset && genimages schema product-project && genimages schema iteration && genimages schema feedback
genimages schema feature-space && genimages schema domain-architecture && genimages schema design-system && genimages schema collab
```

- **反馈转化**：`genimages product feedback <project_id> --promote <fb_id> --target topic|feature --dir <workspace-dir>`
- **探索拍板与晋升**：`genimages product explore <project_id> --decide <topic_id> --option <opt_id> [--promote-to-screen <sid>] --dir <workspace-dir>`
- **协作挂载点（`target_ref`）**：`concept` / `feature:<id>` / `entity:<id>` / `screen:<id>#spec` / `screen:<id>#wireframe` / `edge:<id>` / `system`

## 三、跨层一致性门禁（`LINT-001`~`016`）

运行 `genimages product lint <project_id> --dir <workspace-dir>`（`GET /api/products/<id>/lint`）：

- **Errors（必须清零）**：
  - `LINT-001`：已拍板议题 `chosen_option_id` 必须命中 `options`
  - `LINT-002`：实体关系目标必须存在
  - `LINT-003`：状态机 `initial/from/to` 必须在 `states` 中声明
  - `LINT-004`：页面 `implements_features` / `touches_entities` 引用必须存在
- **Warnings（逐条审视）**：
  - `LINT-005`：MVP 功能至少被 1 屏承载
  - `LINT-006`：实体至少被 1 屏使用
  - `LINT-007`：非 `anchor` 屏至少 1 条入边
  - `LINT-008`：旅程步骤 `screen_id` 存在
  - `LINT-009`：MVP 功能有 `acceptance_criteria`
  - `LINT-010`：P0/P1 新反馈已分诊
  - `LINT-011`：探索议题不少于 2 个方案
  - `LINT-012`：多页图谱中 `anchor/companion` 屏有出边
  - `LINT-013`：MVP 存在时 `anti_goals` 非空
  - `LINT-014`：页面有 `user_goal` 且旅程 1–6 步
  - `LINT-015`：数据屏声明非默认态（`loading/empty/error`）
  - `LINT-016`：MVP 页面非空（有 `spec_md` 或 `wireframe`）

## 四、阶段 2 PRD 与多屏套件命令 + 交互本体骨架

```bash
genimages prd set --group <visual-group> --json @prd.json --dir <workspace-dir>
genimages prd lint --group <visual-group> --scene-graph .pm/ux-scene-graph.yaml --dir <workspace-dir>
genimages suite plan --group <visual-group> --only-missing --dir <workspace-dir>
genimages suite run --group <visual-group> --only-missing --dir <workspace-dir>
genimages suite audit --group <visual-group> --dir <workspace-dir>
genimages product status --group <visual-group> --dir <workspace-dir>
ux-walkthrough lint .pm/ux-scene-graph.yaml
```

最小合法 `.pm/ux-scene-graph.yaml` 骨架（`patterns` 使用小写 slug 如 `card_grid` / `empty_and_edge_state`）：
```yaml
version: 3
app_name: MyProduct
app_url: [http://127.0.0.1:4173/](http://127.0.0.1:4173/)
user_needs:
  - id: primary_task
    title: 核心高频诉求
scenes:
  - id: home
    name: 主视图
    kind: primary_scene          # primary_scene | modal_scene | inline_disclosure | edge_state
    hosts_needs: [primary_task]
    patterns: [card_grid, empty_and_edge_state]
    components:
      - id: main_bar
        role: toolbar            # content_hero | navigation | toolbar | inspector | composer | feedback
        affordances:
          - ux_id: home.main_bar.reset
            action_type: filter_view   # navigate | disclose | mutate | filter_view | copy_export
            disclosure: always_visible # always_visible | hover_reveal | popover_menu | inline_disclosure | shortcut_only
```
