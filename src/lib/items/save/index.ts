import "server-only";
// 保存藏品：新建或者修改。saveItem 把保存分成四步，每一步在同一个目录下的一个文件里。只能在服务器端使用。
import type { ItemPayload } from "../payload.ts";
import type { SaveResult } from "./context.ts";
import { resolveLayers } from "./layers.ts";
import { prepare } from "./prepare.ts";
import { validate } from "./validate.ts";
import { write } from "./write.ts";

/**
 * 保存一个藏品。
 *
 * 藏品挂着版本，版本挂在作品下。每一样作品、每一个版本都有自己的来源：公共目录里的只能引用，
 * 归这个空间的能改（见 src/lib/items/source.ts）。这里能不能动一层资料只看它归不归这个空间，不看是从哪儿进到表单的。
 *
 * 新建时分三种情况，由表单传来的编号决定：
 * - 带 editionId：选了现成的版本；
 * - 带 workId：在已有的作品下自己填一个版本。填的资料和它名下某个版本一模一样时直接用那个，不再建一个重复的；
 * - 都没有：新建作品和版本，都是这个空间自己的。哪怕和已经有的同一样东西，也照样另成一个：
 *   并不并不在保存时做，由人在藏品的详情页上确认（见 src/lib/items/queries/merge.ts）。
 *
 * 选了现成的版本：目录里的版本作品和版本都不动，只填藏品这一层；自己填过的版本照常按提交的内容更新。
 *
 * 带 id 时是修改：藏品、它挂着的作品和版本按提交的内容更新，目录里的原样不动。
 * 带的版本和原来的不一样，就是换到了别的版本上（见编辑页的“换成别的版本”）；原来的版本是自己填的、
 * 换走以后没有藏品在用了，一并删掉。
 *
 * 类别用的模板决定按哪套字段来记。自由添加没有模板，也没有作品和版本，信息全记在藏品层。
 *
 * 分四步，各步的说明在各自的文件里：
 * 1. prepare：认出类别和模板，定下挂在哪个作品、哪个版本下；
 * 2. resolveLayers：定下作品层、版本层各记什么，在已有的作品下自己填的版本和它名下某个一模一样时用那个；
 * 3. validate：核对藏品层、关联、照片、盒子，有不对的回给表单，什么都不写；
 * 4. write：一个事务写进库，提交之后再动图片文件。
 * 前三步里任何一步回话了，后面的都不做。
 */
export async function saveItem(spaceId: string, payload: ItemPayload): Promise<SaveResult> {
  const prepared = await prepare(spaceId, payload);
  if (!prepared.ok) return prepared;
  const saving = prepared.saving;
  await resolveLayers(saving);
  return (await validate(saving)) ?? (await write(saving));
}
