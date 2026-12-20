# 本地开发

准备 Node.js 22 或更高版本、npm 和 Bun。使用公开仓库的干净副本，在隔离目录中工作。

```bash
npm ci
npm run build
npm test
bun node_modules/@openchamber/sdk/scripts/check-guest.ts .
```

`page/main.js` 是页面入口。页面或 SDK 变更后重新构建，连同 `page/app.js` 和热力图样式 `page/app.css` 一起提交。运行时服务和插件使用原生 ESM，不依赖用户安装 npm 包。

# 提交变更

从 `main` 创建主题分支。PR 说明使用场景、预期行为、测试结果与权限变化。修复问题时附最小复现和回归用例。交互变更按 [AGENTS.md](AGENTS.md) 分场景提供截图。

使用模拟网关、临时数据目录与合成凭据。不要连接个人网关、读取真实账户、修改正在运行的扩展，或附上包含密钥和私有地址的日志。安全问题请通过 GitHub 私有漏洞报告渠道联系维护者。
