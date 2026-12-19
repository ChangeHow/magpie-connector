# Magpie Connector

在 OpenChamber 中使用 [Magpie](https://usemagpie.ai) 网关的 Codex 模型，查看 Key 权限和用量。此项目为独立社区扩展。

[从 Git 安装](#从-git-安装) · [模型与额度](#模型与额度) · [侧栏和 Usage 设置](#侧栏和-usage-设置)

![Magpie Connector 扩展页显示网关账户、Key 权限和可用模型](docs/screenshots/extension.webp)

截图使用模拟网关和示例数据。实际模型、权限和额度取决于你的 Key。

# 从 Git 安装

使用支持扩展页面、插件选项和本地服务的 OpenChamber 桌面版或 Web 服务端，建议 2.11.0 及以上，并使用 OCB 管理的本地 OpenCode。安装前先停用同 ID 的路径安装，保留原目录以便切回。

1. 在 **Settings → Extensions** 中选择从 Git 添加，粘贴以下地址。

   ```text
   https://github.com/ChangeHow/magpie-connector.git
   ```

2. 审核并启用 OpenCode 插件和本地服务。服务可读取 `magpie-connector` 的凭据，用于原生 Usage。安装包已经构建完成。
3. 从 **Extension pages → Magpie Connector** 打开扩展页。首次打开会自动配置服务数据目录，无需手填。
4. 输入 **Gateway URL** 和 **API Key**，点击 **Connect**。例如 `https://gateway.example.com/v1`。省略 `/v1` 时会自动补全。本机可使用 `http://127.0.0.1:3425/v1`，其他地址需要 HTTPS。地址相对于运行 OpenCode 的机器。

只连接可信网关。验证通过的 Key 由 OpenCode 管理。更换地址时需要重新输入 Key。扩展数据目录保存网关地址、凭据匹配摘要和模型偏好。升级会保留该目录，移除扩展可能清除这些设置。要撤销访问，请同步检查 Providers 中保存的凭据，并在网关端撤销 Key。

# 模型与额度

- 连接后读取 `/v1/models` 和 `/v1/magpie/limit`。仅注册 `codex/` 路由。Fast、Ultrafast 和推理选项取决于本地 OpenAI 模型目录。新路由暂用保守的通用参数。
- 每 10 分钟刷新模型，也可在扩展页手动刷新。用眼睛按钮隐藏或恢复模型，设置按钮可调整名称和上下文。隐藏后该模型停止在此插件中注册，可能影响使用该模型的会话。恢复默认可清除名称和上下文覆盖。
- 扩展页首次展开「额度与今日用量」时才读取统计。侧栏原生 Usage 独立刷新。若找不到卡片，请在 Usage 设置中启用 Magpie Connector。
- **未开放 Quotas** 表示无法查询订阅额度和重置时间。扩展页此时只显示权限提示，侧栏 Usage 仍可显示有权读取的今日统计。可请管理员在 Magpie 的 Gateway keys 中为此 Key 开启 Quotas。Key 预算与订阅额度独立。
- **权限未知** 表示网关没有提供相应信息。401 或 403 时请检查 Key 和访问范围。若插件未就绪，请确认已启用服务和插件，并使用由 OCB 管理的 OpenCode。

参阅 Magpie 的[额度说明](https://usemagpie.ai/docs/zh/quota)与[用量说明](https://usemagpie.ai/docs/zh/usage)。

<details>
<summary>查看扩展页的额度、权限和模型设置截图</summary>

| 展开额度与今日用量 | Key 未开放 Quotas |
| --- | --- |
| ![展开后显示 5 小时和周额度、重置时间及今日统计](docs/screenshots/extension-usage.webp) | ![未开放 Quotas 时仅显示一行权限提示](docs/screenshots/extension-limited.webp) |

| 自定义名称、上下文及隐藏模型 | 窄窗口 |
| --- | --- |
| ![隐藏已改名的模型后，仍保留 300K 上下文设置](docs/screenshots/extension-hidden.webp) | ![窄窗口下按行展示账户权限](docs/screenshots/extension-narrow.webp) |

</details>

# 侧栏和 Usage 设置

在 **Settings → Usage → Magpie Connector** 勾选 **Show in work status panel**，就能在对话侧栏查看用量。折叠时显示摘要，展开后可查看各时间窗口的剩余额度。

| 侧栏展开 | 侧栏折叠 |
| --- | --- |
| ![侧栏显示剩余额度、今日消费和 Token 统计](docs/screenshots/sidebar.webp) | ![折叠的 Usage 显示 5 小时额度摘要](docs/screenshots/sidebar-compact.webp) |

![Usage 设置页中的侧栏开关、额度进度条与重置时间](docs/screenshots/usage.webp)

<details>
<summary>查看未开放 Quotas 和关闭侧栏显示时的效果</summary>

未开放 Quotas 时，侧栏和 Usage 设置页仍可显示 Key 有权读取的消费统计。

![未开放 Quotas 时侧栏仅显示今日消费和 Token 统计](docs/screenshots/sidebar-limited.webp)

![Usage 设置页提示额度访问被拒绝并保留今日统计](docs/screenshots/usage-limited.webp)

取消勾选后，仍可在 Usage 设置页查看额度。

![关闭侧栏显示后 Usage 设置页仍显示完整统计](docs/screenshots/usage-off.webp)

</details>

# 更新与贡献

Git 安装默认跟随 `main`。在 Extensions 检查更新，发现较高版本后点击 Update。固定到标签的安装需要手动更换来源才能跟进新版。

参阅[版本记录](CHANGELOG.md)、[贡献指南](CONTRIBUTING.md)和[安装源维护流程](AGENTS.md)。代码采用 [MIT](LICENSE) 许可，图标和 SDK 归属见[第三方声明](THIRD_PARTY_NOTICES)。
