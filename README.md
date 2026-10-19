# Cost Calculator

一个 Chrome 插件（Manifest V3）：在配置的网站上自动识别页面中形如 `20.5k prefill · 23.6k cached · 163 decode` 的 token 统计信息，并在原文下方以徽标（badge）形式展示按单价计算的总成本（¥）。

## 当前能力

- 按站点规则（支持 `*` 通配符，每行一条）启用探测，默认 `*.kimi.com`、`*.kimi.team`
- 自动提取 prefill / cached / decode token 数（支持 `k` 千位后缀）
- 按「每 100 万 tokens」单价计算并展示 total_cost：
  `total_cost = (prefill 单价 × prefill tokens + cache 单价 × cached tokens + decode 单价 × decode tokens) / 1000000`
- 页面动态更新（MutationObserver）时自动补挂徽标；修改单价后已展示的徽标即时刷新

## 安装方式

1. 打开 Chrome，进入 `chrome://extensions`
2. 打开右上角的“开发者模式”
3. 选择“加载已解压的扩展程序”，选择当前目录

## 配置

点击工具栏图标打开弹窗，点「Settings」进入设置页（或右键扩展图标 → 选项）：

- **Token 统计探测网站**：每行一个站点规则，如 `*.dev.kimi.team`；留空表示关闭
- **prefill / cache / decode price**：单价，单位为每 100 万 tokens
