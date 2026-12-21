# 第 3 轮盲审报告（Round 3 Audit）

## 实测验证（390×844 触屏视口）
- 新产物 `index-Bg6E0pDH.js` 加载正常，零控制台报错。
- 看图器侧向导航按钮在沉浸态正确设置 `inert` 与 `aria-hidden`；左滑切图（`1 / 109` → `2 / 109`）正常。

## 代码与边界缺陷清单（0 P0 / 2 P1 / 2 P2）

### P1（高优先级）
1. **`GalleryViewer.tsx:303` / `useMediaStageGestures.ts:172-181`**：`suspend()` → `resume()` 会恢复 `viewerStore.zoomed = true`，但 `useMediaStageGestures` 在 `enabled` 切换时复位为 1× 且 `reportScale(1)` 因 `lastReportedScaleRef === 1` 跳过回调，导致缩放按钮卡在激活态 `1.0×` 且舞台显示 `cursor-grab`。应在 `resetTransform` 中强制触发 `onScaleChange(1)` 同步清零 `zoomed`。
2. **`GalleryViewer.tsx:534`**：舞台背景使用 `dark:bg-[#171614]`，在 Tailwind v4 默认按 `prefers-color-scheme` 生效，忽略应用内 `data-theme="dark"|"light"` 切换。应改用 CSS 变量 `bg-[var(--bg)]`。

### P2（性能与无障碍）
3. **`CanvasStudio.tsx:260`**：`useLayoutEffect` 依赖 `fitView`（依赖 `positionedNodes`），拖拽节点时每帧重建 `ResizeObserver` 并更新 `safeArea`。应改为通过 `positionedNodesRef.current` 读取节点并在 `setSafeArea` 值未变时短路。
4. **`Sidebar.tsx:245`**：移动端收起态 `<aside>`（`-translate-x-full`）仍可被键盘/读屏聚焦。应在收起态加 `max-md:invisible`。
