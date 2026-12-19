# 1.2.3

- 修复选用 Magpie 模型时侧栏 Usage 标题缺少用量摘要的问题。升级后需重新批准扩展访问 `magpie-connector` 凭据。
- 在已打开的各个项目间同步模型隐藏、恢复、名称和上下文设置。

# 1.2.2

- 允许通过 HTTP 连接任意域名或 IP 地址的网关，保留 HTTPS 支持。

# 1.2.1

- Gateway URL 和 API Key 移至扩展详情的 Plugin options。升级后请在此重新填写，原有模型偏好继续保留。
- 扩展页只管理模型，修复 Chromium 沙箱拦截模型编辑提交的问题。用量保留在侧栏和 Settings → Usage。

# 1.2.0

- 支持从 OpenChamber 的 Git 源安装和更新。
- 在独立扩展页连接 Magpie、查看 Key 权限、管理模型名称、上下文和可见性。
- 区分 Key 预算、订阅额度和今日用量。扩展页按需加载统计，侧栏保留原生 Usage。
