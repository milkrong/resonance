# Resonance 声涌

使用 Next.js 16、Clerk 组织、PostgreSQL、Stripe Billing 和 Modal 的团队语音工作台。Web 提交任务并查看进度，独立 Node worker 负责生成、用量结算、Stripe 对账和清理 R2 文件。

## 本地运行

使用 Node.js 22、npm、PostgreSQL 16。新环境复制 `.env.example` 为 `.env`，已有配置请合并新增变量。Web 和 worker 都从进程环境或 `.env` 读取配置。不要把服务端密钥放入 `NEXT_PUBLIC_*` 或提交到仓库。

1. 填写开发数据库 `DATABASE_URL`、`APP_URL` 和 Clerk 开发应用的密钥。启用 Clerk Organizations，并给测试用户分配组织及角色。
2. 设置 `R2_ACCOUNT_ID`、`R2_BUCKET_NAME`、`R2_ACCESS_KEY_ID` 和 `R2_SECRET_ACCESS_KEY`。应用需要私有桶的读、写、删除权限。Modal 仅挂载只读桶。`CHATTERBOX_API_URL` 和 `CHATTERBOX_API_KEY` 对应推理服务。
3. 确认数据库目标，再运行以下命令。迁移新增表及索引，并给既有生成记录增加可空的语言和模型字段。旧记录、音色关联及 R2 对象路径保留。

```sh
npm ci
npx prisma migrate deploy
npm run dev
```

另开终端运行 `npm run worker`，访问 [本地工作台](http://localhost:3000)。每个 worker 同时执行一个语音任务。部署多个常驻进程可并行处理不同任务。worker 运行时需要 `tsx` 和生成的 Prisma 客户端，构建阶段请保留开发依赖并运行 `prisma generate`。无 Stripe 凭据也能构建并浏览，试听、历史播放和下载仍要求登录并选择团队。

## Stripe 测试环境

每个组织对应一个独立 Customer。仅 `org:admin` 可以打开托管 Checkout 或客户门户。团队共用单一月付套餐，无试用期和超额购买。价格及币种读取 Stripe Price，`BILLING_MONTHLY_CHAR_LIMIT` 默认 50000，调整后只影响新账期。正式金额、币种和税务设置需要业务方单独确定。

- 在同一 Stripe sandbox 下准备固定金额、数量 1、按月、licensed 的有效 Price。填写 `STRIPE_PRICE_ID` 和服务端 `STRIPE_RESTRICTED_KEY`（`rk_test_`）。用最小权限，允许读取 Prices、Subscriptions、Invoices、Invoice Payments、Charges、Disputes、Radar Early Fraud Warnings、门户配置，创建 Customers、Checkout Sessions 和门户会话并能读取 Checkout Sessions。
- 在客户门户启用更新支付方式、查看发票、到期取消，关闭更换套餐。可填 `STRIPE_PORTAL_CONFIGURATION` 指定配置，否则检查默认配置。
- 本地用 `stripe listen --forward-to localhost:3000/api/webhooks/stripe`，将这次监听的签名密钥放入 `STRIPE_WEBHOOK_SECRET`。部署环境为每个域名单独注册 HTTPS 回调并使用对应的签名密钥。按 [Stripe Webhook 文档](https://docs.stripe.com/webhooks) 设置事件，版本与安装的 Stripe SDK 对齐。
- 用 `npm run check-config` 验证 Price、门户和必需变量。确认测试配置后将 `BILLING_ENABLED=true` 并重启两个进程。Web、worker 和回调必须使用同一环境、数据库、价格和额度。测试与正式环境分别使用独立数据库和存储桶。
- 未开启自动税。启用正式收款前需完成商户、税务登记、定价、退款规则、客户支持和条款审核。应用不导入历史支付平台的订阅或 Clerk 私有元数据。若已有付费客户，先完成映射和对账，再切换流量。

| 订阅的事件 | 处理方式 |
| --- | --- |
| `checkout.session.completed`、`checkout.session.async_payment_succeeded`、`checkout.session.async_payment_failed` | 读取 Stripe 会话和当前订阅。浏览器返回参数仅触发刷新 |
| `customer.subscription.created`、`customer.subscription.updated`、`customer.subscription.deleted` | 从 Customer 映射组织，更新订阅及到期取消标志 |
| `invoice.paid`、`invoice.payment_failed` | 校验首次或续费账单、价格、时间段、正数实付和 active 状态，按真实周期发放一次额度 |
| `charge.refunded` | 全额退款撤销对应账期，部分退款保留权益 |
| `charge.dispute.created`、`radar.early_fraud_warning.created` | 争议暂停团队权益，两种事件均写入风险告警。由运营核实后决定是否解除暂停 |

唯一公开的支付入口是 `POST /api/webhooks/stripe`。使用原始请求体验签，按事件 ID 持久化并去重，入库失败返回 503。worker 重新读取 Stripe 对象，失败后退避重试，每天核对客户订阅。部署时将 `Stripe risk alert`、`Stripe event retry` 和 `Worker task failed` 接入告警。监控 `WebhookEvent` 的积压时间、`error`、`attempts` 及 `BillingAccount.lastReconciledAt`。更换 Price 前先迁移存量订阅并处理未结束的 Checkout 会话。

## 任务与声音

- 去掉首尾空白后按 Unicode 码点计费，标点及内部空格也计数，每次 1–5000 字符，每个组织每分钟最多新建 10 个任务。相同组织和 requestId 的重复提交复用任务，参数变更返回冲突。未订阅用户可试听和访问团队已有音频。
- 提交事务预留本期额度，成功后原子写入历史并结算。排队时可取消，失败或取消会释放。处理中跨账期仍结算原账期。任务使用 `FOR UPDATE SKIP LOCKED`、32 分钟租约、最多 3 次尝试，2 小时以上的积压任务恢复处理时释放。语音生成请求超时 30 分钟。每次尝试使用独立对象键，未提交的上传和已删除音色由 `AudioCleanup` 回收。
- 默认检测汉字并选择中文 Multilingual，其余选英语 Turbo，编辑器可手动指定语言。中文不使用 top-k。按句分段合成后拼接为单声道 WAV。同一容器串行使用模型并在请求结束后清除声音条件。
- 创建自定义声音需有效订阅和明确克隆许可。支持 WAV、MP3、FLAC 和 OGG，至少 10 秒、最大 20 MB。反向代理须容纳 multipart 头和文件。`VoiceConsent` 保存团队、用户、授权版本和时间。删除声音后保留授权审计与历史名称快照。
- `npx prisma db seed` 会向已配置的数据库及 R2 写入仓库内的 20 个英文样本。使用前确认[原样本包](https://modal-cdn.com/blog/audio/chatterbox-tts-voices.zip)的适用许可。
- 中文样本需自行提供至少 4 个不同且获授权的普通话 WAV。按 [授权清单模板](scripts/zh-voices.example.json) 准备独立目录，核对权利人、克隆、商用、系统音色展示和授权期限。音频及证明必须位于清单目录内，证明文件不会上传。导入器检查日期和文件，保存证明文件的 SHA-256 摘要。到期日按 UTC 计算，次日零点起停止展示、试听和生成。请人工核实音频、许可范围及文件保管要求。先本地校验，再在指定环境显式写入。

```sh
npm run seed:zh -- /private/path/voices.json
npm run seed:zh -- /private/path/voices.json --apply
```

## 推理服务

在部署终端导出 `R2_ACCOUNT_ID`、`R2_BUCKET_NAME`，配置 [Modal Secrets](https://modal.com/secrets)。`cloudflare-r2` 包含 `AWS_ACCESS_KEY_ID` 和 `AWS_SECRET_ACCESS_KEY`，`hf-token` 包含 `HF_TOKEN`，`chatterbox-api-key` 包含 `CHATTERBOX_API_KEY`。运行 `modal deploy chatterbox_tts.py` 会部署 A10G 服务并产生云端资源。用得到的地址更新 worker 配置。先在测试环境确认中英文、混合输入、两种不同音色交替生成、5000 字长文、重定向、音质和显存占用。

## 测试与发布

```sh
npm run lint
npm run typecheck
npm test
python3 -m pip install fastapi==0.124.4 pydantic==2.11.10 httpx==0.28.1 numpy
npm run test:python
npm run sync-api -- --local
npm run build
```

建议使用 Python 3.12 虚拟环境。本地 OpenAPI 生成无需 GPU。安装推理服务后，`npm run sync-api` 也可读取远程 schema。数据库测试只允许本机且名称以 `_test` 结尾的独立数据库，留空时跳过。请使用空的测试队列，测试时停止连接该库的 worker。

```sh
export TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/resonance_test
DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy
npm test
```

1. 在测试组织完成 Checkout，并验证普通成员没有收款权限。关闭回跳页面，确认签名事件仍能开通。重放事件不会重置已用字符。模拟失败、续费、到期取消、全额退款和争议。`npm run test:stripe` 使用独立的 `STRIPE_CLOCK_TEST_KEY`（仅 `rk_test_`）与 `STRIPE_PRICE_ID`，创建[测试时钟](https://docs.stripe.com/billing/testing/test-clocks)和临时客户，验证首次扣款、续费和取消，最后删除该时钟。需要单独授予测试时钟、支付方式、客户和订阅的写权限。该脚本独立于应用数据库。
2. 备份目标数据库，执行迁移，配置和验证回调，运行 `npm run build:release`，按顺序启动 worker 与 Web（`npm run start`）。普通 `build` 供本地及无密钥 CI 使用。Sentry 需显式配置 DSN，默认关闭日志、回放和用户数据，源映射上传还需项目、组织及上传令牌。
3. 先开放测试组织，再开启收款。`BILLING_ENABLED=false` 停止新结账和门户入口，已付权益及签名事件处理继续。`GENERATION_ENABLED=false` 停止接收新生成任务，保留历史读取。回退时保持事件队列和账本，先清点在途任务和预留额度，避免旧版本绕开账本。不要删除已记录的 Stripe 事件或重置用量。

基于 [Resonance 原始教程](https://cwa.run/resonance-gh-yt)、[Chatterbox TTS](https://github.com/resemble-ai/chatterbox) 及 [Modal 示例](https://cwa.run/modal-tts)。
