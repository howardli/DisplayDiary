import { Suspense } from "react";
import type { Metadata } from "next";
import { after, connection } from "next/server";
import { redirect } from "next/navigation";
import { saveItemAction } from "@/app/items/actions";
import { SavedNotice } from "@/components/saved-notice";
import { LookingUpCode } from "@/components/scan/looking-up-code";
import { ItemForm } from "@/components/item-form/item-form";
import {
  initialForNew,
  type FormEntry,
  type FormInitial,
  type FormNotice,
} from "@/components/item-form/form-state";
import { FormSkeleton, PageHeading } from "@/components/page-bits";
import { parseEntry, parsePhotoIds } from "@/lib/add/flow";
import { resolveBarcode } from "@/lib/barcode/resolve";
import { addHref, newItemsHref, scanHref } from "@/lib/areas/links";
import { listAreas, requireEntryBox, type AreaOption } from "@/lib/areas/queries";
import { categoryForTemplate, FREE_CATEGORY_ID } from "@/lib/categories/model";
import { listAllCategories } from "@/lib/categories/queries";
import { requireSession } from "@/lib/auth";
import { TemplateSet } from "@/lib/templates/model";
import { listTemplates } from "@/lib/templates/queries";
import {
  initialFromCode,
  initialFromEdition,
  initialFromWork,
} from "@/lib/items/form-initial";
import type { SearchParams } from "@/lib/items/filters";
import {
  getEditionForForm,
  getWorkForForm,
  lookupWorkEditions,
} from "@/lib/items/queries";
import { deleteOrphanMedia, findPendingUploads } from "@/lib/media/queries";
import { getDefaultSpaceId } from "@/lib/spaces";
import { listUsedTags } from "@/lib/tags/queries";

export const metadata: Metadata = {
  title: "录入藏品",
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

// “保存并再来一个”回到哪里：从哪个入口来的，就回到哪里，还是在这个盒子里
const againFrom = (boxId: string): Record<FormEntry, { href: string; label: string } | null> => ({
  manual: null,
  photo: { href: newItemsHref(boxId, { entry: "photo" }), label: "保存并再拍一个" },
  scan: { href: scanHref(boxId), label: "保存并再扫一个" },
  search: { href: addHref(boxId), label: "保存并再搜一个" },
});

export default function NewItemPage({ searchParams }: PageProps<"/items/new">) {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <NewItemShell searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * 录入表单。从哪儿来、带着什么，都记在网址上：
 * - edition / work：搜到或者扫到了一个现成的版本或作品；
 * - barcode：扫到了一个条码，还没去找它对应的东西；
 * - photos：已经在添加页拍好的照片；
 * - q：搜索没找到，带着关键词来新建；
 * - imported：从添加页贴了一个豆瓣的链接，刚刚收录进目录。表单顶上说一声（nocover 是封面没下到）；
 * - entry：从哪个入口来的，决定照片放在哪儿、保存之后回到哪里；
 * - box：在哪个盒子里录。录入只能从盒子进，新藏品放进它（表单里还能换成别的盒子）。
 *
 * 页面分两步发出来：先出标题和已经拍好的照片，表单等条码查完再出。
 * 带着条码来的时候可能要去一趟豆瓣，等几秒，中间先说一声在查什么。
 */
async function NewItemShell({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // 先声明等真正的请求进来再往下走：预渲染阶段不读登录状态，也不查数据库。
  await connection();
  await requireSession();
  const params = await searchParams;
  const spaceId = await getDefaultSpaceId();

  // 录入只能在盒子里进行。网址上没带盒子、或者盒子已经不在了，回首页去挑一个
  const box = await requireEntryBox(spaceId, params.box);
  if (!box) redirect("/");

  // 顺手清理上传了却没有保存的图片。等页面发出去之后再做，不拖慢打开的速度。
  after(() => deleteOrphanMedia());

  const photoIds = await findPendingUploads(spaceId, parsePhotoIds(params.photos));
  const typedCode = first(params.barcode);
  const lookingUp = typeof typedCode === "string" && typedCode !== "";

  return (
    <main className="px-4 py-8 sm:px-6">
      <div className="mx-auto mb-9 w-full max-w-3xl">
        <PageHeading title="录入藏品" backHref={addHref(box.id)} />
      </div>
      <Suspense
        fallback={lookingUp && typeof typedCode === "string" ? <LookingUpCode code={typedCode} /> : <FormSkeleton />}
      >
        <NewItemBody spaceId={spaceId} box={box} params={params} photoIds={photoIds} />
      </Suspense>
    </main>
  );
}

/** 表单本身。带着条码来的时候，这里要先找到它对应的东西。 */
async function NewItemBody({
  spaceId,
  box,
  params,
  photoIds,
}: {
  spaceId: string;
  box: AreaOption;
  params: SearchParams;
  photoIds: string[];
}) {
  const entry = parseEntry(params.entry);

  // 条码的解析可能要去一趟豆瓣，等几秒。先把别的读起来，两件事一起做
  const typedCode = first(params.barcode);
  const scan =
    typeof typedCode === "string" && typedCode !== "" ? resolveBarcode(spaceId, typedCode) : null;

  const editionId = first(params.edition);
  const workId = first(params.work);
  const [categories, templates, areas, tags, edition, work] = await Promise.all([
    listAllCategories(spaceId),
    listTemplates(spaceId),
    listAreas(spaceId),
    listUsedTags(spaceId),
    typeof editionId === "string" ? getEditionForForm(spaceId, editionId) : null,
    typeof workId === "string" ? getWorkForForm(spaceId, workId) : null,
  ]);
  const templateSet = new TemplateSet(templates);
  // 作品认的是模板，表单要的是类别：用它那个模板的类别里挑一个
  const categoryOf = (templateId: string) =>
    categoryForTemplate(categories, templateId)?.id ?? FREE_CATEGORY_ID;

  // 扫到的码对上了一个现成的版本：再把这个版本读出来
  const resolved = scan ? await scan : null;
  const scanned =
    resolved?.result.status === "edition"
      ? await getEditionForForm(spaceId, resolved.result.editionId)
      : null;

  let initial: FormInitial;
  let notice: FormNotice | undefined;
  if (edition) {
    initial = initialFromEdition(edition, categoryOf(edition.templateId), photoIds);
    // 从添加页贴了一个豆瓣的链接，刚刚收进目录的：说一声。封面没下到不算失败，下次再贴这个链接会再试
    const imported = first(params.imported);
    if (imported === "ok" || imported === "nocover") {
      notice = {
        text:
          "已经从豆瓣收录进公共目录，以后搜得到。" +
          (imported === "nocover" ? "封面暂时没下到，下次再贴一次这个链接会再试。" : ""),
      };
    }
  } else if (work) {
    // 它有好几个版本时，表单先让人挑是哪一个。列表在这里就读好，表单一出来就是卡片
    const editions =
      work.editionCount > 1 ? await lookupWorkEditions(spaceId, work.workId) : [];
    initial = initialFromWork(work, categoryOf(work.templateId), photoIds, editions);
  } else if (resolved) {
    const { parsed, result } = resolved;
    if (scanned) {
      initial = initialFromEdition(scanned, categoryOf(scanned.templateId), photoIds);
      if (result.status === "edition" && result.source === "douban") {
        notice = {
          text:
            "豆瓣上找到了这本书，已经加进公共目录。" +
            (result.coverMissing ? "封面暂时没下到，以后重跑导入脚本会补上。" : ""),
        };
      }
    } else if (result.status === "item") {
      // 这个码记在一件自由添加的藏品上
      initial = { ...initialForNew(FREE_CATEGORY_ID, photoIds), item: { barcode: parsed.code } };
      notice = {
        text: `这个条码对应的东西你已经录过了：《${result.title}》。`,
        href: `/items/${result.itemId}`,
        linkText: "打开看看",
      };
    } else if (result.status === "invalid") {
      initial = initialForNew(FREE_CATEGORY_ID, photoIds);
      notice = {
        text: "这个条码没读对：位数或者最后一位对不上，多半是扫的时候没看清楚。可以回去再扫一次，或者手动填。",
      };
    } else {
      // 没查到、对上的版本已经不在了，或者豆瓣拒绝了访问。条码先记在藏品上。
      // 是 ISBN 的话，从能扫 ISBN 的那个类别（书籍）开始填
      const start = initialFromCode(
        parsed.code,
        parsed.isbn,
        result.status === "blocked"
          ? "blocked"
          : result.status === "edition" || result.looked
            ? "nowhere"
            : "skipped",
        categories.find(
          (item) => !item.hidden && templateSet.def(item.templateId)?.barcodeKey === "isbn",
        )?.id,
        photoIds,
      );
      initial = start.initial;
      notice = start.notice;
    }
  } else {
    // 网址上带了类别就直接选好。不是这个空间能用的类别，或者带着的东西已经不在了，就当没选
    const requested = first(params.category);
    initial = initialForNew(
      typeof requested === "string" && categories.some((item) => item.id === requested)
        ? requested
        : undefined,
      photoIds,
    );
    const query = first(params.q);
    if (typeof query === "string") initial.title = query.trim().slice(0, 300);
  }
  // 新录的藏品放进进来的这个盒子。表单里还能换成别的
  initial = { ...initial, areaId: box.id };

  const again = againFrom(box.id)[entry];
  const savedId = first(params.saved);
  const savedTitle = first(params.savedTitle);

  // 离开的页面会被藏起来留着，回到同一个网址时接着用。所以带着不同的东西再来时，
  // 要按带来的东西认成另一张表单，不然上一张里填的还在。“已保存”的提示不算，它出现后会被去掉
  const formKey = JSON.stringify({
    entry,
    category: first(params.category) ?? "",
    edition: edition?.editionId ?? "",
    work: work?.workId ?? "",
    barcode: typedCode ?? "",
    photos: photoIds,
    q: first(params.q) ?? "",
    box: box.id,
  });

  return (
    <>
      <ItemForm
        key={formKey}
        action={saveItemAction}
        initial={initial}
        areas={areas}
        categories={categories}
        templates={templates}
        usedTags={tags.map((tag) => tag.name)}
        cancelHref={addHref(box.id)}
        entry={entry}
        continueHref={again?.href}
        continueLabel={again?.label}
        notice={notice}
      />
      {typeof savedId === "string" && typeof savedTitle === "string" && (
        <SavedNotice itemId={savedId} title={savedTitle.slice(0, 300)} />
      )}
    </>
  );
}
