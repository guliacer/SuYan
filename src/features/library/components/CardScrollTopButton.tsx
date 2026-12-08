import { ArrowUp } from "lucide-react";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { getScrollTopRightOffset } from "../utils/scrollTopPosition";
import { IconTooltipButton } from "@/components/ui/IconTooltipButton";
import { useLocale } from "@/components/LocaleProvider";

type CardScrollTopButtonProps = {
  className?: string;
  style?: CSSProperties;
  onClick: () => void;
};

export function CardScrollTopButton({ className = "", style, onClick }: CardScrollTopButtonProps) {
  const { t } = useLocale();
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const [rightOffset, setRightOffset] = useState<CSSProperties["right"]>("calc(var(--app-window-gutter) + 0.5rem)");

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const workspace = anchor?.closest<HTMLElement>("[data-feature-guide-page]");
    if (!anchor || !workspace) return;
    const contentBoundary = workspace.dataset.featureGuidePage === "home"
      ? workspace.querySelector<HTMLElement>('[data-feature-guide="gallery-results"]') ?? workspace
      : workspace;

    const updatePosition = () => {
      const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
      const workspaceRight = contentBoundary.getBoundingClientRect().right;
      const buttonWidth = anchor.getBoundingClientRect().width || 36;
      const appGutter = Number.parseFloat(
        window.getComputedStyle(document.documentElement).getPropertyValue("--app-window-gutter"),
      ) || 0;
      const nextRightOffset = `${getScrollTopRightOffset({
        appGutter,
        buttonWidth,
        viewportWidth,
        workspaceRight,
      })}px`;

      setRightOffset((current) => (current === nextRightOffset ? current : nextRightOffset));
    };

    updatePosition();
    const resizeObserver = new ResizeObserver(updatePosition);
    resizeObserver.observe(contentBoundary);
    if (contentBoundary !== workspace) resizeObserver.observe(workspace);
    resizeObserver.observe(anchor);
    window.addEventListener("resize", updatePosition);

    const windowStateObserver = new MutationObserver(updatePosition);
    windowStateObserver.observe(document.documentElement, {
      attributeFilter: ["data-window-floating", "data-window-material"],
      attributes: true,
    });

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", updatePosition);
      windowStateObserver.disconnect();
    };
  }, []);

  return (
    <span
      className={`pointer-events-none fixed z-50 inline-flex ${className}`}
      ref={anchorRef}
      style={{ ...style, right: rightOffset, position: "fixed" }}
    >
      <IconTooltipButton
        ariaLabel={t("回到顶部")}
        className="pointer-events-auto"
        icon={<ArrowUp size={15} />}
        label={t("回到顶部")}
        size="sm"
        variant="subtle"
        onClick={onClick}
      />
    </span>
  );
}
