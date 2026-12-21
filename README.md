# genimages 2.3

面向 Agent 与设计师的结构化图像生成、自动切图、精灵抠图、GIF 合成与局域网 Studio 画廊 2.0。
外部契约极简（仅声明意图与数量），网格排布、超大数量自动分片、浅色主体自动选底、Anchor 风格锁定、背景抠图与帧对齐全部封装在底层内部。

## 安装

### 使用 `uv tool`（推荐）

```bash
# 安装最新主干版本
uv tool install git+[https://github.com/aigotowork/genimages](https://github.com/aigotowork/genimages)

# 或锁定指定发布版本
uv tool install git+[https://github.com/aigotowork/genimages@v2.3.0](https://github.com/aigotowork/genimages@v2.3.0)

# 升级
uv tool upgrade genimages
```

### 本地开发安装

```bash
uv venv && uv pip install -e ".[dev]"
ln -sf "$(pwd)/.venv/bin/genimages" ~/.local/bin/genimages
```

## 配置

默认配置文件路径为 `~/.config/genimages/config.toml`（可通过 `GENIMAGES_CONFIG` 或 `--config` 覆盖）：

```bash
# 生成配置模板
genimages config init

# 查看当前生效配置（api_key 自动脱敏）
genimages config show
```

`~/.config/genimages/config.toml` 示例：

```toml
[provider]
base_url = "[https://api.example.com/v1](https://api.example.com/v1)"
api_key = "your-api-key"
# 可选默认项：
# default_model = "gpt-image-2.6-flare"
# poll_interval = 10.0
# timeout = 1200.0

[gallery]
host = "0.0.0.0"
port = 8765
# 留空自动探测本机局域网 IP
lan_ip = ""
```

也可通过环境变量临时覆盖：`GENIMAGES_BASE_URL`、`GENIMAGES_API_KEY`（兼容 `OPENAI_BASE_URL` / `OPENAI_API_KEY`）。

## 快速上手

### 1. App 原型模式（审美导演 + 主屏锚点 + 多风格探索 + 4K 设计系统）

所有模式均支持直接写 `prompt` 表达具体视觉与内容意图，`--context` 仅作背景理解（不替代 `prompt`）。

```bash
# A. 旗舰主屏 + 指定锚点屏 + 独立组件状态板 + 4K 设计系统
genimages gen "极简浅色系冥想 App，温暖自然光呼吸感、圆润留白卡片、柔和鼠尾草绿强调色" \
  --context "面向都市上班族的 5 分钟快速正念工具" \
  --group "冥想App-V2" \
  --app-proto='{
    "one-image-per-screen": true,
    "design-system": true,
    "anchor-screen": "home",
    "aesthetic": "organic-calm",
    "screens": {
      "home": {
        "desc": "首页：顶部问候、今日推荐冥想主视觉大卡、2x2快捷练习网格、底部TabBar",
        "blocks": {"hero": {"desc": "今日推荐主卡", "states": ["default", "playing", "loading"]}}
      },
      "player": {"desc": "冥想播放页：沉浸式自然光呼吸圆环、倒计时与音景切换"}
    }
  }'

# B. 基于已有主 UI 风格参考图，并发扩展更多页面
genimages gen "冥想 App 二级页面" --app-proto='{
  "one-image-per-screen": true,
  "with-block-states": false,
  "style-ref": "./chosen_home.png",
  "screens": {"stats": {"desc": "正念统计页"}, "profile": {"desc": "个人中心"}}
}'

# C. 多风格并行探索（每种风格独立生成一套完整页面与设计系统）
genimages gen "都市 5 分钟冥想 App" --app-proto='{
  "one-image-per-screen": true,
  "with-block-states": false,
  "style-variants": ["organic-calm", "editorial-swiss", "dark-studio"],
  "screens": {"home": {"desc": "首页"}, "player": {"desc": "播放页"}}
}'
```

### 2. 精灵素材模式（超 20 个自动分片锁定风格，浅色主体自动切绿幕抠图）

```bash
genimages gen "2.5D 治愈系魔法药水与背包道具图标，统一柔光顶视角" \
  --group "RPG道具包" \
  --spirits-assets='{"count": 20, "style-ref": "./style.png"}'
```

### 3. 精灵 GIF 动效模式（保留轨迹对齐 + 坏帧剔除 + Ping-Pong + 透明 GIF/WebP）

```bash
genimages gen "Q 版橘猫原地开心跳跃循环动作，侧面视角，风格清新" \
  --group "宠物动效" \
  --spirits-gif='{"frames": 16, "same-first-last": true, "delay": "40ms"}'
```

### 4. 启动局域网交互画廊 2.0

```bash
genimages --gallery='{"port": 8765, "dir": "./output"}'
# 局域网访问：http://<LAN_IP>:8765
```

点击卡片图片进入连续看图，按 `←` / `→` 切换。按 `D` 查看任务详情，`Esc` 返回原队列和序号。输入框聚焦时，第一次 `Esc` 只退出输入。GIF 编辑至少保留一帧，未合成的修改会在退出前请求确认。

在画布按 `F` 适应可视区。单击选参考，双击看图或进入子画布。整包参考使用首图，指定素材可从子画布看图器加入。素材的「+集」支持连续切换多个精选集。

`GET /api` 列出接口；`PATCH /api/groups/<group_id>` 与 `PATCH /api/boards/<board_id>` 支持部分更新 `name`、`description`、`color`。精选集按 `run_id` 和 `artifact_id` 标识成员。

### 5. Agent 高效协作命令

```bash
genimages schema                                      # 机器可读 JSON Schema
genimages gen ... --dry-run                           # 零成本预览分阶段计划
genimages gen ... --ref-run <run_id>                  # 继承已有运行的设计系统或锚点风格
genimages resume <run_id> --dir ./output              # 失败/中断断点续跑
genimages reprocess <run_id> --delay 30ms --ping-pong # 离线调参重切图/重合成
genimages runs --status approved --boards             # 直接获取用户审阅通过与精选集资产路径
```

## 许可协议

本项目采用 [PolyForm Noncommercial License 1.0.0](LICENSE)（非商用许可协议）。
