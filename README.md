# 陈列日记

陈列和管理个人藏品的 Web 应用。给藏品拍多角度照片，用统一的网格或陈列架展示，平时可以管理和欣赏。

## 信息怎么组织

藏品的信息分三层：

- **作品**：抽象的那个东西，比如一款游戏、一张专辑、一本书。
- **版本**：作品的一次具体发行，比如 Switch 港中版、初版、再版。条码、平台、形态（实体 / 数字）都记在这层。
- **藏品**：你手里那一份。照片、成色、入手价格都在这层。

CD、游戏、书这类标品三层都有；手办这类半标品也是三层，只是藏品这一层的信息更重要；手工作品这类非标品只有藏品层，字段可以自己添加。

同一个游戏在 Xbox 和 Steam 上各买了一份，是同一作品下的两个版本。重制版算新作品，可以关联到原作。

所有类别和字段都定义在 `src/lib/categories/registry.ts` 一个文件里，表单、校验、筛选和展示都从它读取。加字段或加类别只改这个文件。

## 运行

需要 Node 20.9 以上和 Docker。

```bash
docker compose up -d              # 启动 PostgreSQL，端口 5433，只绑定本机
cp .env.example .env              # 然后填上下面两项
npm run hash-password -- "你的密码"   # 生成登录密码的哈希，填进 APP_PASSWORD_HASH
openssl rand -hex 32              # 生成密钥，填进 SESSION_SECRET
npm run db:migrate                # 建表
npm run dev                       # 打开 http://localhost:3000
```

注意哈希里带 `$`，在 `.env` 里必须用单引号包起来，否则 Docker Compose 会把 `$` 后面当成变量。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 本地开发 |
| `npm run dev:lan` | 监听局域网，可以用手机访问电脑的 IP 来拍照上传 |
| `npm run build` / `npm run start` | 构建和运行正式版 |
| `npm run typecheck` / `npm run lint` | 类型检查和代码检查 |
| `npm test` | 单元测试 |
| `npm run test:e2e` | 端到端测试，用独立的测试数据库 |
| `npm run db:generate` | 改了 `src/db/schema.ts` 之后生成迁移 |
| `npm run db:migrate` | 应用迁移 |

## 目录

```
src/
  db/schema.ts          表结构
  db/migrations/        迁移文件，提交到仓库里
  lib/categories/       类别和字段的定义，以及由它生成的校验规则
  lib/items/            录入表单提交的数据结构
  app/                  页面和接口
  components/           界面组件
scripts/                迁移、生成密码哈希等脚本
docker/init/            数据库容器初始化时执行的脚本
data/media/             上传的图片，不进仓库
```

## 环境变量

| 变量 | 作用 |
| --- | --- |
| `DATABASE_URL` | 数据库连接串 |
| `APP_PASSWORD_HASH` | 登录密码的哈希 |
| `SESSION_SECRET` | 加密登录状态 cookie 的密钥，至少 32 位 |

## 隐私

- 所有页面和图片接口都要登录，图片地址不能匿名访问。
- 上传时按拍摄方向摆正，并去掉照片里的全部元数据，包括定位信息。
- 手机端上传只接受 JPEG、PNG、WebP，iPhone 会自动把 HEIC 转成 JPEG；电脑端直接传 HEIC 也可以，服务端会解码。
