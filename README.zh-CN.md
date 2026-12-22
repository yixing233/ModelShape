# ModelShape

[English](README.md) · [Magpie](https://github.com/yetone/magpie) · [Dubias](https://github.com/Ikaleio/dubias) · [ModelPrism HuePrint](https://github.com/SoraStr/ModelPrism)

Magpie 大模型身份核查页面插件 **ModelShape** v0.2.0 通过 Magpie 网关对所选模型采样，支持 **Dubias 数字指纹** 与内置 **[ModelPrism HuePrint](https://github.com/SoraStr/ModelPrism)** 光谱指纹双引擎检测，展示候选排名与验证报告，支持参考库已下载状态、显式检查更新、最近收录/更新模型展示、Magpie 厂商图标、本地历史记录与 JSON 导出。支持 OpenAI Responses、OpenAI Chat Completions、Anthropic Messages 和 Google Gemini `generateContent` 协议。候选排名仅为核查证据，不能单独证明模型身份。

本项目基于 MIT 许可的 [KaranocaVe/magpie-fingerprint](https://github.com/KaranocaVe/magpie-fingerprint) 改进而来。为保持兼容，`MAGPIE_FINGERPRINT_*` 环境变量、默认数据目录 `magpie-fingerprint` 与导出 schema `magpie-fingerprint/v1` 均保持不变。第三方声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 主要特性

- **双引擎无跳变切换**：统一参考库状态栏与配置面板结构，在「数字指纹」（3 条多语言挑战）和「光谱指纹」（快速 30 次英文请求 / 标准 60 次中英文请求）间切换时布局稳定不跳变；光谱指纹空闲态提供 30/60 占位色块预览。
- **参考库状态与更新检测**：离线读取本地 `reference.bin` 元数据展示模型数量、构建日期与已下载状态；提供显式「检查更新」（仅拉取 `bundle.json`），检测到新版本时展示「有可用更新」及新增/样本更新/移除模型预览；展开面板可查看最近更新差异或最新收录的模型。
- **厂商/模型图标全覆盖**：内置 37 个来自 Magpie 的 LobeHub SVG 图标，按模型名优先匹配，正确适配深浅主题（修复内联 SVG data URI 下单色 `mask-image` 显示异常），覆盖结果页、模型选择器、参考库标签与历史记录。
- **界面优化**：简化顶栏品牌展示；重构「关于」页为等宽概览 + 双引擎对比 + 三列链接卡片结构；支持宿主主题/语言跟随、键盘导航与窄屏布局。

## 安装

需要支持 `page.service` 的 Magpie（由 Magpie 托管 Bun 运行时）。

- **插件市场**：在 Magpie **Plugins › Discover** 中搜索 **ModelShape** 并安装。
- **CLI（从 GitHub 安装）**：

```sh
magpie plugin add github:yixing233/ModelShape
```

- **本地目录安装**（在含 `package.json`、`dist/` 和 `page/` 的目录下）：

```powershell
# PowerShell
magpie plugin add (Resolve-Path .).Path
```

```sh
# POSIX
magpie plugin add "$PWD"
```

启用后，从侧栏 **Plugins › ModelShape** 或提供商菜单中的 **使用 ModelShape 检测** 进入。

默认值：

- 服务：`http://127.0.0.1:4398`
- 数据：`<XDG_CONFIG_HOME 或 ~/.config>/magpie/magpie-fingerprint`
- Magpie 网关：`http://127.0.0.1:3425`

## 开发

在仓库根目录使用 Bun 1.4.2+：

```sh
bun install --frozen-lockfile
bun run check
```

`bun run check` 依次执行类型检查、构建（生成 `dist/ui/`、`dist/plugin.js` 与 `dist/cli.js`）和测试。`bun run dev` 启动开发服务，`bun start` 运行构建产物。选项、网关认证、`magpie web`、环境变量和本地参考库配置见 [integration.md](integration.md)。

## 隐私与限制

打开或刷新页面不会自动联网下载参考库。仅点击「下载参考数据」「更新参考数据」或「检查更新」时，插件才会连接 Dubias 参考源（主源 `https://lm.ikale.io/data/`，备用源 `https://cdn.jsdmirror.com/npm/lmfpd-data@latest/`）。这些域名会看到客户端 IP；请求不携带任何提供商凭证、模型标识、提示词或回答。HuePrint 使用内置参考库，无需外部下载。两种方法的报告均不构成模型身份凭证。

## 许可证

采用 MIT 许可证。第三方声明与上游致谢见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
