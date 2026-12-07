// 没有人引用这个文件：界面组件直接从 cn 包里拿 cn。留着它是因为 components.json 里给 shadcn 的 CLI
// 登记了 "@/lib/utils" 这个别名（"utils" 一项），CLI 生成组件时按它来找。
export { cn } from "cn"
