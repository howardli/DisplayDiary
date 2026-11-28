// 条码解码，只在浏览器里用。
//
// 浏览器自带识别（Chrome 系）能用就用它，省得下载解码程序；
// 不然再加载 WebAssembly 的解码库（barcode-detector，底层是 ZXing）。
// 两边的接口一样，扫码页只跟 detect 打交道。
// 这里的路径都不带扩展名：它只在应用里用，脚本不会直接加载它。

export interface Detector {
  detect(image: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

// 只认商品上常见的条码。两边的格式名恰好一样。
export const FORMATS = [
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "itf",
  "codabar",
] as const;

// 解码程序只要加载一次
let loading: Promise<Detector> | null = null;

export function loadDetector(): Promise<Detector> {
  return (loading ??= pick());
}

// 浏览器自带的识别（Chrome 系有）。TypeScript 的内置类型里还没有它，这里按接口写一份
interface NativeDetector {
  detect(image: CanvasImageSource | ImageData | Blob): Promise<{ rawValue: string }[]>;
}
interface NativeBarcodeDetector {
  new (options: { formats: string[] }): NativeDetector;
  getSupportedFormats(): Promise<string[]>;
}

async function pick(): Promise<Detector> {
  // 浏览器自带的识别。至少要认得 EAN-13，书的条码都是它
  const Native = (
    typeof window === "undefined" ? undefined : (window as unknown as { BarcodeDetector?: NativeBarcodeDetector }).BarcodeDetector
  );
  if (Native) {
    try {
      const supported = await Native.getSupportedFormats();
      if (supported.includes("ean_13")) {
        const native = new Native({
          formats: FORMATS.filter((format) => supported.includes(format)),
        });
        return {
          detect: async (image) => (await native.detect(image)).map(({ rawValue }) => ({ rawValue })),
        };
      }
    } catch {
      // 自带的用不了就换下面的解码库
    }
  }

  // 解码库默认从 jsDelivr 下载解码程序，在国内不一定连得上。改成从自己这里拿。
  const { BarcodeDetector, prepareZXingModule, ZXING_WASM_VERSION } = await import(
    "barcode-detector/ponyfill"
  );
  await prepareZXingModule({
    overrides: {
      locateFile: () => `/api/wasm/zxing-reader?v=${ZXING_WASM_VERSION}`,
    },
  });
  const detector = new BarcodeDetector({ formats: [...FORMATS] });
  return { detect: (image) => detector.detect(image) };
}
