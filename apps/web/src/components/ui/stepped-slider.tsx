import * as SliderPrimitive from "@radix-ui/react-slider";
import { useState } from "react";

import { cn } from "@/lib/utils";

export interface SteppedSliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onValueChange: (value: number) => void;
  onValueCommit?: (value: number) => void;
  ariaLabel: string;
  /** Spoken value, e.g. "6 of 10"; falls back to the raw number. */
  ariaValueText?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Discrete slider with a visible tick for every allowed value.
 *
 * Built on the Radix slider, so dragging, clicking track positions, arrow keys,
 * Home/End and Page keys already work and snap to the step. Ticks are positioned
 * by percentage inside the same track that positions the thumb, which keeps each
 * dot exactly under its value at any width.
 */
export function SteppedSlider({
  value,
  min = 0,
  max = 10,
  step = 1,
  onValueChange,
  onValueCommit,
  ariaLabel,
  ariaValueText,
  disabled = false,
  className,
}: SteppedSliderProps) {
  const [dragging, setDragging] = useState(false);
  const safeValue = Math.min(max, Math.max(min, value));
  const span = max - min || 1;
  const ticks: number[] = [];
  for (let tick = min; tick <= max; tick += step) ticks.push(tick);

  return (
    <SliderPrimitive.Root
      value={[safeValue]}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      data-dragging={dragging || undefined}
      onPointerDown={() => setDragging(true)}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onLostPointerCapture={() => setDragging(false)}
      onValueChange={(next) => onValueChange(next[0])}
      onValueCommit={(next) => {
        setDragging(false);
        onValueCommit?.(next[0]);
      }}
      className={cn(
        "group relative flex h-8 w-full touch-none select-none items-center",
        disabled && "opacity-50",
        className,
      )}
    >
      <SliderPrimitive.Track className="relative h-2 w-full grow rounded-pill bg-muted-foreground/20 transition-shadow duration-fast group-data-[dragging]:shadow-[0_0_0_3px_hsl(var(--primary)/0.12)]">
        <SliderPrimitive.Range className="absolute h-full rounded-pill bg-gradient-to-r from-primary/75 to-primary" />

        {ticks.map((tick) => {
          const state =
            tick < safeValue
              ? "complete"
              : tick === safeValue
                ? "active"
                : "inactive";
          return (
            <span
              key={tick}
              aria-hidden="true"
              data-testid="stepped-slider-tick"
              data-state={state}
              style={{ left: `${((tick - min) / span) * 100}%` }}
              className={cn(
                "pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-[background-color,box-shadow,transform] duration-fast",
                state === "inactive" &&
                  "size-1.5 bg-muted-foreground/40 group-hover:bg-muted-foreground/55",
                state === "complete" &&
                  "size-1.5 bg-primary-foreground/85 shadow-[0_0_0_1px_hsl(var(--primary-foreground)/0.25)]",
                state === "active" && "size-2.5 bg-background",
              )}
            />
          );
        })}
      </SliderPrimitive.Track>

      <SliderPrimitive.Thumb
        aria-label={ariaLabel}
        aria-valuetext={ariaValueText ?? String(safeValue)}
        className={cn(
          "block size-5 rounded-full border-2 border-background bg-primary shadow-md shadow-primary/25 ring-2 ring-primary/25",
          "transition-[transform,box-shadow] duration-fast ease-out",
          "hover:scale-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40",
          "group-data-[dragging]:scale-110 group-data-[dragging]:shadow-lg group-data-[dragging]:shadow-primary/40",
          "disabled:pointer-events-none disabled:opacity-50",
        )}
      />
    </SliderPrimitive.Root>
  );
}
