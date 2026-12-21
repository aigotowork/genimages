# M14 架构决策记录（Decisions）

## D-1：平台绝不内置 `vision-llm`，坚持「平台确定性底座 + 外部 Agent 原生操作」
- **背景**：先前草案曾考虑在 `genimages` 内接入多模态视觉模型做后台自动打标。
- **决策**：彻底放弃平台内置 LLM 运行时。平台只提供确定性的 `annotate pending`（Pull）和 `annotate set`（Push）协议；看图理解、标签提炼、外部参考语法抽取全部交由外部主控/协作 Agent 凭原生能力按 Skill 执行。
- **理由**：避免平台维护模型密钥/提示词/重试的隐形 Agent 运行时负担；随外部 Agent 模型升级，整套体系的打标和采集质量自动提升且上下文完全打通。

## D-2：外部参考图采集（`catalog ingest`）强制 `allow_as_explore_ref=False`
- **决策**：所有通过 `catalog ingest` 导入的外部设计/摄影/海报图，只作为 `mood_card` 视觉标本和 5 维语法来源，默认严禁在探索期作为生图参考图传入（`allow_as_explore_ref=False`）。
- **理由**：防止探索期被外部参考图骨架绑架或引发抄袭风险，只吸收其材质、光影、排印与空间语法。

## D-3：`VisualRoleModal` 区域画框与文本契约双向同步
- **决策**：在 `VisualRoleModal` 新增可视化拖拽画框组件 `RegionBoxEditor`，直接与现有 `regionsText`（`id:kind:x,y,w,h`）双向同步。
- **理由**：既让人类能在 4K 预览图上零摩擦框选 `hero_title` / `hero_plate` / `chrome`，又保留纯文本粘贴与键盘无障碍操作能力，不破坏现有单测与 API 契约。
