// 输入类控件共用的外观：很淡的一圈细线加一层薄薄的底色，比一个硬框柔和；里面比外面暗一点点，像凹下去的一格。
// 指上去细线深一点，点进去是一圈金色。输入框、多行输入和下拉框都用它，看起来才是一家人。
export const field =
  "border border-input bg-foreground/[0.035] inset-shadow-[0_1px_2px_rgb(0_0_0/0.06)] transition-[border-color,box-shadow,background-color] outline-none hover:border-foreground/25 placeholder:text-muted-foreground/80 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/60 dark:aria-invalid:ring-destructive/40"
