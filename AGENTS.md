<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## 这个仓库怎么组织

上面是 Next.js 自己写的，从这里往下是这个仓库自己的规矩：什么放在哪儿、谁可以依赖谁、几样固定的写法、改完怎么验证。产品做什么、怎么运行在 `README.md`。
规矩由 `scripts/check-architecture.mts` 检查（`npm run check:arch`），它报的每一处都要改掉。要改规矩，先改这份文件和检查脚本，两边说的得是同一件事。

### 先记住这六条

1. **目录分三层，各管一层的事。** `src/lib/<领域>/` 管数据和规矩，不认识界面，也不认识 Next.js（只有碰登录状态的 `auth/`、`spaces/` 和服务器操作里的跳转、刷新用到它）。`src/components/<功能>/` 管怎么画、怎么交互，不查数据库。`src/app/` 把两层接起来：路由、读数据、调服务器操作，自己不做别的事。
2. **服务器上的代码有边界。** 查数据库、读写文件的文件第一行写 `import "server-only";`，浏览器一行都不能碰，类型也不从那里拿（要共用的类型放进同目录不标 server-only 的 `types.ts`）。改数据的入口只有 `actions.ts` 里的服务器操作，真正写库的函数在同一个模块的 `mutations.ts`，`queries.ts` 只读。
3. **依赖只指向更基础的方向。** 下面“领域模块”那张表里没写的依赖不许有，只导入类型也算。两个模块互相要用对方的东西，把那一块挪到更基础的模块去，不加反向的依赖。界面功能之间不互相 import。
4. **一件事只有一条路。** 能一个办法处理的，不留第二条路：排先后有拖动，就不再放上移、下移和“本盒最前、最后”。要加入口、按钮、参数、命令之前先问一句：已有的够不够用，够就不加。代码里是同一个意思：一条规矩的数字只有一份，一个符号只从定义它的文件导出。
5. **一个文件一个职责，名字说明它管什么。** 模块里的文件用一套固定的名字（见下）。文件不超过 400 行（`app/` 350、`db/` 500、`scripts/` 650；测试、迁移、`e2e/` 与 `components/ui/` 除外），函数不超过 150 行，长了就拆。
6. **能算的抽出来算。** 不依赖界面的逻辑写成不依赖 React 的纯函数，放在 `.ts` 文件里，挨着配单元测试；组件只负责画和接线。样子见 `src/components/boxes/box-moves.ts`、`src/components/collection/filter-model.ts`。

### 目录

| 目录 | 放什么 |
| --- | --- |
| `src/db/` | 表结构（`schema.ts` 是藏品这边的表，`base.ts` 是共用的列和底下的表）、连接 `index.ts`（只能在服务器上用，脚本自己连，见 `scripts/lib/cli.mts`）、共用数据库小工具 `helpers.ts`（唯一约束判断、归属可见条件、拼音排序、重名检查）、类型 `types.ts`（含 `DbExecutor`）、迁移 `migrations/` |
| `src/types/` | 给没有自带类型定义的包补的声明 |
| `src/lib/` | 领域，一个目录一个模块，见下一节 |
| `src/components/ui/` | 基础控件（shadcn 生成的），不含业务，谁都能用。只留用到的部分；要用别的 `npx shadcn add <名字>` 再生成 |
| `src/components/shared/` | 各处共用的小件：页头、分页、骨架屏、页面内容的外框 `PageContent`（读取时先画占位，内容到了浮上来）、卡片的两种排法、封面、空着时的说明 `empty-state.tsx`、左上角的记号 `brand-link.tsx`、“已分享”记号、异步操作状态 `use-async-action.ts`。只依赖 `ui/`、`lib/core`、`lib/images`，不沾业务领域 |
| `src/components/<功能>/` | 界面，一个功能一个目录：`layout/` 表头，`auth/` 帐号的表单，`collection/` 平铺的藏品和搜索筛选，`boxes/` 盒子和整理，`item-form/` 录入表单（含添加入口 `add-hub.tsx` 与保存提示 `saved-notice.tsx`），`item-detail/` 一件藏品的内容（详情页和分享页共用）。整个 `components/` 不导入 `server-only` 文件和服务端包 |
| `src/app/` | 路由和接线。`_views/`、`_view/` 是只给页面用的服务器组件（下划线开头的目录不成为路由）；`api/<名字>/route.ts`、`media/[id]/route.ts` 是接口；`s/[令牌]/` 是分享出去的公开页，不用登录。不直接导入 `src/db/`，一律通过领域模块读写数据 |
| `src/proxy.ts` | 路由之前的乐观检查（没登录 cookie 就送去登录页）和不用登录的页面名单 |
| `src/instrumentation.ts` | 服务器启动时的检查（发邮件的配置、站点的地址、会话密钥），不全就不让启动 |
| `scripts/` | 命令行脚本，一个命令一个文件；`lib/` 是共用的小工具，`data/` 是精选名单 |
| `e2e/` | 端到端测试 |

`src/components/` 和 `src/lib/` 根下不放文件（`src/lib/utils.ts` 是 shadcn 登记的占位，没有人用）。

### 领域模块（`src/lib/`）

一个模块只能依赖表里写着的模块，以及它们更下面的（表从上到下是从基础到具体）。值导入和 `import type` 都算；要共用的类型放在更低的模块里，别反过来拿。

| 模块 | 管什么 | 可以依赖 |
| --- | --- | --- |
| `core/` | 谁也不依赖的基础小工具：日期（`partial-date.ts`）、文字（`text.ts`）、ISBN（`isbn.ts`）、网址与安全跳转（`url.ts`）、站点地址（`site.ts`）、列表移动（`list.ts`）、统一操作结果（`result.ts`） | — |
| `db/` | 表结构、连接、类型和共用数据库小工具（`helpers.ts`） | — |
| `storage/` | 图片存储，第一版存在本地目录 | — |
| `images/` | 图片的配置、转码、地址、版面 | — |
| `tags/` | 标签 | `db` |
| `works/` | 作品：中文名和别名、“是不是同一样东西”的判断 | `templates` |
| `templates/` | 模板：字段的结构、预制的三个（书籍、唱片、游戏）、校验、读值 | `core`、`db`、`tags`、`spaces` |
| `categories/` | 类别：录入时选的分类，一个类别一个模板，连着模板一起建、改名、删除 | `db`、`core`、`templates`、`spaces` |
| `media/` | 图片的数据库记录，上传落盘、删除时连文件一起删 | `db`、`images`、`storage` |
| `mail/` | 发邮件：SMTP 和写成本地文件两种实现 | — |
| `auth/` | 帐号和登录：规矩、密码的哈希、限流、会话、要发的几封邮件。`types.ts`、`model.ts`、`cookie.ts` 浏览器也能用 | `db`、`core`、`mail` |
| `spaces/` | 每个人自己的空间；`guard.ts` 认登录、找这个人的空间并统一处理登录过期 | `db`、`auth` |
| `add/` | 添加页几个入口之间传递的东西，和标题字数（`TITLE_MAX`）、照片张数（`MAX_PHOTOS`）两条上限 | — |
| `api/` | 给浏览器用的接口函数和类型，一个接口一个文件，对应 `src/app/api/<名字>/route.ts` | `items` |
| `catalog/` | 公共目录：解析豆瓣（含共用条目页解析 `subject-page.ts`、限流 `throttle.ts`、网站现场收录入口 `live-import.ts`）、读 LaunchBox 并同步、写进目录。书和唱片一个条目一个作品、一个版本，不归并（`store/subjects.ts`）；只有游戏按标题归成一个作品（`launchbox/editions.ts`） | `db`、`core`、`templates`、`works`、`images`、`storage` |
| `items/` | 藏品：交给页面的数据、筛选、提交的数据、保存的几步（含纯规则 `save/rules.ts`）、查询（作品联想 `lookup.ts` 与版本查找 `lookup-editions.ts`）、删除和并到自己录的东西下 | `db`、`core`、`templates`、`tags`、`categories`、`works`、`media`、`images`、`spaces`、`add` |
| `areas/` | 盒子（名字里还是 area）：查询、改动、顺序、链接。首页的排序记在 `spaces` 表上，也归它读写；顺序的规矩写在 `mutations.ts` 的开头 | `db`、`core`、`templates`、`categories`、`items`、`spaces` |
| `shares/` | 分享链接。只认表结构，不依赖 `items`：公开页先按令牌找到藏品，再用 `items` 的查询取资料，两边由页面拼起来 | `db`、`core`、`auth`、`spaces` |

界面：`components/ui` 只依赖 `lib/core`，`components/shared` 只依赖 `components/ui`、`lib/core`、`lib/images`；其余 `components/<功能>` 可以依赖 `components/ui`、`components/shared` 和上表里不带 server-only 的文件；功能之间不互相 import，两个功能都要的东西挪到 `components/shared/`。整个 `components/` 禁止导入 `server-only` 文件或服务端包。页面和接口（`src/app/`）可以依赖所有的界面功能和领域，但不直接导入 `src/db/`。脚本只能用 `scripts/lib/` 和领域能让 node 直接加载的那部分。实际的依赖 `npm run check:arch -- --graph` 打得出来。

### 一个模块里的文件各管什么

| 名字 | 管什么 | 浏览器里能不能用 |
| --- | --- | --- |
| `types.ts`、`model.ts`、`definition.ts`、`options.ts`、`built-in.ts`、`fields.ts`、`validation.ts`、`schema.ts`、`payload.ts`、`values.ts`、`order.ts`、`links.ts`、`normalize.ts`、`filters.ts`、`throttle.ts` | 类型、常量和纯计算：数据结构和规矩，提交上来的数据怎么校验，读值、排序、网址、限流 | 能 |
| `queries.ts`（或者一个 `queries/` 目录） | 查数据库，只读 | 不能 |
| `mutations.ts` | 写数据库；校验也在里面，和 `queries.ts` 相对着放 | 不能 |
| `guard.ts` | 认登录、找这个人的空间：`requestSpace`（页面读数据之前）、`inSpace`、`changeInSpace`、`formInSpace`（服务器操作的开头，后两者内置登录过期回话）、`currentSpace`（接口里） | 不能 |
| `actions.ts` | 服务器操作，页面和组件唯一能调的写入口（第一行 `"use server"`），写法见下 | 浏览器 import 它，函数只在服务器上执行 |
| `index.ts` | 一件分成几步的事的入口，只写这几步的先后 | 看它引的东西 |
| `*.test.ts` | 单元测试，挨着被测的文件放；只测不查数据库的纯函数 | — |

### 几样固定的写法

- **指令在第一行。** `"use client"`、`"use server"`、`import "server-only"` 写在最前面，说明注释跟在后面。
- **导入分两种写法。** `src/app/`、`src/components/`、`src/proxy.ts`、`src/instrumentation.ts` 里跨目录用 `@/` 别名、不带扩展名（`@/lib/items/types`），同目录用 `./名字`；`src/lib/`、`src/db/`、`scripts/` 里一律用相对路径、带扩展名（`../templates/values.ts`），这些文件要让 node 直接加载（脚本就是这么用的）。只当类型用的导入写上 `type`（`import { type TemplateDef, hasEditionFields }`）：类型检查开着 `verbatimModuleSyntax`，node 加载时类型当成值也会出错。`src/lib` 里不带 server-only 的文件，架构检查会真的用 node 加载一遍。
- **服务器操作**只放在 `src/lib/<领域>/actions.ts`（架构检查强制校验），页面和组件不自己写 `"use server"` 的函数。开头按情形分四种：做成了要整体刷新页面的用 `changeInSpace((spaceId) => …)`（内置 `{ ok: false, error: EXPIRED }`）；交给 `useActionState` 的表单操作用 `formInSpace(async (spaceId) => { … }, <后缀>)`（内置 `{ error, expired: true }`）；无刷新或返回 void 的空间操作用 `inSpace(async (spaceId) => { … }, <登录过期时的返回值>)`；只关乎账号自己的（改密码、退出所有设备）用 `asUser(async (session) => { … }, <登录过期时的返回值>)`（在 `auth/session.ts`）；注册、登录、退出、找回密码、按邮件里的链接设密码本来不用登录，没有这一层。返回 `ActionResult<T>`（`src/lib/core/result.ts`）或表单状态（`{ error?, expired?, … }`）。登录过期统一用 `auth/model.ts` 的 `EXPIRED`（领域操作通过 `spaces/guard.ts` 间接使用，不必直接依赖 `auth/`）。
- **登录状态变了要清浏览器里的缓存。** 登录、退出、按邮件里的链接设密码、退出所有设备这几个操作里调 `next/cache` 的 `refresh()`，换一个人在同一个浏览器里登录之后看不到上一个人的页面。
- **写数据库的代码只在三个地方**：各模块的 `mutations.ts`、保存藏品的最后一步（`items/save/write.ts`）、公共目录（`catalog/`，脚本往里导资料）。别处只读。
- **预制的模板不是另一种东西。** 书籍、唱片、游戏只是定义写在 `src/lib/templates/built-in.ts` 里、不能删的模板，自己建的类别和它们走同一套，录入表单也一样（基本信息或版本上有要填的，一开头都只出标题）。和它们有关的差别都写在定义里：卡片栏位的形状 `slot`、定死的层 `closed`、怎么算“同一样东西”`identity`。预制的这些是填好的，自己建的类别在类别的“字段”对话框里自己定：封面栏位的形状挑一个，基本信息里的文本字段可以勾一个署名（字段上的 `byline`），“同一样东西”跟着署名走；每个字段能写一句提示（`placeholder`，文本、数字、多选才有地方显示，见 `fields.ts` 的 `showsHint`）和数字字段的单位（`unit`），都跟着字段存；存下来后合成成同一种定义。别处的代码只读定义里的数据（`TemplateDef`），不写 `template.id === "book"` 这样的判断，也不问“是不是自带的”；哪个模板能从豆瓣收录，写在 `src/lib/catalog/douban/link.ts` 的一张表里。`npm run check:arch` 会查出应用代码里写死编号的地方。
- **接口是两个文件**：`src/app/api/<名字>/route.ts` 只做认参数、认登录、调领域；`src/lib/api/<名字>.ts` 是浏览器用的函数和返回值的类型。认登录和找空间用 `currentSpace()`，没登录时它交回 null，由接口自己回 401；按编号取东西要带上空间的条件，别只认登录。图片接口（`src/app/media/[id]/route.ts`）还认分享令牌（网址上的 `share=`）：对得上就按 `shares/model.ts` 的规矩给，对不上再按登录状态认。
- **页面**（`src/app/**/page.tsx`）只读数据、拼组件。读数据之前先 `const spaceId = await requestSpace();`，读数据的组件包在 `PageContent` 里（`components/shared/page-bits.tsx`：它带着 Suspense 边界，还在读取时先画占位，内容到了换上去的那一下从下面轻轻浮上来）；读数据的函数放领域的 `queries.ts`，不放组件里；页面自己用的服务器组件放它旁边的 `_view/`，几个页面共用的放 `src/app/(app)/_views/`。只要认登录的页面（账号页）直接用 `requireSession()`。唯一不用登录的页面是分享出去的公开页（`src/app/s/[token]/page.tsx`）：靠网址上的令牌找数据，读数据放在它旁边的 `_view/` 里，用 `cache` 包着，页面和它的 `generateMetadata` 共用一次查询。
- **分享出去的公开页不缓存、不收录。** 每次请求现查（不加 `use cache`），主人关掉分享马上就打不开；带着 `robots: noindex` 和 `referrer: no-referrer`，因为网址本身就是通行证。它和别的页面一样先送外壳、内容放在 `PageContent` 里，所以关掉的链接状态码也是 200，和站里别的“没找到”一样要看页面里有什么。
- **注释用中文**，写“为什么”和“在哪儿被用”，不把代码念一遍。每个文件开头一两行说它管什么，提到别的文件写清路径。
- **样子上的几样东西只有一份。** 两套主题的颜色、凸起来的东西上沿那道亮边（`--rim`）、几层阴影（`shadow-cover`、`shadow-lift`、`shadow-pop`、`shadow-float`）、陈列架的墙和搁板（`.shelf-wall`、`.shelf-plank`）、内容到了的动画（`.arrival`）都定义在 `src/app/globals.css`，界面里只引用，不另写一份；卡片、面板、弹窗这些凸起来的东西用 `inset-shadow-[0_1px_0_var(--rim)]` 画上沿的亮边。一块地方空着时用 `EmptyState`，不各写各的。
- **常量只有一份。** 一条规矩的数字（名字最长多少个字、最多几张照片、密码至少几位、多长时间里最多试几次）定义在领域能被浏览器加载的文件里，输入框和服务器上的检查都用它。
- **回给界面的几句话要认一认。** 登录、注册、找回密码这些地方，不能让人从回话、状态码或者快慢上试出哪些邮箱注册过：没注册和密码不对是同一句话，邮箱没注册时照样把密码算一遍（`auth/password.ts` 的 `DUMMY_HASH`），邮件发不出去时只记日志。

### 加一样东西时放在哪儿

| 要加的 | 放在 | 别忘了 |
| --- | --- | --- |
| 一个领域概念 | 新建 `src/lib/<名字>/`，只放它自己的事 | 在 `scripts/check-architecture.mts` 的依赖表（`ALLOWED`）里登记，更新上面两张表 |
| 一个服务器操作 | `src/lib/<领域>/actions.ts` | 开头用哪种见“几样固定的写法”；写库的函数放 `mutations.ts`，查询放 `queries.ts` |
| 一个接口 | `src/app/api/<名字>/route.ts` 和 `src/lib/api/<名字>.ts` | 先认登录（`currentSpace()`），按编号取东西时带上空间的条件 |
| 一个页面 | `src/app/<路径>/page.tsx` | 界面放 `src/components/<功能>/`，数据从领域的 `queries.ts` 来 |
| 一个界面功能 | 新建 `src/components/<功能>/` | 只 import `ui/`、`shared/` 和领域里不带 server-only 的文件；先想清楚它不是给已有的事多开的一条路 |
| 一张表、一列 | 藏品这边的表在 `src/db/schema.ts`，底下的表和共用的列在 `src/db/base.ts`，然后 `npm run db:generate` | 迁移文件和代码一起提交，不动已有的迁移；生成完自己在开发库上跑 `npm run db:migrate`（见下面“开发库”） |
| 一个命令 | `scripts/<名字>.mts`，共用的部分放 `scripts/lib/` | 在 `package.json` 的 `scripts` 里登记，README 的“常用命令”里写一行 |

### 改完怎么验证

```bash
npm run check        # 类型检查、lint（零警告）、单元测试、架构检查，四样都过才算完
npm run build        # 交付之前
npm run test:e2e     # 动了页面或交互之后：在真实的浏览器里走一遍，十分钟左右
```

架构检查没过时，输出里每一行都写了是哪个文件、违反了哪条、该改成什么。

**端到端测试**用独立的测试库（`displaydiary_test`，数据库容器第一次启动时建）、独立的图片和邮件目录（`data-test/`）和一台假的豆瓣服务器（端口 3199），不碰开发数据。每次运行前清空测试库、建一个测试账号（`e2e/global-setup.ts`）。spec 从 `./test` 拿 `test` 和 `expect`，它带着一个自动的夹具：每个用例开头登录、结尾退出。几条约定：

- 登录按来源地址限流，所以每个页面都报一个不一样的 `X-Real-IP`（`helpers.ts` 的 `login` 会设）；要试限流的用例自己定死一个。
- 测试服务器不真的发信，邮件写成文件，用例用 `e2e/mail.ts` 读出链接。
- 录入只能在盒子里进行，大多数用例录的东西放在一个共用的“测试盒子”里（`e2e/helpers.ts`）；`boxes.spec.ts` 要从什么都没有开始，所以开头和结尾各清一次测试库。
- **测试在跑的时候不要改项目里的文件**，README、`scripts/` 也算：开发服务器会热更新，跑一半的用例会读到改了一半的代码；改一下服务器还要卡上十来秒，正好撞上的用例会超时。

**开发库**（`.env` 里 `DATABASE_URL` 指的那个）也归改表结构的人：`npm run db:generate` 之后接着跑 `npm run db:migrate`，算这次改动的一部分，不用先问，不要留给用的人。项目还没发布，库里除了公共目录（导进来花了很多时间，别弄丢）没有要保留的数据：旧数据和新的表结构对不上，直接按新的清理，不写保数据的过渡。发布之后这一条要重新定。

### 几个人（或者几个 Agent）同时改

按目录分：一个 `src/lib/<模块>/` 或者一个 `src/components/<功能>/` 归一个人，它们之间只通过领域里不带 server-only 的文件打交道，所以互不挡路。较大的模块内部也已按职责拆好边界，方便并行修改：

- `src/components/item-form/`：子目录（`category/`、`fields/`、`photo/`、`template/`、`title/`、`work/`）各自独立，共用值类型在纯 `.ts` 文件 `fields/values.ts`；顶层按布局编排（`item-form.tsx`）、区块装配（`form-sections.tsx`）、状态生命周期（`use-item-form.ts`）、状态转换接线（`use-form-actions.ts`）与纯状态机（`form-state.ts`、`form-transitions.ts`、`form-layout.ts`）分层，改某一个区块或子能力时不用碰其它区域。
- `src/lib/items/`：保存流程拆成 `prepare.ts` → `layers.ts` → `validate.ts` → `write.ts`（纯规则在 `save/rules.ts`），查询按卡片（`queries/cards.ts` + 纯映射 `card-view.ts`）、作品联想（`queries/lookup.ts`）、版本查找（`queries/lookup-editions.ts`）、详情（`queries/detail.ts`）分开。
- `src/lib/catalog/`：豆瓣共用条目页解析在 `douban/subject-page.ts`，限流常量与状态在 `douban/throttle.ts`，书与唱片各自独立不互相依赖。

两样东西同时只能有一个人在改，改之前先说一声：表结构（`src/db/schema.ts`、`src/db/base.ts` 和迁移）、检查脚本里的依赖表（`ALLOWED`）。端到端测试共用一个测试库和两个固定的端口（3100、3199），同时只能跑一个，跑的时候谁都不要改项目里的文件。
