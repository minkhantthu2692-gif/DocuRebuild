import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SteppedSlider } from "@/components/ui/stepped-slider";

describe("SteppedSlider", () => {
  it("renders one tick for every discrete value", () => {
    render(
      <SteppedSlider
        value={0}
        min={0}
        max={10}
        step={1}
        ariaLabel="Blur"
        onValueChange={vi.fn()}
        onValueCommit={vi.fn()}
      />,
    );
    expect(screen.getAllByTestId("stepped-slider-tick")).toHaveLength(11);
  });

  it("marks completed, active and upcoming ticks distinctly", () => {
    render(
      <SteppedSlider
        value={3}
        min={0}
        max={10}
        step={1}
        ariaLabel="Blur"
        onValueChange={vi.fn()}
        onValueCommit={vi.fn()}
      />,
    );
    const ticks = screen.getAllByTestId("stepped-slider-tick");
    expect(ticks[0]).toHaveAttribute("data-state", "complete");
    expect(ticks[3]).toHaveAttribute("data-state", "active");
    expect(ticks[8]).toHaveAttribute("data-state", "inactive");
  });

  it("snaps to integers and commits on keyboard input", () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(
      <SteppedSlider
        value={3}
        min={0}
        max={10}
        step={1}
        ariaLabel="Blur"
        onValueChange={onChange}
        onValueCommit={onCommit}
      />,
    );
    const slider = screen.getByRole("slider");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith(4);
    expect(onCommit).toHaveBeenCalledWith(4);

    fireEvent.keyDown(slider, { key: "Home" });
    expect(onChange).toHaveBeenCalledWith(0);
    expect(onCommit).toHaveBeenCalledWith(0);

    fireEvent.keyDown(slider, { key: "End" });
    expect(onChange).toHaveBeenCalledWith(10);
    expect(onCommit).toHaveBeenCalledWith(10);
  });

  it("exposes the current value to assistive technology", () => {
    render(
      <SteppedSlider
        value={7}
        min={0}
        max={10}
        step={1}
        ariaLabel="Blur"
        ariaValueText="7 of 10"
        onValueChange={vi.fn()}
        onValueCommit={vi.fn()}
      />,
    );
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuetext", "7 of 10");
  });
});
