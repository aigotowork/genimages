# 第 4 轮盲审报告（Round 4 Audit）

## 实测验证（390×844 触屏视口）
- 新产物 `index-Dpug5uWZ.js` 加载正常，零控制台报错。
- 侧边栏收起态 `visibility: hidden` 生效。
- 看图器舞台背景随 `data-theme` 正常切换（`rgb(239, 237, 232)` / `rgb(23, 22, 20)`）。
- 左滑切图（`1 / 109` → `2 / 109`）正常。

## 代码与边界缺陷清单（0 P0 / 0 P1 / 3 P2 — Clean）

### P2（非阻断优化项）
1. **`web/src/shared/ui/ModalShell.tsx:71`**：遮罩层硬编码 `bg-[#2a2620]/32`，深色模式下略偏亮，后续可统一用主题 scrim 变量。
2. **`web/src/features/sidebar/Sidebar.tsx:241`**：移动端侧边栏遮罩硬编码 `bg-[#2a2620]/35`，同上。
3. **`web/src/features/canvas-studio/CanvasStudio.tsx:496`**：`beginCanvasPinch` 在拖拽 `task` 卡片中途切入双指捏合时未 flush 该任务卡片位置（节点拖拽已 flush）。
