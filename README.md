# Magpie Connector

在 OpenChamber 中使用 [Magpie](https://usemagpie.ai) 网关的 Codex 模型，管理模型并查看用量。此项目为独立社区扩展。

[从 Git 安装](#从-git-安装) · [模型与额度](#模型与额度) · [侧栏和 Usage 设置](#侧栏和-usage-设置)

![Magpie Connector 扩展页显示每日调用热力图、Usage 和模型列表](docs/screenshots/extension.webp)

截图使用模拟网关和示例数据。实际模型、权限和额度取决于你的 Key。

# 从 Git 安装

使用支持扩展页面、插件选项和本地服务的 OpenChamber 桌面版或 Web 服务端，建议 2.11.0 及以上，并使用 OCB 管理的本地 OpenCode。安装前先停用同 ID 的路径安装，保留原目录以便切回。

1. 在 **Settings → Extensions** 中选择从 Git 添加，粘贴以下地址。

   ```text
   https://github.com/ChangeHow/magpie-connector.git
   ```

2. 审核并启用 OpenCode 插件和本地服务。在 **Settings → Extensions → Magpie Connector → Plugin options** 中，先填写 **Gateway URL**，再填写 **API Key**。按回车或移开焦点保存每个字段。需要支持秘密存储的 OCB 内置 OpenCode 环境。
3. 插件自动获取模型。在 **Extension pages → Magpie Connector** 查看和管理模型，在 **Settings → Usage** 查看用量。

![扩展详情的 Plugin options 中提供 Gateway URL 和 API Key](docs/screenshots/options.webp)

网关支持 HTTP 和 HTTPS，域名和 IP 地址均可，例如 `http://gateway.example.com:3425/v1`。省略 `/v1` 时会自动补全。地址相对于运行 OpenCode 的机器。HTTP 会明文传输 Key 和请求内容，请仅在可信网络中使用。

**从 1.2.0 升级**：在 Plugin options 重新填写地址和 Key。已有模型偏好继续保留。更换网关前先清除旧 Key，再保存新地址和新 Key。

OpenChamber 将 Key 作为秘密选项保存。网关验证通过后，插件还会将 Key 保存到 OpenCode 原生凭据中，供模型请求使用。清除选项会停止注册模型，但不会删除 Providers 中的凭据。要撤销访问，请一并清理对应凭据，并在网关端撤销 Key。

# 模型与额度

- 扩展页顶部的日历按网关当地日期显示近 53 周的调用次数，每列从周日开始。方格和间距随窗口宽度调整，窄屏也能一次看到全部 53 周。悬停查看日期、Token 用量和调用次数。缺失记录标为「暂无数据」，不计作零次调用。
- 下方的 Usage 显示套餐、剩余额度、今日消费和 Token。缺少 5 小时额度时，该栏显示「不可用」。输出速度取今日有记录请求的中位数，首 Token 等待时间取平均值；缺少测速数据时显示 `—`。点击「每日调用」或「Usage」标题旁的刷新按钮，可单独更新对应区域。
- 插件读取 `/v1/models`，仅注册 `codex/` 路由。Fast、Ultrafast 和推理选项取决于本地 OpenAI 模型目录。新路由暂用保守的通用参数。
- 连接时自动加载模型。网关增减模型后，点击模型计数旁的刷新图标更新列表。用眼睛按钮隐藏或恢复模型，铅笔按钮可编辑名称和上下文。隐藏后该模型停止在此插件中注册，可能影响使用该模型的会话。恢复默认可清除名称和上下文覆盖。
- 401 或 403 时请检查 Key 和访问范围。未开放 Quotas 时，原生 Usage 仍可显示有权读取的今日统计。可请管理员在 Magpie 的 Gateway keys 中为此 Key 开启 Quotas。

参阅 Magpie 的[额度说明](https://usemagpie.ai/docs/zh/quota)与[用量说明](https://usemagpie.ai/docs/zh/usage)。

<details>
<summary>查看模型设置、隐藏模型和窄窗口截图</summary>

![编辑模型显示名称和上下文上限](docs/screenshots/extension-editor.webp)

| 自定义名称、上下文及隐藏模型 | 窄窗口 |
| --- | --- |
| ![隐藏已改名的模型后，仍保留 300K 上下文设置](docs/screenshots/extension-hidden.webp) | ![窄窗口中的模型列表](docs/screenshots/extension-narrow.webp) |

</details>

# 侧栏和 Usage 设置

在 **Settings → Usage → Magpie Connector** 勾选 **Show in work status panel**，就能在对话侧栏查看用量。选用 Magpie 模型时，Usage 标题显示对应的用量摘要，展开后可查看各时间窗口的剩余额度。

在 **Settings → Usage** 左侧可以切换「已用／剩余」和「重置时间／倒计时」。这些设置对所有提供商生效。若列表中没有 Magpie Connector，请在 **Settings → Extensions** 确认扩展已启用并已批准本地服务权限。

设置页标题下方显示网关返回的已识别 Codex 套餐。5 小时和每周额度来自最近使用的 Codex 订阅；今日估算费用、调用次数和输入／输出 Token 来自当前 Key 有权查看的请求记录，可能包含其他模型。

从 1.2.1 或 1.2.2 升级后，请在 Extensions 重新批准扩展权限。OCB 通过 `magpie-connector` 将用量与当前模型关联，同时会把该提供商的 OpenCode 凭据交给扩展服务。服务仍通过插件查询用量。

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
