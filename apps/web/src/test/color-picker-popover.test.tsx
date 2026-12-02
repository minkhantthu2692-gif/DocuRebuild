import { fireEvent, render, screen } from "@testing-library/react";
import { Baseline } from "lucide-react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ColorPickerPopover } from "@/components/workspace/color-picker-popover";
import { TooltipProvider } from "@/components/ui/tooltip";
import { i18n, initI18n } from "@/i18n";

const onApply = vi.fn();
const onRemember = vi.fn();
const onReset = vi.fn();

function renderPicker(value = "") {
  return render(
    <TooltipProvider>
      <ColorPickerPopover
        mode="text"
        icon={Baseline}
        label="Text color"
        value={value}
        recent={["#ff0000", "#00ff00"]}
        onApply={onApply}
        onRemember={onRemember}
        onReset={onReset}
      />
    </TooltipProvider>,
  );
}

async function openPicker() {
  fireEvent.click(screen.getByRole("button", { name: "Text color" }));
  return screen.findByRole("dialog", { name: "Text color" });
}

beforeAll(async () => {
  initI18n();
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("color picker popover", () => {
  it("applies a standard colour and remembers it", async () => {
    renderPicker();
    await openPicker();

    fireEvent.click(screen.getByRole("button", { name: "Standard colors #c00000" }));

    expect(onApply).toHaveBeenCalledWith("#c00000");
    expect(onRemember).toHaveBeenCalledWith("#c00000");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("validates and applies a custom HEX value", async () => {
    renderPicker();
    await openPicker();

    const hex = screen.getByLabelText("HEX");
    fireEvent.change(hex, { target: { value: "12345" } });
    expect(screen.getByRole("button", { name: "Apply color" })).toBeDisabled();

    fireEvent.change(hex, { target: { value: "#2563EB" } });
    const apply = screen.getByRole("button", { name: "Apply color" });
    expect(apply).toBeEnabled();
    fireEvent.click(apply);

    expect(onApply).toHaveBeenCalledWith("#2563eb");
  });

  it("applies a custom RGB value and resets the current colour", async () => {
    renderPicker("#2563eb");
    await openPicker();

    fireEvent.change(screen.getByLabelText("RGB"), { target: { value: "1, 2, 3" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply color" }));
    expect(onApply).toHaveBeenCalledWith("#010203");

    await openPicker();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
