# 开发边界

Magpie Connector 是独立的 OpenChamber 扩展。Gateway URL 和 API Key 在扩展详情的 `contributes.opencodePlugin.options` 配置，Key 必须声明为 secret。`contributes.page` 只管理模型，侧栏只通过原生 Usage 展示用量。不要添加管理侧栏，也不要改宿主代码、用户正在使用的安装目录或本地配置。

- 保持 `magpie-connector` ID 稳定。`plugin/index.js` 读取 options，向 OpenCode 注册验证通过的凭据。`service.js` 转发模型操作和原生 Usage 请求，页面和模型元数据不得包含 Key。
- 连接时只读取模型。`usage.js` 为原生 Usage 读取订阅额度和消费统计。Quotas 未授权时仍可展示有权读取的今日消费。
- 不复制原安装目录。只引入必要源码和有授权的素材。禁止提交私有 URL、Key、账户标识、日志、本机路径、真实截图和 `gateway.local.json`。示例与测试只用合成数据。不要记录请求正文或凭据。

# 交互与截图验收

默认假设 OCB 宿主实现正常。测试聚焦插件逻辑与用户交互，无需启动完整宿主或复刻它的行为。

- 配置页挂载 OCB 的 `ExtensionPluginOptionsSection` 和实际清单字段。对扩展页只模拟 SDK 主题、页面上下文和服务调用边界，加载实际的 `page/index.html`、`page/app.js` 与样式。使用合成网关响应和隔离凭据，操作真实控件。在 Chromium 的 `sandbox="allow-scripts"` 中验证模型编辑，不依赖表单提交。
- 对侧栏只模拟容器宽度、主题、Usage 数据与必要的 store。从实际清单读取 `quota.providers`，将插件产生的结果交给 OCB 的 `WorkStatusUsageSection` 原组件渲染，核对选中 Magpie 模型时的标题摘要。缺少宿主源码时明确说明，不能用手绘卡片冒充实际效果。
- 检查模型显隐时，同时打开多个 OpenCode 目录，在每个目录核对实际模型列表。
- 验收用量展示时，把扩展页、侧栏和 Settings → Usage 放在同一组截图中，按位置切换。设置页挂载 OCB 的 `UsagePage` 和 `UsageCard`，检查有无 Quotas 权限及切换侧栏显示选项时的效果。
- 按渲染位置、交互时机和场景截图给用户验收。覆盖首次配置、Key 失效与更换、模型编辑及隐藏恢复。侧栏分别展示折叠、展开、部分数据可用。改动只涉及部分行为时，选择相关场景即可。
- 检查请求次数和操作后的实际结果。逐张查看截图，确保无裁切、溢出和隐私数据。临时验收截图放在仓库外，在回复中紧邻对应结论展示，标明模拟范围和未验证项。README 使用的示例图只用合成数据，压缩后放入 `docs/screenshots/`。

# 维护 Git 安装源

1. `main` 是默认安装和更新来源。仓库根目录保留 `package.json`、图标、服务、插件与可直接运行的页面。OCB 不会执行安装或构建脚本。
2. 使用 Node.js 22 或更新版本和 Bun，执行 `npm ci`、`npm run build`、`npm test` 与 `bun node_modules/@openchamber/sdk/scripts/check-guest.ts .`。随源码提交 `page/app.js`。确认构建产物没有混入环境变量或本机路径。
3. 递增根 `package.json` 的 SemVer 版本，同步锁文件和 `CHANGELOG.md`。检查旧设置能在替换扩展包后继续使用。配置存在扩展数据目录，包内不写入用户数据。
4. 发布前核对变更、提交身份和远程地址，取得明确提交和推送授权。推送 `main` 后，用干净目录从公开 Git 地址克隆并运行测试和包检查。创建同版本 `vX.Y.Z` 标签及 GitHub Release，核对标签和默认分支的目标提交。
5. OCB 通过远端根清单检查更高版本。固定标签的安装不会跟随 `main`。需要回退时从已验证版本恢复代码，用更高补丁版本发布，避免重写公开历史。
