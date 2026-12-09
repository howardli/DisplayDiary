import { seedTestAccount } from "./seed-test-account";
import { wipeTestSpace } from "./wipe-test-space";

/**
 * 每次运行之前把测试库清空：藏品、盒子、自己建的类别和模板、自己录的作品和版本，
 * 还有在自带的模板上加的字段，以及它们的图片文件；再备一个测试用的账号。怎么清在 wipe-test-space.ts 里。
 */
export default async function globalSetup() {
  await wipeTestSpace();
  await seedTestAccount();
}
