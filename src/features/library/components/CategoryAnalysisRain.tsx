import { memo, useEffect, useRef, useState, type CSSProperties } from "react";

const rainFadeDurationMs = 420;
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

// Generate once per mounted card so progress updates never reset the rain's phases.
function createRainLayers() {
  const between = (minimum: number, maximum: number) => minimum + Math.random() * (maximum - minimum);
  return [
    { depth: "background", count: 18, width: [0.55, 0.75], length: [12, 24], duration: [1.9, 2.9], opacity: [0.12, 0.24] },
    { depth: "middle", count: 28, width: [0.7, 1.05], length: [23, 39], duration: [1.05, 1.7], opacity: [0.23, 0.39] },
    { depth: "foreground", count: 3, width: [1.1, 1.45], length: [43, 61], duration: [0.85, 1.35], opacity: [0.32, 0.48] },
  ].map((layer) => ({
    depth: layer.depth,
    drops: Array.from({ length: layer.count }, (_, index) => {
      const duration = between(layer.duration[0], layer.duration[1]);
      return {
        "--rain-x": `${(((index + Math.random()) / layer.count) * 100).toFixed(3)}%`,
        "--rain-width": `${between(layer.width[0], layer.width[1]).toFixed(2)}px`,
        "--rain-length": `${between(layer.length[0], layer.length[1]).toFixed(2)}px`,
        "--rain-duration": `${duration.toFixed(3)}s`,
        "--rain-delay": `${(-Math.random() * duration).toFixed(3)}s`,
        "--rain-drift": `${between(27, 47).toFixed(2)}px`,
        "--rain-opacity": between(layer.opacity[0], layer.opacity[1]).toFixed(3),
        "--rain-angle": `${between(-12, -8).toFixed(2)}deg`,
      } as CSSProperties;
    }),
  }));
}

/** Decorative CSS rain; no frame loop, library writes or analysis work. */
export const CategoryAnalysisRain = memo(function CategoryAnalysisRain({ active }: { active: boolean }) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const [layers] = useState(createRainLayers);
  const [pageVisible, setPageVisible] = useState(() => !document.hidden);
  const [inView, setInView] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia(reducedMotionQuery).matches);
  const motionAllowed = pageVisible && inView && !reducedMotion;
  const running = active && motionAllowed;
  const [showDrops, setShowDrops] = useState(running);

  useEffect(() => {
    const motionPreference = window.matchMedia(reducedMotionQuery);
    const syncVisibility = () => setPageVisible(!document.hidden);
    const syncPreference = () => setReducedMotion(motionPreference.matches);
    syncVisibility();
    syncPreference();
    document.addEventListener("visibilitychange", syncVisibility);
    motionPreference.addEventListener("change", syncPreference);
    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
      motionPreference.removeEventListener("change", syncPreference);
    };
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (running) {
      setShowDrops(true);
      return;
    }
    if (!motionAllowed) {
      setShowDrops(false);
      return;
    }
    // Keep falling through the fade, then remove all animated elements.
    const timeout = window.setTimeout(() => setShowDrops(false), rainFadeDurationMs);
    return () => window.clearTimeout(timeout);
  }, [motionAllowed, running]);

  return (
    <span
      aria-hidden="true"
      className="category-analysis-pool__rain"
      data-running={running}
      data-motion-paused={!motionAllowed}
      ref={rootRef}
    >
      {showDrops
        ? layers.map((layer) => (
            <span className={`category-analysis-pool__rain-layer category-analysis-pool__rain-layer--${layer.depth}`} key={layer.depth}>
              {layer.drops.map((style, index) => (
                <span className="category-analysis-pool__rain-drop" key={index} style={style} />
              ))}
            </span>
          ))
        : null}
    </span>
  );
});
