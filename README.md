# codex-web-starter

本地网页开发与质量验收示例：原生 HTML、CSS、JavaScript，加上 Node.js 内置 HTTP 静态服务。没有前端框架、第三方运行时依赖或构建流程。

**`dist/` 是直接维护的网页源码，必须纳入版本管理，不能作为构建输出删除或忽略。**

## 环境与安装

已验证 Node.js **24.20.0**（本机 npm 11.19.0）；CI 固定使用相同 Node 版本。开发依赖和完整传递依赖由 `package-lock.json` 锁定，安装时不升级它们。

Windows PowerShell：

```powershell
npm.cmd ci
npx.cmd playwright install chromium
npm.cmd start
```

Linux（CI 也使用这一安装方式）：

```sh
npm ci
npx playwright install --with-deps chromium
npm start
```

服务默认地址为 <http://127.0.0.1:4173/>，仅监听本机回环地址。可通过当前进程的 `PORT` 环境变量指定其他端口；前台用 Ctrl+C 停止，不批量终止其他 Node 进程。

当前锁定的主要开发依赖：Playwright Test 1.64.1、axe Playwright 4.14.0、ESLint 10.12.0、@eslint/js 10.0.1、globals 17.13.0、Lighthouse 13.5.0、Wrangler 4.151.0。

## 质量检查

在 Windows PowerShell 中依次执行；其他 shell 将 `npm.cmd` 换成 `npm`：

```powershell
npm.cmd run check
npm.cmd run check:deploy
npm.cmd run audit:web
npm.cmd audit
```

- `check` 顺序执行 `check:syntax`、`lint`、`test:e2e`，任一失败即停止。也可分别运行这些脚本。
- ESLint 使用官方推荐规则，浏览器脚本与 Node CommonJS 文件分别限定 globals；警告也会失败。
- E2E 使用 Playwright 默认 Chromium Headless Shell：桌面 1440×1000、平板 768×1024、手机 390×844，每种 6 项，共 18 项。覆盖内容、布局、鼠标计数、Tab/Enter/Space、运行时/资源错误以及初始与交互后整页 axe 扫描。
- Playwright 独立启动 4174 测试服务，结束后回收。4173 预览保留；4174 占用时先选空闲端口，再同步修改配置里的 `port` 常量，不终止无关进程。
- 本地测试输出位于系统临时目录 `local-web-acceptance-<项目路径哈希>/<运行标识>/`；终端打印路径。保存截图、布局/运行时 JSON 和 axe 结果，失败时保留 trace 和错误上下文，不默认生成 HTML。
- axe 当前有装饰符号“⌘”的 `color-contrast` incomplete，需要人工判断；零 violations 不等于完整无障碍合规。截图是验收证据，没有视觉基准差异断言。上述视口不代表真实手机或 Safari。

`audit:web` 当前是已在 Windows 验证的本地审计工具，其浏览器发现逻辑使用 Windows 安装路径。它优先使用实际安装的 Chromium Headless Shell，也检测 Chrome/Edge；移动端默认配置与桌面 preset 顺序运行。服务优先选择 4175 空闲端口，仅监听本机；`CHROME_PATH` 仅对子进程生效，独立浏览器配置和 JSON/日志存放于系统临时目录 `local-web-quality-<项目路径哈希>/audit-<运行标识>/`。结束时回收自己创建的服务和浏览器，不关闭浏览器沙箱或改动系统环境。其他系统的 Lighthouse 浏览器发现尚未适配，CI 不运行它。

E2E 和 Lighthouse 共用互斥锁，避免并发影响性能数据。锁残留时应先确认记录中的进程已退出。Lighthouse 是实验室结果，不是实际用户数据，TBT 不能代替 INP。正式域名、HTTPS 和缓存/CDN 另行评估；部署工作流已准备但开关关闭，**尚未完成首次部署**。

## Cloudflare Workers Static Assets 部署准备

`wrangler.jsonc` 仅将 `./dist` 作为公开静态资源目录，当前只有 `index.html`、`styles.css`、`app.js`。站点名为 `codex-web-starter`，兼容日期为 `2026-10-16`，允许后续使用 workers.dev。没有 `main`、Worker 源码、生产 Node 服务或 SPA fallback；`server.cjs` 只服务本地开发，不会上传。添加资源前确认内容适合公开。

项目内 Wrangler 精确固定为 4.151.0。以下命令只检查部署配置并生成本地输出，不登录或发布：

```powershell
npx.cmd --no-install wrangler --version
npm.cmd run check:deploy
```

`check:deploy` 执行 `wrangler deploy --dry-run --config wrangler.jsonc --outdir .wrangler/deploy-dry-run`。输出位于已忽略的 `.wrangler/`，绝不能将 outdir 改为 `dist/`。Wrangler 会在此生成内部 `no-op-worker.js` 等中间产物；该生成目录同时从 Git 和 ESLint 排除，不修改 `dist/` 检查规则，也不需要手写 Worker。dry-run 通过不代表认证、上传或线上访问已经验证。

后续正式部署使用 GitHub 仓库级配置，不依赖 Environment：

- Variable：`CLOUDFLARE_DEPLOY_ENABLED`。只有大小写敏感、无额外空格的完整字符串 `true` 才启用；未设置时关闭。本轮保持未设置。
- Secrets：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。本轮不创建、不设置、不读取或输出凭据。
- 独立 `deploy` job 依赖 `checks` 成功，且只接受 `master` 的 push 或 workflow_dispatch。开关开启但任一凭据缺失会明确失败。PR 不发布；本轮预期 deploy 为 skipped。
- 发布 job 检出本次受检 SHA，固定 Node 24.20.0，执行 `npm ci`，仅在最后的认证/发布步骤注入 Secrets，然后执行 `npx --no-install wrangler deploy --config wrangler.jsonc`。站点部署使用独立并发组串行执行，超时 10 分钟；不另行连接 Cloudflare Git 自动部署。

**当前状态：尚未完成首次部署。** Cloudflare 登录、凭据配置、首次真实发布及线上验收留到下一步；准备通过不等于网站已经上线。

参考：[Cloudflare Static Assets](https://developers.cloudflare.com/workers/static-assets/get-started/)、[Wrangler deploy / dry-run](https://developers.cloudflare.com/workers/wrangler/commands/workers/#deploy)。同时核对已安装的 4.151.0 CLI；Context7 `/cloudflare/workers-sdk` 的文档来自当前 main，并非固定版本。

## GitHub Actions

`.github/workflows/ci.yml` 在默认分支 `master` 的 push、面向 `master` 的 pull request，以及手动触发时运行。`checks` 验收 job 使用 `ubuntu-latest`：固定 Node 24.20.0，`npm ci`，安装锁定 Playwright 对应的 Chromium 及 Linux 系统依赖，然后执行完整 `npm run check` 和 `npm run check:deploy`。独立 `deploy` job 由上述分支、事件、验收结果和仓库开关共同控制，默认跳过；只使用 Ubuntu，不配置矩阵。

CI 执行的语法、lint、E2E 链路使用跨平台 Node/Playwright API；Windows 专用路径仅存在于不在 CI 执行的本地 Lighthouse 浏览器发现逻辑中。三个官方 Actions 使用完整提交 SHA 固定，token 权限为 `contents: read`，checkout 不持久保存凭据。验收和 dry-run 无需额外 PAT 或仓库 Secrets；仅启用正式部署后使用上述两项 Cloudflare Secrets。同分支旧运行会取消，验收 job 超时 20 分钟，CI 内 Playwright 总超时 5 分钟。

仅当 `CI=true` 且指定 `LOCAL_WEB_CI_REPORT_DIR` 时，测试写入该项目专用目录的 `test-results/`，并额外生成 `results.json`。工作流使用 `$RUNNER_TEMP/codex-web-starter-e2e-<运行ID>-<尝试次数>/`，同时保留 `check.log` 和 `deploy-dry-run.log`。成功或失败后先列出实际存在的文件，再上传为 `chromium-evidence-<运行ID>-<尝试次数>`，保留 7 天；没有报告时明确记录未上传，上传路径为空则报错。只上传该项目目录，不上传整个临时目录。

## 文件约定

- `dist/`：网页结构、样式与交互源码。
- `server.cjs`：本地静态服务；`tests/`：自动回归测试；`scripts/`：质量工具。
- `evidence/`：首次建立自动回归前的人工验收截图与浏览器记录。已检查为本地示例页面内容，保留历史原件；不能作为当前 CI 通过的证据。
- `.local/`、`node_modules/`、`.wrangler/`、本地密钥/环境配置、浏览器缓存及生成报告不提交。不要读取或提交 `.env`、私钥、认证文件。
- `AGENTS.md`：详细开发和验收约定。修改时保护已有文件和未提交工作，不使用不存在的 build 命令。
