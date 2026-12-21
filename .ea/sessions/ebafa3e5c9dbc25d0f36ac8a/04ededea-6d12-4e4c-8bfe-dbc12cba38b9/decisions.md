# 架构决策记录（Decisions）

## ADR-1: 手势引擎选型 — 自研零依赖 Pointer Events 领域模型 vs 第三方手势/灯箱库

- **背景**：`web/` 基于 React 19 + Tailwind CSS v4 + Zustand + Radix Dialog，图片查看器深度集成了审阅（通过/驳回）、画布参考切换、设计角色绑定、底色切换、`suspend/resume` 跳转 Run 详情及 `useKeyScope` 快捷键；无限画布已有自定义节点拖拽/框选/平移逻辑。
- **备选方案**：
  1. 引入 `yet-another-react-lightbox` / `photoswipe`：与现有业务工具栏、透明底色、`suspend/resume` 耦合成本高，且无法复用至无限画布。
  2. 引入 `@use-gesture/react` + `@react-spring/web`：增加包体积，且 React 19 peer dependency 生态存在兼容隐患；在 `CanvasStudio` 现有原生 Pointer 事件体系中引入两套事件层会增加冲突。
  3. **选定方案**：基于标准 W3C Pointer Events 构建纯函数数学领域层（`viewportTransform.ts` + `canvasPinch.ts`）+ rAF 直接驱动 GPU transform 的轻量 Hook（`useMediaStageGestures.ts`）。
- **收益**：零新增依赖、60fps 无 React 重渲染开销、纯数学逻辑 100% 单元测试覆盖、看图器与画布共享同一套坐标变换原语。

## ADR-2: 看图器流畅度根因治理 — rAF 直写 Transform 替代 React State 逐帧渲染

- **背景**：`GalleryViewer.tsx` 包含顶部工具栏、审阅状态、角色菜单、底部胶片条等大量节点。若在 `pointermove` 中 `setState({ x, y, scale })`，移动端每次触控采样（60–120Hz）都会触发整棵树 diff。
- **决策**：手势进行中将临时变换保存在 ref，通过 `requestAnimationFrame` 直接更新 `trackRef` / `activeImgRef` / `backdropRef` 的 `style.transform` 与 `style.opacity`；仅在手势结束（或跨越缩放态阈值 `scale > 1.02`）时同步轻量状态到 React/Zustand。

## ADR-3: 缩放态与滑屏切图的手势优先级划分

- **决策**：
  - `scale <= 1.02`（适应屏幕态）：横向拖动锁定为 `swipe-x`（3-slot 滑轨跟手切图），向下拖动锁定为 `dismiss-y`（下拉关闭）。
  - `scale > 1.02`（放大细节态）：单指拖动锁定为 `pan`（图片内平移 + 边界橡皮筋阻尼），不触发误切图或误关闭；双击或点击缩放 pill 一键复位。
  - 任意时刻双指按下立即无缝进入 `pinch`（捏合缩放 + 双指中点平移），单指松开后平滑重设基点。

## ADR-4: 触屏交互防误触（Tap vs Drag / Close）

- **决策**：
  - 看图器舞台不再用 `onClick={close}`（移动端滑动结束极易误触关闭），改为：单指轻触切换沉浸态（隐藏/显示顶栏与底栏），双击以落点为锚点缩放/复位，下拉手势或关闭按钮/`Esc` 关闭。
  - 无限画布节点拖拽对 `pointerType === 'touch'` 采用 `8px` slop 阈值（鼠标保持 `2px`），避免手指轻点选中节点时意外拖偏。
