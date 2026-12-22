import { useMemo, useState, type CSSProperties } from "react";
import "./dot-matrix-loader.css";

export type DotMatrixPhase = "idle" | "generating";
export type DotMatrixVariant = "diagonal" | "radial" | "compute" | "random";

const KEYFRAME_NAMES = {
  idle: "dot-matrix-idle-breath",
  wave: "dot-matrix-wave-pulse",
  computeActive: "dot-matrix-compute-active",
  computeIdle: "dot-matrix-compute-idle",
} as const;

const RANDOM_VARIANTS = ["diagonal", "radial", "compute"] as const;

function seededRand(seed: number) {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}

export function DotMatrixLoader({
  phase = "idle",
  variant = "diagonal",
  rows = 5,
  cols = 17,
  dotSize = 8,
  gap = 10,
  shape = "square",
  fill = false,
  className = "",
}: {
  phase?: DotMatrixPhase;
  variant?: DotMatrixVariant;
  rows?: number;
  cols?: number;
  dotSize?: number;
  gap?: number;
  shape?: "square" | "circle";
  fill?: boolean;
  className?: string;
}) {
  const isGenerating = phase === "generating";
  const [instanceSeed] = useState(() => Math.random());
  const resolvedVariant =
    variant === "random"
      ? RANDOM_VARIANTS[Math.floor(instanceSeed * RANDOM_VARIANTS.length)]
      : variant;
  const dots = useMemo(() => {
    const centerRow = (rows - 1) / 2;
    const centerColumn = (cols - 1) / 2;

    return Array.from({ length: rows * cols }, (_, index) => {
      const row = Math.floor(index / cols);
      const column = index % cols;
      let activeAnimation: string;
      let idleAnimation: string;

      if (resolvedVariant === "diagonal") {
        activeAnimation = `${KEYFRAME_NAMES.wave} 1.2s cubic-bezier(0.4, 0, 0.2, 1) ${(column * 0.055 + row * 0.11).toFixed(3)}s infinite`;
        idleAnimation = `${KEYFRAME_NAMES.idle} 3.6s ease-in-out ${(column * 0.14 + row * 0.22).toFixed(3)}s infinite`;
      } else if (resolvedVariant === "radial") {
        const distance = Math.hypot(
          (column - centerColumn) * 0.72,
          row - centerRow,
        );
        activeAnimation = `${KEYFRAME_NAMES.wave} 1.35s cubic-bezier(0.4, 0, 0.2, 1) ${(distance * 0.14).toFixed(3)}s infinite`;
        idleAnimation = `${KEYFRAME_NAMES.idle} 3.8s ease-in-out ${(distance * 0.35).toFixed(3)}s infinite`;
      } else {
        const durationSeed = seededRand(index + 11);
        const delaySeed = seededRand(index + 97);
        activeAnimation = `${KEYFRAME_NAMES.computeActive} ${(1.1 + durationSeed * 1.15).toFixed(2)}s ease-in-out ${(delaySeed * 1.6).toFixed(2)}s infinite`;
        idleAnimation = `${KEYFRAME_NAMES.computeIdle} ${(3 + durationSeed * 2.4).toFixed(2)}s ease-in-out ${(delaySeed * 3.2).toFixed(2)}s infinite`;
      }

      return { index, activeAnimation, idleAnimation };
    });
  }, [cols, resolvedVariant, rows]);

  const gridStyle: CSSProperties = {
    width: fill ? "100%" : undefined,
    height: fill ? "100%" : undefined,
    gridTemplateColumns: fill
      ? `repeat(${cols}, minmax(0, 1fr))`
      : `repeat(${cols}, ${dotSize}px)`,
    gridTemplateRows: fill ? `repeat(${rows}, minmax(0, 1fr))` : undefined,
    gap: `${gap}px`,
  };

  return (
    <span
      className={`dot-matrix-loader ${className}`.trim()}
      data-phase={phase}
      aria-hidden="true"
    >
      <span
        className={`dot-matrix-loader-grid${fill ? " is-fill" : ""}`}
        style={gridStyle}
      >
        {dots.map((dot) => {
          const dotStyle: CSSProperties = {
            width: `${dotSize}px`,
            height: `${dotSize}px`,
            borderRadius: shape === "circle" ? "999px" : "2px",
            animation: isGenerating ? dot.activeAnimation : dot.idleAnimation,
          };

          return (
            <i
              key={dot.index}
              className="dot-matrix-loader-dot"
              style={dotStyle}
            />
          );
        })}
      </span>
    </span>
  );
}
