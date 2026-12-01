type SidebarPanelIconProps = {
  side: "left" | "right";
  size?: number;
  className?: string;
};

/** Rounded panel outline with an inset divider, mirrored for the actual panel side. */
export function SidebarPanelIcon({ side, size = 18, className }: SidebarPanelIconProps) {
  const dividerX = side === "left" ? 8 : 16;

  return (
    <svg
      aria-hidden="true"
      className={className}
      data-sidebar-panel-side={side}
      fill="none"
      focusable="false"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.5}
      viewBox="0 0 24 24"
      width={size}
    >
      <rect x={3} y={4} width={18} height={16} rx={4} />
      <line x1={dividerX} y1={7} x2={dividerX} y2={17} />
    </svg>
  );
}
