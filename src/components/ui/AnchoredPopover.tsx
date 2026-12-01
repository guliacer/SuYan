import { useLayoutEffect, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

type Props = {
  anchorRef: RefObject<HTMLElement | null>;
  children: ReactNode;
  label: string;
  onClose: () => void;
  width?: number;
  /** 菜单形态：收紧内边距与圆角，让菜单项自行承担行高与 hover 底色。 */
  compact?: boolean;
};
/** Fixed portal popovers remain visible inside clipped and scrolling workspaces. */
export function AnchoredPopover({ anchorRef, children, label, onClose, width = 320, compact = false }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 8, top: 8, ready: false });
  useLayoutEffect(() => {
    function update() {
      const anchor = anchorRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const panelHeight = panel.current?.getBoundingClientRect().height ?? 0;
      const left = Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8));
      const top = anchor.bottom + 8 + panelHeight <= window.innerHeight - 8 ? anchor.bottom + 8 : Math.max(8, anchor.top - panelHeight - 8);
      setPosition({ left, top, ready: true });
    }
    update();
    const observer = new ResizeObserver(update);
    if (panel.current) observer.observe(panel.current);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { observer.disconnect(); window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [anchorRef, width]);
  useEffect(() => {
    function pointer(event: PointerEvent) { if (!panel.current?.contains(event.target as Node) && !anchorRef.current?.contains(event.target as Node)) onClose(); }
    // Esc 必须在捕获阶段消费：宿主页面（如大图查看器）同样在 document 上监听 Esc 并会关闭整个页面，
    // 冒泡阶段的两个监听器无法互相阻止，浮层必须先手拦下并阻断后续派发。
    function keyboard(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
      anchorRef.current?.focus();
    }
    document.addEventListener("pointerdown", pointer);
    document.addEventListener("keydown", keyboard, true);
    return () => { document.removeEventListener("pointerdown", pointer); document.removeEventListener("keydown", keyboard, true); };
  }, [anchorRef, onClose]);
  return createPortal(<div ref={panel} role="dialog" aria-label={label} className={`fixed z-[300] max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-y-auto border border-border bg-panel text-foreground shadow-elevated ${compact ? "rounded-xl p-1.5" : "rounded-2xl p-4"}`} style={{ width, left: position.left, top: position.top, visibility: position.ready ? "visible" : "hidden" }}>{children}</div>, document.body);
}
