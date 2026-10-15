# 项目开发约定

## 项目与运行

- 当前技术栈为原生 HTML/CSS/JavaScript 和 Node.js 内置模块；`dist/` 是直接维护的页面源码，不是可随意清理的构建产物。
- `dist/index.html`、`dist/styles.css`、`dist/app.js` 分别负责结构、样式和交互；`server.cjs` 提供本地静态服务。
- 在项目根目录运行 `npm.cmd start`（等同于 `node server.cjs`）。默认地址为 `http://127.0.0.1:4173/`；`PORT` 可覆盖端口，保持仅监听 `127.0.0.1`。
- 前台服务用 `Ctrl+C` 停止；后台服务先核对本项目进程和监听端口，再停止对应 PID，不批量终止其他 Node.js 进程。
- 页面与静态服务仍仅使用浏览器原生技术和 Node.js 内置模块，没有第三方运行时依赖。开发依赖包括 Playwright Test、axe、ESLint、Lighthouse 和 Wrangler，通过 `package.json`、`package-lock.json` 管理；使用 `npm.cmd ci` 重现锁定版本。已配置语法、lint、E2E、网页审计及部署 dry-run，没有类型检查或构建流程，不添加虚假的 build 脚本。`dist/` 是源码，不忽略、不清理。`evidence/` 是既有人工验收记录，不能代替本次验证；`.local/` 保存已忽略的运行文件，`node_modules/`、`.wrangler/` 不纳入版本控制。

## 自动回归测试

- 首次准备依赖：`npm.cmd ci`，再执行 `npx.cmd playwright install chromium`。只使用项目本地依赖和 Chromium，不安装全局包或其他浏览器。
- 验收命令：`npm.cmd run check:syntax` 检查服务、页面脚本、测试、配置及工具脚本语法；`npm.cmd run lint` 运行 ESLint，警告也视为失败；`npm.cmd run test:e2e` 运行 Chromium 的 Playwright Test 和 axe 扫描。`npm.cmd run check` 按顺序执行这三项，任一失败即停止。语法或 lint 通过不能代替功能测试。
- 配置为 CommonJS 的 `playwright.config.cjs`，测试为 `tests/home.spec.cjs`。保留 `start` 的默认 4173 服务；测试通过 `webServer` 启动 `node server.cjs`，用 `webServer.env.PORT` 设置 4174，仅访问 `http://127.0.0.1:4174`，`reuseExistingServer: false`。Playwright 负责回收自己启动的服务。若测试端口占用，先查找空闲端口，再修改配置中的单一 `port` 常量以同步 URL 和环境变量；不终止其他进程。
- 使用 Playwright 配套 Chromium 的默认无头模式，三个视口为桌面 1440×1000、平板 768×1024、手机 390×844。它们是视口模拟，不代表真实手机、触摸设备、Safari、Firefox 或 WebKit 测试。
- 覆盖页面响应和内容、无横向溢出、控件可见与可操作、鼠标逐次递增和刷新复位、真实 Tab 顺序及 Enter/Space 激活、运行时错误和同源资源失败。监听器在导航前注册，并覆盖每个测试的交互。
- axe 扫描初始页和点击后的完整文档，采用全部默认规则，不排除页面内容、不关闭规则；断言 `violations` 为空。保留完整结果并报告 `incomplete` 及待人工判断项。自动扫描不等于完整无障碍合规；仍需人工评估辅助技术体验和内容可理解性。
- 当前已知人工判断项为第三张卡片的 `aria-hidden="true"` 装饰符号“⌘”：axe 的 `color-contrast` 将非文本符号记为 `incomplete`。检查其装饰用途、相邻文字语义和可见效果，并保留实际扫描记录；不要为消除 incomplete 而关闭规则或排除节点。
- 默认终端 `list` 报告，不生成 HTML 报告。每次运行在系统临时目录的 `local-web-acceptance-<项目路径哈希>/<时间戳>-<PID>/` 中保留截图、布局/运行时 JSON、axe 完整结果和摘要；失败保留 screenshot、trace 和错误上下文。终端输出证据路径。每轮使用独立目录，修复后不覆盖前轮失败证据。
- 每种视口保留首屏、整页、点击后和键盘焦点截图，并实际打开检查布局；截图仅用于本轮验收，没有基准图和像素差异断言时不能声称视觉回归通过。不要把测试输出写入 `dist/` 或覆盖既有 `evidence/`。
- API 参考：Playwright 官方 `https://playwright.dev/docs/test-webserver`、`https://playwright.dev/docs/accessibility-testing`，以及 Context7 的 `/microsoft/playwright` 当前文档；当前文档未固定到本项目版本，使用时应同时核对锁文件、已安装类型定义和实际运行结果。

## 代码质量、性能与 SEO

- `eslint.config.cjs` 使用 `@eslint/js` 官方推荐规则。`dist/**/*.js` 是浏览器普通脚本，只开放 browser globals；`**/*.cjs` 是 Node.js CommonJS，只开放 node globals。不要忽略 `dist/` 或将两套环境同时开放给所有文件。测试中的 5 行 `no-undef` 局部注释仅用于 Playwright 浏览器回调里的 `document` / `getComputedStyle`，每处都有原因；无效的禁用注释也会报错，不扩大禁用范围。
- 当前新增开发依赖精确固定为 `eslint@10.12.0`、`@eslint/js@10.0.1`、`globals@17.13.0`、`lighthouse@13.5.0`；保留已有 `@playwright/test@1.64.1`、`@axe-core/playwright@4.14.0` 的实际安装版本。升级时维护锁文件并重新运行检查。
- 顺序执行 `npm.cmd run check`、`npm.cmd run audit:web`、`npm.cmd audit`。`audit:web` 调用已安装的 Lighthouse CLI，先移动端默认配置，再桌面 `--preset=desktop`，检查 performance、seo、best-practices；不与 E2E 或另一轮审计并发运行。`scripts/validation-lock.cjs` 为 E2E 的 globalSetup 和审计提供共用锁；若意外中断残留锁，核对记录中的 PID 已退出后再移除，不能抢占正在运行的验证。
- `scripts/audit-web.cjs` 自动选择空闲端口（优先 4175），通过子进程 `PORT` 启动独立 `node server.cjs`，仅监听/访问 `127.0.0.1`。保留原有 4173 预览服务。只清理本次创建的服务、浏览器及 CLI 进程，不按名称或占用端口批量杀进程。
- 审计从已安装 Playwright 的浏览器元数据定位 Chromium Headless Shell，并检测本机 Chrome/Edge；优先尝试 Shell，启动或审计失败时记录具体错误再尝试其他实际存在的候选。当前跑通的是 `chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe`（156.0.8078.4），不能用完整 Chromium 的路径代替。`CHROME_PATH` 只传给当前子进程，不修改系统环境；每种模式使用独立临时浏览器配置，调试端口绑定 `127.0.0.1`。不添加 `--no-sandbox` 或修改系统安全设置。
- 每轮审计在系统临时目录的 `local-web-quality-<项目路径哈希>/audit-<时间戳>-<PID>/` 下保存 `summary.json`、移动端/桌面端 `lighthouse.json`、调用参数、浏览器配置和进程日志。默认不生成 HTML，不上传报告。脚本校验 CLI 退出码、runtimeError、各项审计错误、分数/指标、runWarnings 及最终访问地址；警告单独记录为 `completed-with-warnings`，空报告或错误报告会失败。成功执行表示审计有效完成，不代表所有优化建议已消除，也不构成性能阈值或历史基准回归断言。
- 本地验收页当前保留外部 CSS 和开发服务的 `Cache-Control: no-store`。本轮审计发现 HTML 未压缩（约 2 KiB 优化空间）、约 5 KiB CSS 阻塞首屏（移动端估计可节省 150 ms）及 HTML→CSS 请求链；页面规模很小，未为分数内联/复制样式或改动开发服务缓存。正式部署时再评估压缩、缓存/CDN、HTTPS 和真实域名，不编造 canonical、sitemap 或业务内容，也不移除有意设置的 noindex。
- Lighthouse 的分数、LCP、CLS、TBT 是指定环境下的实验室单次结果，会随环境波动；没有真实用户数据，不以 TBT 代替 INP。部署后仍需真实网络/设备和用户数据验证；Chromium 模拟不代表真实手机或 Safari。
- `npm.cmd audit` 检查锁文件中的依赖安全公告，按实际输出报告开发依赖与运行时依赖影响；不执行 `npm audit fix --force`。官方参考：`https://eslint.org/docs/latest/use/configure/language-options`、`https://github.com/GoogleChrome/lighthouse#using-the-node-cli`、`https://developer.chrome.com/docs/lighthouse/performance/lighthouse-total-blocking-time`；结合已安装 CLI 帮助与实际报告核验，文档本身不能代替运行结果。

## 开发与验收

- GitHub 仓库为 `ChevalierzA/codex-web-starter`，必须保持 PRIVATE；默认分支沿用 `master`。Cloudflare 部署配置已准备，但**尚未完成首次部署**，推送源码或 dry-run 通过不等于网站上线。
- `.github/workflows/ci.yml` 的 `checks` job 使用 `ubuntu-latest` 和 Node.js 24.20.0；`npm ci` 后安装 Playwright Chromium（Linux 带 `--with-deps`），执行原有完整 `npm run check` 和 `npm run check:deploy`。保留全部 18 项测试、axe 和报告上传。只有不在 CI 执行的本地 Lighthouse 浏览器发现逻辑依赖 Windows 路径；不为云端配置 Lighthouse 性能分数门槛。
- CI 通过 `CI=true` 和 `LOCAL_WEB_CI_REPORT_DIR` 指向 runner 临时目录中的本项目专用目录；截图/trace/axe 仍在 `test-results/`，额外生成 `results.json`、`check.log` 与 `deploy-dry-run.log`。本地默认临时输出行为不变。无论检查成败，先核对已有文件再上传该目录，保留 7 天，不上传整个临时目录或宣称空路径上传成功。
- CI 限制 `contents: read`，checkout 使用 `persist-credentials: false`；官方 Actions 固定完整 SHA。默认分支 push、pull_request、workflow_dispatch 触发，同分支旧任务取消；不使用 skip、降低断言或 continue-on-error 掩盖失败。更改默认分支时同步工作流和 README。
- Wrangler 精确固定为 `4.151.0`；`wrangler.jsonc` 只部署 `./dist` 中适合公开的静态文件，不添加 main、手写 Worker 脚本、生产 Node 服务或 SPA fallback。`server.cjs` 仍只用于本地。`npm.cmd run check:deploy` 执行 `wrangler deploy --dry-run --config wrangler.jsonc --outdir .wrangler/deploy-dry-run`；outdir 绝不能设为 `dist/`。Wrangler 在该目录生成内部 no-op Worker 中间产物，`.wrangler/` 从 Git 和 ESLint 排除，避免将生成代码误当项目源码检查；保持 `dist/` 和实际源码规则不变。本地变更后运行 `check`、`check:deploy` 和 `npm.cmd audit`，保护现有依赖版本、源码和测试断言。
- 独立 `deploy` job 必须 `needs: checks`，仅在验收成功、`master` 的 push/workflow_dispatch、仓库 Variable `CLOUDFLARE_DEPLOY_ENABLED` 严格等于字符串 `true` 时运行。GitHub 表达式比较忽略大小写，所以验收 job 用 Bash 精确比较并输出 gate，部署同时检查该输出。本轮保持开关未设置，deploy 应为 skipped；不能用 always()、continue-on-error 或 Secrets 的值绕过 job 条件。
- 后续部署仅在最后认证/发布步骤注入仓库 Secrets `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`；开关启用但凭据缺失应明确失败，不输出凭据。部署检出受检 SHA、使用 Node 24.20.0 和 `npm ci`，执行 `npx --no-install wrangler deploy --config wrangler.jsonc`，配置同站点互斥与 10 分钟超时。不依赖付费 Environment，不另接 Cloudflare Git 自动部署。本轮不登录、不创建 Token、不设置 Secrets、不启用开关、不执行真实发布。

1. 优先沿用项目技术栈和包管理器，按实际功能需要添加依赖，避免无关迁移。Windows PowerShell 使用 `npm.cmd`、`npx.cmd`；引入依赖后维护对应清单和锁文件。
2. 开发前明确页面目标、内容、关键交互和验收条件。复用现有设计；新设计先确定排版、颜色、间距和组件规则。按任务读取并使用适用的 Build Web Apps Skills：新建或重设计用 `frontend-app-builder`，页面测试与修复用 `frontend-testing-debugging`；其他技能仅在技术栈相关时使用。
3. API 或版本不确定时使用 Context7。先核对依赖清单、锁文件和实际安装版本；涉及运行时则核对运行时版本。记录文档来源及适用版本；文档未标明版本或工具不可用时如实说明，不因此擅自升级依赖。
4. 页面功能或样式修改后启动或复用真实本地服务，优先使用内置 Browser 查看、操作并实际检查截图。覆盖桌面、平板、手机视口，记录实际尺寸；检查横向溢出、遮挡、关键交互和浏览器错误。修改后刷新页面，修复后复测受影响功能。工具不可用时明确标记未验证；纯文档改动无需页面回归。
5. 按项目已有配置执行适用的 lint、类型检查、测试和构建，不调用不存在的脚本。JavaScript 改动可用 `node --check server.cjs`、`node --check dist/app.js` 做语法检查，但不能视为功能测试。逐项区分“通过、失败、未运行、未配置”，说明未运行原因，不编造结果。
6. 页面验收检查键盘操作、焦点可见性与顺序、语义结构、控件标签和对比度。发布前按用途检查 SEO、图片资源和性能；自动无障碍扫描不等同于完整合规，实验室性能分数不等同于真实用户体验。
7. 修改前检查 Git 状态，保护已有修改，不擅自覆盖、回退或清理无关文件。不读取密钥、认证文件或 `.env` 内容，不提交密钥及敏感日志。按用户已授权范围操作，区分本地、预览和生产环境；交付说明访问地址、实际验证证据、未运行项目及未解决问题。
