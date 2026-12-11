<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## 这个仓库怎么组织

上面那一段是 Next.js 自己写的。从这里往下是这个仓库自己的规矩：什么东西放在哪儿、谁可以依赖谁、几样固定的写法、改完怎么验证。
这些规矩由 `scripts/check-architecture.mts` 检查（`npm run check:arch`），它查七件事：导入和指令的写法、模块之间谁依赖谁（和文件之间的环）、浏览器里的代码有没有碰到只能在服务器上跑的、文件和函数的长度、有没有在别的文件再导出、写数据库的代码放在哪儿、脚本要用的那部分能不能被 node 直接加载。它报出来的每一处都要改掉；确实要改规矩，先改这份文件和检查脚本，让两边说的始终是同一件事。

### 先记住这五条

1. **目录分三层，各管一层的事。**
   - `src/lib/<领域>/` 是领域：数据怎么存、怎么查、有什么规矩。它不认识界面，也不认识 Next.js（只有碰登录状态的 `auth/`、`spaces/` 和服务器操作里的跳转、刷新用到它）。
   - `src/components/<功能>/` 是界面：怎么画、怎么交互。它不查数据库。
   - `src/app/` 把两层接起来：路由、读数据、调服务器操作。它自己不做别的事。
2. **服务器上的代码有清楚的边界。** 查数据库、读写文件的文件，第一行写 `import "server-only";`。浏览器里的代码一行都不能碰它们，连类型也不从那里拿：要共用的类型放进同目录一个不标 server-only 的 `types.ts`。改数据的入口只有一种：`src/lib/<领域>/actions.ts` 里的服务器操作；真正写库的函数在同一个模块的 `mutations.ts` 里，`queries.ts` 只读。
3. **依赖只指向更基础的方向。** 下面“领域模块”那张表里没写的依赖不许有，只导入类型也算依赖。两个模块互相要用对方的东西时，把那一块挪到更基础的模块去，不要加一条反向的依赖。界面功能之间不互相 import。
4. **一个文件一个职责，名字说明它管什么。** 模块里的文件用一套固定的名字（见“一个模块里的文件各管什么”）。文件不超过 400 行（`app/` 350、`db/` 500、`scripts/` 650），函数不超过 150 行。没有例外，长了就拆。
5. **能算的抽出来算。** 不依赖界面的逻辑（怎么挪、怎么合成、什么情况下显示什么）写成不依赖 React 的纯函数，放在 `.ts` 文件里，挨着配单元测试；组件只负责画和接线。`src/components/item-form/form-transitions.ts`、`src/components/boxes/box-moves.ts`、`src/components/collection/filter-model.ts` 都是这个样子。

### 目录

| 目录 | 放什么 |
| --- | --- |
| `src/db/` | 表结构分两份：`schema.ts` 是藏品这边的表，`base.ts` 是各表共用的列，加上最底下的几张表（用户、空间、成员、会话、邮件里的令牌、限流的计数）。连接 `index.ts`（只能在服务器上用，脚本自己连，见 `scripts/lib/cli.mts`）；`Database`、`Tx` 两个类型 `types.ts`；迁移 `migrations/` |
| `src/types/` | 给没有自带类型定义的包补的类型声明（现在只有 `heic-decode.d.ts`） |
| `src/lib/` | 领域，一个目录一个模块，见下一节 |
| `src/components/ui/` | 基础控件（shadcn 生成的那些，加上 `native-select.tsx`），不含业务，谁都能用。生成的文件只留下项目用到的部分，没人用的子组件、外观、尺寸和参数删掉了（加一样之前先数数有没有人用）；要用时 `npx shadcn add <名字>` 再生成 |
| `src/components/shared/` | 各处共用的小件：页头、分页、骨架屏（`page-bits.tsx`），卡片的两种排法——网格、陈列架（`card-layouts.tsx`），封面（`cover-image.tsx`），像链接的按钮的样式（`link-classes.ts`），指针粗细（`use-coarse-pointer.ts`），左上角的名字（`brand-link.tsx`），卡片上的“已分享”记号（`shared-mark.tsx`） |
| `src/components/layout/` | 表头，和表头上的账号（`account-identity.tsx`：显示现在登录的邮箱，要等请求进来，所以放在 Suspense 边界里） |
| `src/components/auth/` | 帐号的几个表单：登录、注册和找回密码（共用一个只填邮箱的表单）、按邮件里的链接设密码、账号页（改密码、退出所有设备），和它们共用的外壳、小件 |
| `src/components/collection/` | 平铺的藏品：卡片、平铺的一页（`flat-list.tsx`）、搜索和筛选 |
| `src/components/boxes/` | 盒子：首页的格子、盒子页、整理模式（拖动、“移到…”）、排序、弹窗；首页的顺序和排序在 `use-box-order.ts` 里算 |
| `src/components/item-form/` | 录入表单。表单本体在根上；`fields/` 是控件，`title/` 是标题输入框（联想、贴链接收录），`work/` 是关联作品和挑版本，`category/`、`template/` 是类别和模板的管理，`photo/` 是拍照上传；`add-hub.tsx`、`saved-notice.tsx` 是添加页的入口和保存后的提示 |
| `src/components/item-detail/` | 一件藏品的内容（`item-body.tsx`，自己的详情页和分享出去的公开页都用它）：相册、标题下面的徽标和资料、分享按钮、删除按钮、保存后的提示；怎么摆在 `presentation.ts` 里算（纯函数） |
| `src/app/` | 路由和接线：`page.tsx`、`layout.tsx`、`error.tsx`、`api/<名字>/route.ts`、`media/[id]/route.ts`。`_views/`、`_view/` 是只给页面用的服务器组件（读数据、拼页面）：下划线开头的目录不成为路由。`s/[令牌]/` 是分享出去的公开页，不用登录 |
| `src/proxy.ts` | 路由之前的乐观检查（没登录 cookie 就送去登录页），和不用登录的页面名单（登录那几页，和分享出去的公开页 `s/[令牌]`） |
| `src/instrumentation.ts` | 服务器启动时的一次性检查（现在只有发邮件的配置和站点的地址）。配置不全就在这儿报错，不让启动 |
| `scripts/` | 命令行脚本，一个命令一个文件；`scripts/lib/` 是它们共用的小工具；`scripts/data/` 是名单和备份 |
| `e2e/` | 端到端测试 |

`src/components/` 和 `src/lib/` 根下不放文件（`src/lib/utils.ts` 是 shadcn 登记的占位，没有人用）。

### 领域模块（`src/lib/`）

一个模块可以依赖表里写着的模块，以及它们更下面的。表从上到下是从基础到具体：越靠下的越知道得多。值导入和 `import type` 都算：要共用的类型放在更低的模块里（比如各模块的 `types.ts`、`model.ts`），别反过来拿。

| 模块 | 管什么 | 可以依赖 |
| --- | --- | --- |
| `core/` | 谁也不依赖的小工具：日期的写法（可以只写到年、年月）、文字的收拾（`text.ts`：压掉多余的空白、从一段文字里读数字、收拾名字 `cleanName`、给 LIKE 转义 `escapeLike`）、ISBN 的收拾 `normalizeIsbn` 和它在外部编号里的来源名 `ISBN_SOURCE`（`isbn.ts`，录入时的联想和从豆瓣读 ISBN 共用） | — |
| `db/` | 表结构和连接 | — |
| `storage/` | 图片存储，第一版存在本地目录；`index.ts` 是入口 | — |
| `images/` | 图片的配置、转码（照片三档、目录封面两档）、地址、版面（栏位、排一行） | `core` |
| `tags/` | 标签：清理、联想、查询（`queries.ts`）、改动（`mutations.ts`）；`types.ts` 是浏览器也用的类型 | `db` |
| `works/` | 作品：中文名和别名、“是不是同一样东西”的判断、标题的各种写法 | `core`、`templates` |
| `templates/` | 模板：字段的数据结构（`definition.ts`）、自带的三个（`built-in.ts`）、候选项（`options.ts`）、自己加的字段怎么合成和校验（`fields.ts`、`validation.ts`、`schema.ts`）、按模板读值的写法（`values.ts`）、查询、改动、服务器操作 | `core`、`db`、`tags`、`spaces`、`auth` |
| `categories/` | 类别（录入时选的分类，一个类别用一个模板）：`model.ts` 是常量和纯函数，另有查询、改动和服务器操作 | `db`、`core`、`templates`、`spaces`、`auth` |
| `media/` | 图片的数据库记录：查询（`queries.ts`），插入、挂到藏品或版本上、删除时连文件一起删（`mutations.ts`）；`types.ts` 是浏览器也用的类型 | `db`、`images`、`storage` |
| `mail/` | 发邮件：接口 `mail.ts`，走 SMTP 的实现（`smtp.ts`）和写成本地文件的实现（`file.ts`），`index.ts` 按环境变量挑一个 | — |
| `auth/` | 帐号和登录：邮箱、密码、令牌的规矩（`model.ts`），密码的哈希（`password.ts`），限流的规矩（`throttle.ts`，纯计算）和记数的几步（`limits.ts`），会话（`session.ts`），发出去的几封邮件（`emails.ts`），查询、改动、服务器操作（注册、登录、退出、找回密码、按邮件里的链接设密码、改密码、退出所有设备）。`types.ts`、`model.ts`、`cookie.ts`、`safe-redirect.ts` 浏览器也能用 | `db`、`mail` |
| `spaces/` | 每个人自己的空间（第一次用到时建出来，`mutations.ts`）；`guard.ts` 里是页面、服务器操作和接口开头的那两件事：认登录、找这个人的空间 | `db`、`auth` |
| `add/` | 添加页的几个入口之间传递的东西（记在网址上的照片、关键词、入口），和跟着它们的两条上限（标题的字数 `TITLE_MAX`、照片的张数 `MAX_PHOTOS`） | — |
| `api/` | 给浏览器用的接口函数和返回值的类型，一个接口一个文件，对应 `src/app/api/<名字>/route.ts` | `templates`、`works`、`items` |
| `catalog/` | 公共目录：`douban/` 解析豆瓣的书和唱片，`launchbox/` 读 LaunchBox 的游戏数据库并同步，`store/` 把资料和封面写进目录；根上是中文名和别名（`aliases.ts`）、按新规则重算（`rebuild.ts`）、从存下来的原始资料里读出一项（`raw.ts`）。目录里的书和唱片一个条目一个作品、一个版本（`store/subjects.ts`），不归并；只有游戏按标题归成一个作品（`launchbox/editions.ts`） | `db`、`core`、`templates`、`works`、`images`、`storage` |
| `items/` | 藏品：`types.ts` 是交给页面的数据，`filters.ts` 是筛选条件和网址，`payload.ts` 是提交上来的数据，`save/` 是保存的几步，`queries/` 是查询，`mutations.ts` 是删除和自己录的东西并到已有的下面，`actions.ts` 是服务器操作 | `db`、`core`、`templates`、`tags`、`categories`、`works`、`media`、`images`、`spaces`、`auth`、`add` |
| `areas/` | 盒子（表和函数的名字里还是 area）：查询、改动、顺序（`order.ts`：盒子里藏品按什么排、首页的盒子按什么排；后者记在 `spaces` 表的 `box_sort` 一列上，读写也归这个模块。顺序只有一条规矩：看到的顺序就是顺序，自动排的时候挪了，就按看到的顺序写进位置、改成手动排列；只换排序不动位置，见 `mutations.ts`）、链接（`links.ts`）、名字长度（`model.ts`）、服务器操作 | `db`、`core`、`templates`、`categories`、`items`、`images`、`spaces`、`auth` |
| `shares/` | 分享链接（一件藏品一条，表是 `item_shares`）：公开页的路径和令牌的样子（`links.ts`，浏览器也能用），带着令牌能不能取一张图（`model.ts`，纯计算），查询（`queries.ts`），改动（`mutations.ts`：开始分享、关掉），服务器操作。它只认表结构，不依赖 `items`：公开页先按令牌找到藏品，再用 `items` 的查询取资料，两边由页面拼起来 | `db`、`auth`、`spaces` |

界面：`components/<功能>` 可以依赖 `components/ui`、`components/shared` 和上表里不带 server-only 的文件。功能之间不互相 import；要用的东西两个功能都要，就挪到 `components/shared/` 去。
页面（`src/app/`）可以依赖所有的界面功能和领域。脚本只能用 `scripts/lib/` 和领域能让 node 直接加载的那部分。
实际的依赖是什么样，`npm run check:arch -- --graph` 打得出来。

### 一个模块里的文件各管什么

领域模块里的文件用下面这些名字。见到名字就知道该去哪儿找，加东西时也按这个落。

| 名字 | 管什么 | 浏览器里能不能用 |
| --- | --- | --- |
| `types.ts` | 这个模块交给别处用的类型：接口的返回值、页面和组件之间传的数据。只有类型 | 能 |
| `model.ts`、`definition.ts`、`options.ts`、`built-in.ts`、`fields.ts` | 数据结构和规矩：常量、纯函数 | 能 |
| `validation.ts`、`schema.ts`、`payload.ts` | 提交上来的数据怎么校验、怎么变成要存的样子 | 能 |
| `values.ts`、`order.ts`、`links.ts`、`normalize.ts`、`filters.ts`、`throttle.ts` | 读值、排序、网址、限流的规矩这类纯计算 | 能 |
| `queries.ts`（或者一个 `queries/` 目录） | 查数据库，只读 | 不能 |
| `mutations.ts` | 写数据库；校验也在里面，和 `queries.ts` 相对着放 | 不能 |
| `actions.ts` | 服务器操作（第一行 `"use server"`），页面和组件唯一能调的写入口。动藏品、盒子、类别、模板这些的，函数开头都是 `inSpace(...)` 或者 `changeInSpace(...)`；只关乎账号自己的（改密码、退出所有设备）开头是 `asUser(...)`；注册、登录、退出、找回密码、按邮件里的链接设密码本来不用登录，没有这一层 | 浏览器 import 它，函数只在服务器上执行 |
| `guard.ts` | `requestSpace`（页面读数据之前调）、`inSpace`（服务器操作的开头）、`changeInSpace`（改了盒子、类别、模板这类会出现在好几个页面上的东西，做成了就整体刷新）和 `currentSpace`（接口里认登录、找空间）：认登录、找这个人的空间；登录过期时交回调用方给的代替值 | 不能 |
| `index.ts` | 一件分成几步的事的入口，只写这几步的先后（比如 `items/save/index.ts`：准备 → 合成 → 校验 → 写） | 看它引的东西 |
| `*.test.ts` | 单元测试，挨着被测的文件放；只测不查数据库的纯函数 | — |

一个符号只从定义它的文件导出，不在别的文件再导出一次：要它的人直接去定义它的地方拿。

### 几样固定的写法

- **指令在第一行。** `"use client"`、`"use server"`、`import "server-only"` 都写在文件的最前面，说明注释跟在后面。
- **导入的写法分两种。**
  - `src/app/`、`src/components/`、`src/proxy.ts`、`src/instrumentation.ts`：跨目录用 `@/` 别名，不带扩展名（`@/lib/items/types`）；同一个目录里用 `./名字`。
  - `src/lib/`、`src/db/`、`scripts/`：一律用相对路径，带着扩展名（`../templates/values.ts`）。这些文件要能让 node 直接加载（脚本就是这么用的），别名和省掉的扩展名它都不认。
  - 只当类型用的导入要写上 `type`（`import { type TemplateDef, hasEditionFields }`）。类型检查开着 `verbatimModuleSyntax`，漏写了会报错；node 加载时类型当成了值，也会出错。`src/lib` 里不带 server-only 的文件，架构检查会真的用 node 加载一遍。
- **服务器操作**只放在 `src/lib/<领域>/actions.ts`。动藏品、盒子、类别、模板的，开头是 `inSpace(async (spaceId) => { … }, <登录过期时的返回值>)`；交回 `{ ok }` 的那些，做成了要整体刷新页面的，开头用 `changeInSpace((spaceId) => …, <登录过期时的返回值>)`。只关乎账号自己的（改密码、退出所有设备）开头是 `asUser(async (session) => { … }, <登录过期时的返回值>)`（在 `auth/session.ts`）。返回值是 `{ ok: true, … }` 或者 `{ ok: false, error }`；交给 `useActionState` 的那些回的是表单状态（`{ error?, … }`，见 `auth/types.ts` 和 `items/actions.ts` 的 `SaveState`）。登录过期时回给界面的那句话是 `auth/model.ts` 的 `EXPIRED`。页面和组件从 `actions.ts` import，不自己写 `"use server"` 的函数。
- **登录状态变了要清浏览器里的缓存。** 登录、退出、按邮件里的链接设密码、退出所有设备这几个操作里调 `next/cache` 的 `refresh()`：浏览器里缓存的页面会整个作废，换一个人在同一个浏览器里登录之后看不到上一个人的页面。
- **写数据库的代码只在三个地方**：各模块的 `mutations.ts`、保存藏品的最后一步（`items/save/write.ts`）、公共目录（`catalog/`，脚本往里导资料）。别处只读。
- **接口**是两个文件：`src/app/api/<名字>/route.ts` 只做认参数、认登录、调领域；`src/lib/api/<名字>.ts` 是浏览器用的那个函数和返回值的类型。认登录和找空间用 `currentSpace()`，没登录时它交回 null，由接口自己回 401。按编号取东西的地方要带上空间的条件，别只认登录。图片接口（`src/app/media/[id]/route.ts`）还认分享令牌（网址上的 `share=`）：对得上就按 `shares/model.ts` 的规矩给，对不上再按登录状态认。
- **页面**（`src/app/**/page.tsx`）只读数据、拼组件。读数据之前先 `const spaceId = await requestSpace();`（等真正的请求进来、认登录、找到这个人的空间），要放在 Suspense 边界里面。读数据的函数放领域里（`queries.ts`），不放组件里；一个页面自己用的服务器组件放它旁边的 `_view/`，几个页面共用的放 `src/app/(app)/_views/`。不读藏品、只要认登录的页面（账号页）直接用 `requireSession()`。唯一不用登录的页面是分享出去的公开页（`src/app/s/[token]/page.tsx`）：它靠网址上的令牌找数据，那几步读数据放在它旁边的 `_view/` 里，用 `cache` 包着，页面和它的 `generateMetadata` 共用一次查询。
- **分享出去的公开页不缓存、不收录。** 那一页每次请求现查（不加 `use cache`），主人关掉分享马上就打不开；它带着 `robots: noindex` 和 `referrer: no-referrer`，因为这一页的网址本身就是通行证。它和别的页面一样先送外壳、内容放在 Suspense 里，所以关掉的链接状态码也是 200，和站里别的“没找到”一样要看页面里有什么。
- **注释用中文**，写“为什么”和“在哪儿被用”，不把代码念一遍。每个文件开头一两行说它管什么；提到别的文件时写清路径。
- **常量只有一份。** 一条规矩的数字（名字最长多少个字、最多几张照片、密码至少几位、多长时间里最多试几次）定义在领域能被浏览器加载的文件里，输入框和服务器上的检查都用它。
- **回给界面的那几句话要认一认。** 登录、注册、找回密码这些地方，不能让人从回话、状态码或者快慢上试出哪些邮箱注册过：没注册和密码不对是同一句话，邮箱没注册时照样把密码算一遍（`auth/password.ts` 的 `DUMMY_HASH`），邮件发不出去时只记日志。

### 加一样东西时放在哪儿

| 要加的 | 放在 | 别忘了 |
| --- | --- | --- |
| 一个领域概念 | 新建 `src/lib/<名字>/`，只放它自己的事 | 在 `scripts/check-architecture.mts` 的依赖表里登记它能依赖谁，更新上面两张表 |
| 一个服务器操作 | `src/lib/<领域>/actions.ts` | 动藏品、盒子的开头 `inSpace` 或 `changeInSpace`，只关乎账号的开头 `asUser`；写数据库的函数放 `mutations.ts`，查询放 `queries.ts` |
| 一个接口 | `src/app/api/<名字>/route.ts` 和 `src/lib/api/<名字>.ts` | 接口先认登录（`currentSpace()`），按编号取东西时带上空间的条件 |
| 一个页面 | `src/app/<路径>/page.tsx` | 界面放 `src/components/<功能>/`，数据从领域的 `queries.ts` 来 |
| 一个界面功能 | 新建 `src/components/<功能>/` | 只 import `ui/`、`shared/` 和领域里不带 server-only 的文件 |
| 一张表、一列 | 藏品这边的表在 `src/db/schema.ts`，用户、空间这些底下的表和各表共用的列在 `src/db/base.ts`，然后 `npm run db:generate` | 迁移文件和代码一起提交；不动已有的迁移；生成完自己在开发库上跑 `npm run db:migrate`，不要留给用的人（见下面“开发库”） |
| 一个命令 | `scripts/<名字>.mts`，共用的部分放 `scripts/lib/` | 在 `package.json` 的 `scripts` 里登记，README 的“常用命令”里写一行 |

### 改完怎么验证

```bash
npm run check        # 类型检查、lint（零警告）、单元测试、架构检查，四样都过才算完
npm run build        # 交付之前
npm run test:e2e     # 动了页面或交互之后：在真实的浏览器里走一遍，十分钟左右
```

端到端测试用的是独立的测试库（`displaydiary_test`）和假的豆瓣服务器，每次运行前会清空测试库，再建一个测试用的账号（`e2e/seed-test-account.ts`）。spec 从 `./test` 拿 `test` 和 `expect`：它带着一个自动的夹具，每个用例开头登录、结尾退出。登录是按来源地址限流的，所以每个页面都报一个不一样的 `X-Real-IP`（`helpers.ts` 的 `login` 会设），要试限流的用例自己定死一个。测试服务器不真的发信，邮件写成文件，用例用 `e2e/mail.ts` 从里面读出链接。测试在跑的时候不要改项目里的文件：开发服务器会热更新，跑一半的用例会读到改了一半的代码；README、`scripts/` 这种和页面没关系的也算，只要开着浏览器（测试就是），改一下服务器就要卡上十来秒，正好撞上的用例会超时。
架构检查没过时，输出里每一行都写了是哪个文件、违反了哪条、该改成什么。

开发库（`.env` 里 `DATABASE_URL` 指的那个库）也归改表结构的人：`npm run db:generate` 之后接着跑 `npm run db:migrate`，算这次改动的一部分，不要留给用的人，也不用先问。项目还没发布，库里除了公共目录（导进来花了很多时间，别弄丢）没有要保留的数据：旧数据和新的表结构对不上，直接按新的清理，不写保数据的过渡。发布之后这一条要重新定。

### 几个人（或者几个 Agent）同时改

按目录分：一个 `src/lib/<模块>/` 或者一个 `src/components/<功能>/` 归一个人，它们之间只通过领域里不带 server-only 的文件打交道，所以互不挡路。两样东西同时只能有一个人在改，改之前先说一声：表结构（`src/db/schema.ts`、`src/db/base.ts` 和迁移）、检查脚本里的依赖表（`ALLOWED`）。端到端测试共用一个测试库和两个固定的端口（3100、3199），同时只能跑一个，跑的时候谁都不要改项目里的文件。
