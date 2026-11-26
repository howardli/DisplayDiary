// heic-decode 自带的包里没有类型定义，这里按它的实际接口补一份。
declare module "heic-decode" {
  interface DecodedHeic {
    width: number;
    height: number;
    // RGBA 排列的像素，和浏览器里的 ImageData 一样
    data: Uint8ClampedArray;
  }

  /** 解码文件里的第一张图，并且已经按拍摄方向摆正。 */
  export default function decode(input: {
    buffer: Uint8Array | ArrayBuffer;
  }): Promise<DecodedHeic>;
}
