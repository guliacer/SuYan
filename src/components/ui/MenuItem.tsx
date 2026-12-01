import type { MouseEvent, ReactNode } from "react";

/**
 * 悬浮菜单项 —— 工具栏「导入 / 图像工具 / 导出」三个收纳菜单的统一条目实现。
 *
 * 形态契约：
 * - 高度 30px，圆角 8px，左侧固定 16px 图标槽（图标 14px），保证所有条目文字左边缘对齐。
 * - `danger` 用于删除等破坏性操作：文字与图标走 danger 色，hover 走 danger-soft 底色。
 * - `active` 用于视图类工具（适应窗口 / 旋转 / 镜像）：图标右上角一个主色小圆点，
 *   表示该操作当前处于生效态，避免「收进菜单 = 状态不可见」。
 * - `hint` 是右侧 11px 次要提示（如「右键设参数」），不参与点击。
 *
 * 交互契约：菜单项的右键语义由调用方通过 `onContextMenu` 自行定义（如压缩参数、
 * 记住朝向）；`onSelect` 只负责左键主行为。
 */
export type MenuItemProps = {
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
  icon?: ReactNode;
  label: string;
  onSelect: () => void;
  onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
};

export function MenuItem({
  active = false,
  danger = false,
  disabled = false,
  hint,
  icon,
  label,
  onSelect,
  onContextMenu,
}: MenuItemProps) {
  return (
    <button
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/35 disabled:cursor-not-allowed disabled:opacity-40 ${
        danger
          ? "text-danger hover:bg-danger-soft focus-visible:bg-danger-soft"
          : active
            ? "text-primary hover:bg-primary-soft focus-visible:bg-primary-soft"
            : "text-foreground hover:bg-primary-soft focus-visible:bg-primary-soft"
      }`}
      disabled={disabled}
      role="menuitem"
      type="button"
      onClick={onSelect}
      onContextMenu={onContextMenu}
    >
      <span className="relative flex size-4 shrink-0 items-center justify-center text-current">
        {icon}
        {active ? <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-primary" /> : null}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint ? <span className="shrink-0 text-[11px] font-normal text-muted/70">{hint}</span> : null}
    </button>
  );
}

/** 菜单内的分组分隔线：逻辑分组（如视图工具 / 危险操作）之间使用。 */
export function MenuDivider() {
  return <span aria-hidden="true" className="mx-2 my-1 block h-px bg-border/80" />;
}
