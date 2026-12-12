// 表单里字段的取值类型，放在纯 .ts 文件里，状态计算模块不用反过来导入界面组件（field-input.tsx）。
// 数字在表单里先按文字保存，提交时由服务器转成数字。

export type FieldValue = string | number | boolean | string[] | undefined;
export type FormValues = Record<string, FieldValue>;
