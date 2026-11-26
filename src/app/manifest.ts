import type { MetadataRoute } from "next";

// 让这个应用可以像原生应用一样添加到手机的主屏幕上。
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "陈列日记",
    short_name: "陈列日记",
    description: "陈列和管理你的藏品",
    lang: "zh-CN",
    start_url: "/",
    display: "standalone",
    // 和深色主题的背景色一致
    background_color: "#0a0a0a",
    theme_color: "#0a0a0a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
