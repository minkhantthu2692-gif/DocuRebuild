import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import {
  ALargeSmall,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  Check,
  ClipboardPaste,
  Copy,
  Eraser,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  MoreHorizontal,
  Pilcrow,
  Redo2,
  RemoveFormatting,
  Scissors,
  Strikethrough,
  Subscript,
  Superscript,
  Underline as UnderlineIcon,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  cutSelection,
  copySelection,
  pasteClipboard,
} from "@/lib/editor-clipboard";
import {
  clampNumber,
  computeFloatingPosition,
  getEditorSelectionRect,
  rectFromElement,
  type FloatingPlacement,
} from "@/lib/editor-floating-position";
import { normalizeColor } from "@/lib/editor-color";
import { cssFontFamily, sanitizeFontFamily } from "@/lib/fonts";
import { cn } from "@/lib/utils";
import { ColorPickerPopover } from "./color-picker-popover";

const FONT_SIZES = ["12", "14", "16", "18", "20", "24", "28", "32", "40", "48"] as const;

interface EditorFloatingToolbarProps {
  editor: Editor | null;
  fontFamilies: readonly string[];
  recentColors: readonly string[];
  onFontFamily: (family: string | null) => void;
  onRememberColor: (color: string) => void;
}

interface ToolButtonProps {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}

const ToolButton = forwardRef<HTMLButtonElement, ToolButtonProps>(function ToolButton(
  { label, icon: Icon, onClick, active, disabled },
  ref,
) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          ref={ref}
          variant={active ? "secondary" : "ghost"}
          size="icon-xs"
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          onClick={onClick}
        >
          <Icon />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
});

interface MenuActionProps {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
}

function MenuAction({ label, icon: Icon, onClick, disabled, active }: MenuActionProps) {
  return (
    <Button
      variant={active ? "secondary" : "ghost"}
      size="sm"
      className="h-7 w-full justify-start gap-2 px-2 text-xs font-normal"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </Button>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="px-0.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
    </p>
  );
}

interface FloatingPopoverProps {
  open: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement>;
  placement: FloatingPlacement;
  align?: "start" | "center" | "end";
  label: string;
  className?: string;
  children: ReactNode;
}

interface PopoverPosition {
  top: number;
  left: number;
  ready: boolean;
}

/**
 * A focused portal popover that stays anchored to a toolbar button. It measures
 * itself before paint and follows scrolling and viewport resizes so the panel
 * never drifts away from the toolbar.
 */
function FloatingPopover({
  open,
  onClose,
  anchorRef,
  placement,
  align = "center",
  label,
  className,
  children,
}: FloatingPopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<PopoverPosition>({
    top: 0,
    left: 0,
    ready: false,
  });

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!anchor || !panel) return;

    const rect = rectFromElement(anchor);
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const margin = 8;
    const gap = 6;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    let top = placement === "above" ? rect.top - height - gap : rect.bottom + gap;
    if (top < margin) top = rect.bottom + gap;
    if (top + height > viewportHeight - margin) {
      top = Math.max(margin, rect.top - height - gap);
    }
    top = clampNumber(top, margin, Math.max(margin, viewportHeight - height - margin));

    const preferredLeft =
      align === "end"
        ? rect.right - width
        : align === "start"
          ? rect.left
          : rect.left + (rect.right - rect.left) / 2 - width / 2;
    const left = clampNumber(
      preferredLeft,
      margin,
      Math.max(margin, viewportWidth - width - margin),
    );

    setPosition({ top, left, ready: true });
  }, [align, anchorRef, placement]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    setPosition((state) => ({ ...state, ready: false }));
    updatePosition();
    const frame = window.requestAnimationFrame(updatePosition);
    return () => window.cancelAnimationFrame(frame);
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;

    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        updatePosition();
      });
    };

    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && panelRef.current) {
      observer = new ResizeObserver(schedule);
      observer.observe(panelRef.current);
    }

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      if (target.closest?.("[data-editor-floating-interactive]")) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      onClose();
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [anchorRef, onClose, open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={label}
      data-editor-floating-interactive=""
      data-state="open"
      tabIndex={-1}
      style={{
        position: "fixed",
        top: position.top,
        left: position.left,
        visibility: position.ready ? "visible" : "hidden",
      }}
      onMouseDown={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
        event.preventDefault();
      }}
      className={cn(
        "glass-strong z-[var(--z-overlay)] max-h-[calc(100vh-1rem)] overflow-y-auto rounded-xl border border-border/70 p-2 text-popover-foreground shadow-lg outline-none data-[state=open]:animate-scale-in",
        className,
      )}
    >
      {children}
    </div>,
    document.body,
  );
}

function fontSizeValue(value: unknown): string {
  if (typeof value !== "string") return "";
  const match = value.trim().match(/^(\d+(?:\.\d+)?)px$/i);
  return match ? match[1] : "";
}

/**
 * Contextual formatting toolbar shown next to a non-empty text selection. It
 * reuses the editor commands and keeps focus in ProseMirror, so formatting,
 * clipboard actions and history all behave exactly like the fixed toolbar.
 */
export function EditorFloatingToolbar({
  editor,
  fontFamilies,
  recentColors,
  onFontFamily,
  onRememberColor,
}: EditorFloatingToolbarProps) {
  const { t } = useTranslation("workspace");
  const toolbarRef = useRef<HTMLDivElement>(null);
  const sizeButtonRef = useRef<HTMLButtonElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);

  const [dismissed, setDismissed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [sizeOpen, setSizeOpen] = useState(false);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    placement: FloatingPlacement;
    ready: boolean;
  }>({ top: 0, left: 0, placement: "above", ready: false });

  const snapshot = useEditorState({
    editor,
    selector: ({ editor: instance }) => {
      if (!instance) return null;
      const { selection } = instance.state;
      const textStyle = instance.getAttributes("textStyle");
      const paragraph = instance.getAttributes("paragraph");
      const heading = instance.getAttributes("heading");
      const alignment =
        typeof paragraph.textAlign === "string"
          ? paragraph.textAlign
          : typeof heading.textAlign === "string"
            ? heading.textAlign
            : "left";

      return {
        from: selection.from,
        to: selection.to,
        empty: selection.empty,
        editable: instance.isEditable,
        bold: instance.isActive("bold"),
        italic: instance.isActive("italic"),
        underline: instance.isActive("underline"),
        strike: instance.isActive("strike"),
        superscript: instance.isActive("superscript"),
        subscript: instance.isActive("subscript"),
        bulletList: instance.isActive("bulletList"),
        orderedList: instance.isActive("orderedList"),
        alignment,
        fontSize: fontSizeValue(textStyle.fontSize),
        fontFamily: sanitizeFontFamily(textStyle.fontFamily),
        textColor: normalizeColor(textStyle.color),
        highlight: normalizeColor(textStyle.backgroundColor),
        canIndent: instance.can().sinkListItem("listItem"),
        canOutdent: instance.can().liftListItem("listItem"),
        canUndo: instance.can().undo(),
        canRedo: instance.can().redo(),
      };
    },
  });

  const selectionKey =
    snapshot && !snapshot.empty ? `${snapshot.from}:${snapshot.to}` : "";
  const visible = Boolean(
    editor && snapshot && !snapshot.empty && snapshot.editable && !dismissed,
  );

  useEffect(() => {
    setDismissed(false);
    setMoreOpen(false);
    setSizeOpen(false);
  }, [selectionKey]);

  const updatePosition = useCallback(() => {
    if (!editor) return;
    const rect = getEditorSelectionRect(editor);
    const element = toolbarRef.current;
    if (!rect || !element) return;

    const next = computeFloatingPosition(
      rect,
      { width: element.offsetWidth, height: element.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    setPosition({ ...next, ready: true });
  }, [editor]);

  useLayoutEffect(() => {
    if (!visible) return undefined;
    setPosition((state) => ({ ...state, ready: false }));
    updatePosition();
    const frame = window.requestAnimationFrame(updatePosition);
    return () => window.cancelAnimationFrame(frame);
  }, [visible, selectionKey, updatePosition]);

  useEffect(() => {
    if (!visible) return undefined;

    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        updatePosition();
      });
    };

    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, [visible, updatePosition]);

  useEffect(() => {
    if (!visible) return undefined;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target) return;
      if (toolbarRef.current?.contains(target)) return;
      if (target.closest?.("[data-editor-floating-interactive]")) return;
      if (editor?.view.dom.contains(target)) return;
      setDismissed(true);
      setMoreOpen(false);
      setSizeOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [editor, visible]);

  useEffect(() => {
    if (!visible) return undefined;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (moreOpen || sizeOpen) {
        setMoreOpen(false);
        setSizeOpen(false);
        return;
      }
      setDismissed(true);
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [moreOpen, sizeOpen, visible]);

  const copyNow = useCallback(async () => {
    if (!editor) return;
    const copied = await copySelection(editor);
    if (!copied) toast.error(t("editor.floatingToolbar.copyFailed"));
  }, [editor, t]);

  const cutNow = useCallback(async () => {
    if (!editor) return;
    const cut = await cutSelection(editor);
    if (!cut) toast.error(t("editor.floatingToolbar.cutFailed"));
  }, [editor, t]);

  const pasteNow = useCallback(async () => {
    if (!editor) return;
    const result = await pasteClipboard(editor);
    if (result.status === "empty") {
      toast.error(t("editor.floatingToolbar.pasteEmpty"));
    } else if (result.status === "unavailable") {
      toast.error(t("editor.floatingToolbar.clipboardUnavailable"));
    }
  }, [editor, t]);

  const applyFontSize = useCallback(
    (size: string) => {
      if (!editor) return;
      if (size) {
        editor.chain().focus().setFontSize(`${size}px`).run();
      } else {
        editor.chain().focus().unsetFontSize().run();
      }
      setSizeOpen(false);
    },
    [editor],
  );

  const selectParagraph = useCallback(() => {
    if (!editor) return;
    const { $from } = editor.state.selection;
    let depth = $from.depth;
    while (depth > 0) {
      const node = $from.node(depth);
      if (node.type.name === "paragraph" || node.type.name === "heading") break;
      depth -= 1;
    }
    if (depth <= 0) return;
    editor
      .chain()
      .focus()
      .setTextSelection({ from: $from.start(depth), to: $from.end(depth) })
      .run();
  }, [editor]);

  const keepSelection = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
    event.preventDefault();
  }, []);

  if (!visible || !snapshot || typeof document === "undefined") return null;

  const editable = snapshot.editable;
  const fontSizeLabel = snapshot.fontSize
    ? `${t("editor.floatingToolbar.fontSize")} ${snapshot.fontSize}px`
    : t("editor.floatingToolbar.fontSize");

  return (
    <>
      {createPortal(
        <div
          ref={toolbarRef}
          role="toolbar"
          aria-label={t("editor.floatingToolbar.label")}
          data-testid="editor-floating-toolbar"
          data-state="open"
          style={{
            position: "fixed",
            top: position.top,
            left: position.left,
            visibility: position.ready ? "visible" : "hidden",
          }}
          onMouseDown={keepSelection}
          className="glass-strong z-[var(--z-overlay)] flex max-w-[calc(100vw-1rem)] items-center gap-0.5 overflow-x-auto rounded-xl border border-border/70 p-1 text-popover-foreground shadow-lg scrollbar-none data-[state=open]:animate-scale-in"
        >
          <ToolButton
            label={t("editor.floatingToolbar.cut")}
            icon={Scissors}
            disabled={!editable}
            onClick={() => void cutNow()}
          />
          <ToolButton
            label={t("editor.floatingToolbar.copy")}
            icon={Copy}
            disabled={!editable}
            onClick={() => void copyNow()}
          />
          <ToolButton
            label={t("editor.floatingToolbar.paste")}
            icon={ClipboardPaste}
            disabled={!editable}
            onClick={() => void pasteNow()}
          />

          <Separator orientation="vertical" className="mx-0.5 h-5" />

          <ToolButton
            label={t("editor.bold")}
            icon={Bold}
            active={snapshot.bold}
            disabled={!editable}
            onClick={() => editor?.chain().focus().toggleBold().run()}
          />
          <ToolButton
            label={t("editor.italic")}
            icon={Italic}
            active={snapshot.italic}
            disabled={!editable}
            onClick={() => editor?.chain().focus().toggleItalic().run()}
          />
          <ToolButton
            label={t("editor.underline")}
            icon={UnderlineIcon}
            active={snapshot.underline}
            disabled={!editable}
            onClick={() => editor?.chain().focus().toggleUnderline().run()}
          />

          <Separator orientation="vertical" className="mx-0.5 h-5" />

          <ColorPickerPopover
            mode="text"
            icon={Baseline}
            label={t("editor.color.text")}
            value={snapshot.textColor}
            disabled={!editable}
            recent={recentColors}
            onApply={(color) => editor?.chain().focus().setColor(color).run()}
            onRemember={onRememberColor}
            onReset={() => editor?.chain().focus().unsetColor().run()}
          />
          <ColorPickerPopover
            mode="highlight"
            icon={Highlighter}
            label={t("editor.color.highlight")}
            value={snapshot.highlight}
            disabled={!editable}
            recent={recentColors}
            onApply={(color) => editor?.chain().focus().setBackgroundColor(color).run()}
            onRemember={onRememberColor}
            onReset={() => editor?.chain().focus().unsetBackgroundColor().run()}
          />

          <Separator orientation="vertical" className="mx-0.5 h-5" />

          <ToolButton
            ref={sizeButtonRef}
            label={fontSizeLabel}
            icon={ALargeSmall}
            active={sizeOpen}
            disabled={!editable}
            onClick={() => {
              setSizeOpen((state) => !state);
              setMoreOpen(false);
            }}
          />
          <ToolButton
            ref={moreButtonRef}
            label={t("editor.floatingToolbar.more")}
            icon={MoreHorizontal}
            active={moreOpen}
            disabled={!editable}
            onClick={() => {
              setMoreOpen((state) => !state);
              setSizeOpen(false);
            }}
          />
        </div>,
        document.body,
      )}

      <FloatingPopover
        open={sizeOpen}
        onClose={() => setSizeOpen(false)}
        anchorRef={sizeButtonRef}
        placement={position.placement}
        align="center"
        label={t("editor.floatingToolbar.fontSize")}
        className="w-48"
      >
        <div className="space-y-1">
          <MenuAction
            label={t("editor.floatingToolbar.fontSizeDefault")}
            icon={Eraser}
            active={!snapshot.fontSize}
            onClick={() => applyFontSize("")}
          />
          <div className="grid grid-cols-4 gap-1">
            {FONT_SIZES.map((size) => (
              <Button
                key={size}
                variant={snapshot.fontSize === size ? "secondary" : "ghost"}
                size="sm"
                className="h-7 px-0 text-xs tabular-nums"
                aria-label={`${t("editor.floatingToolbar.fontSize")} ${size}`}
                aria-pressed={snapshot.fontSize === size}
                onClick={() => applyFontSize(size)}
              >
                {size}
              </Button>
            ))}
          </div>
        </div>
      </FloatingPopover>

      <FloatingPopover
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        anchorRef={moreButtonRef}
        placement={position.placement}
        align="end"
        label={t("editor.floatingToolbar.moreTitle")}
        className="w-80"
      >
        <div className="space-y-2">
          <section className="space-y-1">
            <SectionLabel>{t("editor.font.label")}</SectionLabel>
            <div className="max-h-28 overflow-y-auto rounded-md border border-border/60 bg-background/40 p-1 scrollbar-thin">
              <button
                type="button"
                aria-pressed={!snapshot.fontFamily}
                onClick={() => {
                  onFontFamily(null);
                  setMoreOpen(false);
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground",
                  !snapshot.fontFamily && "bg-secondary text-secondary-foreground",
                )}
              >
                <span className="truncate">
                  {t("editor.floatingToolbar.fontFamilyDefault")}
                </span>
                {!snapshot.fontFamily ? <Check className="size-3" /> : null}
              </button>
              {fontFamilies.map((family) => {
                const selected = snapshot.fontFamily === family;
                return (
                  <button
                    key={family}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      onFontFamily(family);
                      setMoreOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground",
                      selected && "bg-secondary text-secondary-foreground",
                    )}
                  >
                    <span className="truncate" style={{ fontFamily: cssFontFamily(family) }}>
                      {family}
                    </span>
                    {selected ? <Check className="size-3" /> : null}
                  </button>
                );
              })}
            </div>
          </section>

          <Separator />

          <section className="space-y-1">
            <SectionLabel>{t("editor.floatingToolbar.colors")}</SectionLabel>
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-xs">{t("editor.color.text")}</span>
              <ColorPickerPopover
                mode="text"
                icon={Baseline}
                label={t("editor.color.text")}
                value={snapshot.textColor}
                recent={recentColors}
                onApply={(color) => editor?.chain().focus().setColor(color).run()}
                onRemember={onRememberColor}
                onReset={() => editor?.chain().focus().unsetColor().run()}
              />
            </div>
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-xs">{t("editor.color.highlight")}</span>
              <ColorPickerPopover
                mode="highlight"
                icon={Highlighter}
                label={t("editor.color.highlight")}
                value={snapshot.highlight}
                recent={recentColors}
                onApply={(color) => editor?.chain().focus().setBackgroundColor(color).run()}
                onRemember={onRememberColor}
                onReset={() => editor?.chain().focus().unsetBackgroundColor().run()}
              />
            </div>
          </section>

          <Separator />

          <section className="space-y-1">
            <SectionLabel>{t("editor.floatingToolbar.formatting")}</SectionLabel>
            <div className="grid grid-cols-4 gap-0.5">
              <ToolButton
                label={t("editor.strike")}
                icon={Strikethrough}
                active={snapshot.strike}
                onClick={() => editor?.chain().focus().toggleStrike().run()}
              />
              <ToolButton
                label={t("editor.superscript")}
                icon={Superscript}
                active={snapshot.superscript}
                onClick={() => editor?.chain().focus().toggleSuperscript().run()}
              />
              <ToolButton
                label={t("editor.subscript")}
                icon={Subscript}
                active={snapshot.subscript}
                onClick={() => editor?.chain().focus().toggleSubscript().run()}
              />
            </div>
          </section>

          <Separator />

          <section className="space-y-1">
            <SectionLabel>{t("editor.floatingToolbar.alignment")}</SectionLabel>
            <div className="grid grid-cols-4 gap-0.5">
              <ToolButton
                label={t("editor.alignLeft")}
                icon={AlignLeft}
                active={snapshot.alignment === "left"}
                onClick={() => editor?.chain().focus().setTextAlign("left").run()}
              />
              <ToolButton
                label={t("editor.alignCenter")}
                icon={AlignCenter}
                active={snapshot.alignment === "center"}
                onClick={() => editor?.chain().focus().setTextAlign("center").run()}
              />
              <ToolButton
                label={t("editor.alignRight")}
                icon={AlignRight}
                active={snapshot.alignment === "right"}
                onClick={() => editor?.chain().focus().setTextAlign("right").run()}
              />
              <ToolButton
                label={t("editor.alignJustify")}
                icon={AlignJustify}
                active={snapshot.alignment === "justify"}
                onClick={() => editor?.chain().focus().setTextAlign("justify").run()}
              />
            </div>
          </section>

          <Separator />

          <section className="space-y-1">
            <SectionLabel>{t("editor.floatingToolbar.lists")}</SectionLabel>
            <div className="grid grid-cols-4 gap-0.5">
              <ToolButton
                label={t("editor.bulletList")}
                icon={List}
                active={snapshot.bulletList}
                onClick={() => editor?.chain().focus().toggleBulletList().run()}
              />
              <ToolButton
                label={t("editor.orderedList")}
                icon={ListOrdered}
                active={snapshot.orderedList}
                onClick={() => editor?.chain().focus().toggleOrderedList().run()}
              />
              <ToolButton
                label={t("editor.floatingToolbar.indent")}
                icon={IndentIncrease}
                disabled={!snapshot.canIndent}
                onClick={() => editor?.chain().focus().sinkListItem("listItem").run()}
              />
              <ToolButton
                label={t("editor.floatingToolbar.outdent")}
                icon={IndentDecrease}
                disabled={!snapshot.canOutdent}
                onClick={() => editor?.chain().focus().liftListItem("listItem").run()}
              />
            </div>
          </section>

          <Separator />

          <section className="space-y-1">
            <SectionLabel>{t("editor.floatingToolbar.history")}</SectionLabel>
            <div className="grid grid-cols-2 gap-0.5">
              <MenuAction
                label={t("editor.undo")}
                icon={Undo2}
                disabled={!snapshot.canUndo}
                onClick={() => editor?.chain().focus().undo().run()}
              />
              <MenuAction
                label={t("editor.redo")}
                icon={Redo2}
                disabled={!snapshot.canRedo}
                onClick={() => editor?.chain().focus().redo().run()}
              />
            </div>
          </section>

          <Separator />

          <section className="space-y-1">
            <SectionLabel>{t("editor.floatingToolbar.selection")}</SectionLabel>
            <MenuAction
              label={t("editor.floatingToolbar.selectAll")}
              icon={Check}
              onClick={() => editor?.chain().focus().selectAll().run()}
            />
            <MenuAction
              label={t("editor.floatingToolbar.selectParagraph")}
              icon={Pilcrow}
              onClick={selectParagraph}
            />
            <MenuAction
              label={t("editor.floatingToolbar.clearFormatting")}
              icon={RemoveFormatting}
              onClick={() =>
                editor?.chain().focus().unsetAllMarks().clearNodes().run()
              }
            />
          </section>
        </div>
      </FloatingPopover>
    </>
  );
}
