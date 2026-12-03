import {
  Activity,
  Archive,
  ArrowLeft,
  CircleAlert,
  CopyPlus,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";

import { DeleteProjectDialog } from "@/components/projects/delete-project-dialog";
import { RenameProjectDialog } from "@/components/projects/rename-project-dialog";
import { DownloadBackupMenuItem } from "@/components/projects/backup-actions";
import { DownloadBackupDialog } from "@/components/projects/download-backup-dialog";
import { AssistantPanel } from "@/components/workspace/assistant-panel";
import { AssistantPanelContext } from "@/components/workspace/assistant-context";
import { EditorPanel } from "@/components/workspace/editor-panel";
import {
  ReconstructionPanelContext,
  type ReconstructionEditorBridge,
} from "@/components/workspace/reconstruction-context";
import { ReconstructionPanel } from "@/components/workspace/reconstruction-panel";
import {
  TranslatorPanelContext,
  type TranslatorInsertHandler,
} from "@/components/workspace/translator-context";
import { TranslatorPanel } from "@/components/workspace/translator-panel";
import { LocalBackupsDialog } from "@/components/workspace/local-backups-dialog";
import { ProjectActivityDialog } from "@/components/workspace/project-activity-dialog";
import { RestorePagesDialog } from "@/components/workspace/restore-pages-dialog";
import { SourcePanel } from "@/components/workspace/source-panel";
import {
  SourcePageContext,
  type ActiveSourcePage,
} from "@/components/workspace/source-context";
import { WorkspaceActionsProvider } from "@/components/workspace/workspace-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { Separator } from "@/components/ui/separator";
import { CenteredSpinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApiErrorMessage } from "@/hooks/use-api-error";
import { useAppSettings } from "@/hooks/use-app";
import { useOpenProject, useProject } from "@/hooks/use-projects";
import { useFullView } from "@/providers/full-view-context";
import { readAssistantLayout, writeAssistantLayout } from "@/lib/assistant-layout";
import {
  readReconstructionLayout,
  writeReconstructionLayout,
} from "@/lib/reconstruction-layout";
import {
  readTranslatorLayout,
  writeTranslatorLayout,
} from "@/lib/translator-layout";
import {
  MAX_SPLIT,
  MIN_SPLIT,
  clampSplit,
  normalizeLayout,
  readWorkspaceLayout,
  writeWorkspaceLayout,
  type WorkspaceLayout,
} from "@/lib/workspace-layout";

export function WorkspacePage() {
  const { projectId = "" } = useParams<{ projectId: string }>();
  const { t } = useTranslation("workspace");
  const { t: tCommon } = useTranslation("common");
  const navigate = useNavigate();
  const errorMessage = useApiErrorMessage();

  const projectQuery = useProject(projectId);
  const project = projectQuery.data;
  const { mutate: openProject } = useOpenProject(projectId);
  const openedProjectId = useRef<string | null>(null);
  const { data: settings } = useAppSettings();
  const { isFullView, toggleFullView, enterFullView } = useFullView();
  const autoFullViewProject = useRef<string | null>(null);

  useEffect(() => {
    if (!settings?.appearance.full_view_on_open) {
      autoFullViewProject.current = null;
      return;
    }
    if (!project || !projectId || autoFullViewProject.current === projectId) return;
    autoFullViewProject.current = projectId;
    enterFullView();
  }, [project, projectId, settings?.appearance.full_view_on_open, enterFullView]);

  const [layout, setLayout] = useState<WorkspaceLayout>(() => readWorkspaceLayout());
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const [assistantOpen, setAssistantOpen] = useState(
    () => readAssistantLayout().open,
  );

  useEffect(() => {
    writeAssistantLayout({ ...readAssistantLayout(), open: assistantOpen });
  }, [assistantOpen]);

  const assistantControls = useMemo(
    () => ({
      open: assistantOpen,
      setOpen: setAssistantOpen,
      toggle: () => setAssistantOpen((current) => !current),
    }),
    [assistantOpen],
  );

  const [translatorOpen, setTranslatorOpen] = useState(
    () => readTranslatorLayout().open,
  );

  useEffect(() => {
    writeTranslatorLayout({ ...readTranslatorLayout(), open: translatorOpen });
  }, [translatorOpen]);

  const [translatorInsert, setTranslatorInsert] =
    useState<TranslatorInsertHandler | null>(null);
  const registerTranslatorInsert = useCallback(
    (handler: TranslatorInsertHandler | null) => {
      setTranslatorInsert(() => handler);
      return () =>
        setTranslatorInsert((current: TranslatorInsertHandler | null) =>
          current === handler ? null : current,
        );
    },
    [],
  );

  const translatorControls = useMemo(
    () => ({
      open: translatorOpen,
      setOpen: setTranslatorOpen,
      toggle: () => setTranslatorOpen((current) => !current),
      insertText: translatorInsert,
      registerInsert: registerTranslatorInsert,
    }),
    [translatorOpen, translatorInsert, registerTranslatorInsert],
  );

  const [reconstructionOpen, setReconstructionOpen] = useState(
    () => readReconstructionLayout().open,
  );

  useEffect(() => {
    writeReconstructionLayout({
      ...readReconstructionLayout(),
      open: reconstructionOpen,
    });
  }, [reconstructionOpen]);

  const [reconstructionBridge, setReconstructionBridge] =
    useState<ReconstructionEditorBridge | null>(null);
  const registerReconstructionBridge = useCallback(
    (bridge: ReconstructionEditorBridge | null) => {
      setReconstructionBridge(() => bridge);
      return () =>
        setReconstructionBridge((current: ReconstructionEditorBridge | null) =>
          current === bridge ? null : current,
        );
    },
    [],
  );

  const reconstructionControls = useMemo(
    () => ({
      open: reconstructionOpen,
      setOpen: setReconstructionOpen,
      toggle: () => setReconstructionOpen((current) => !current),
      bridge: reconstructionBridge,
      registerBridge: registerReconstructionBridge,
    }),
    [reconstructionOpen, reconstructionBridge, registerReconstructionBridge],
  );

  const [activeSourcePage, setActiveSourcePage] = useState<ActiveSourcePage | null>(
    null,
  );
  const registerActiveSourcePage = useCallback((page: ActiveSourcePage | null) => {
    setActiveSourcePage(page);
    return () =>
      setActiveSourcePage((current) =>
        current?.pageId === page?.pageId ? null : current,
      );
  }, []);
  const sourcePageControls = useMemo(
    () => ({
      activePage: activeSourcePage,
      registerActivePage: registerActiveSourcePage,
    }),
    [activeSourcePage, registerActiveSourcePage],
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [backupsOpen, setBackupsOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [restorePagesOpen, setRestorePagesOpen] = useState(false);

  useEffect(() => {
    if (!projectId || openedProjectId.current === projectId) return;
    openedProjectId.current = projectId;
    openProject();
  }, [projectId, openProject]);

  const updateLayout = (patch: Partial<WorkspaceLayout>) => {
    setLayout((current) => {
      const next = normalizeLayout({ ...current, ...patch });
      writeWorkspaceLayout(next);
      return next;
    });
  };

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container) return;
    event.preventDefault();

    const rect = container.getBoundingClientRect();
    let latestSplit = layoutRef.current.split;
    const previousCursor = document.body.style.cursor;
    const previousSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handleMove = (moveEvent: PointerEvent) => {
      latestSplit = clampSplit((moveEvent.clientX - rect.left) / rect.width);
      setLayout((current) => ({ ...current, split: latestSplit }));
    };

    const stop = () => {
      document.removeEventListener("pointermove", handleMove);
      document.removeEventListener("pointerup", stop);
      document.removeEventListener("pointercancel", stop);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousSelect;
      writeWorkspaceLayout({ ...layoutRef.current, split: latestSplit });
    };

    document.addEventListener("pointermove", handleMove);
    document.addEventListener("pointerup", stop);
    document.addEventListener("pointercancel", stop);
  };

  if (projectQuery.isLoading) {
    return <CenteredSpinner label={t("loading")} />;
  }

  if (!projectQuery.isSuccess || !project) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <EmptyState
          icon={CircleAlert}
          title={t("notFound")}
          description={errorMessage(projectQuery.error)}
          action={
            <Button asChild variant="outline">
              <Link to="/">{t("backToProjects")}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const bothPanelsVisible = layout.sourceVisible && layout.editorVisible;

  return (
    <WorkspaceActionsProvider>
      <AssistantPanelContext.Provider value={assistantControls}>
      <TranslatorPanelContext.Provider value={translatorControls}>
      <ReconstructionPanelContext.Provider value={reconstructionControls}>
      <SourcePageContext.Provider value={sourcePageControls}>
      <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-panel shrink-0 items-center gap-1.5 border-b border-border/60 bg-background/40 px-2.5 glass-blur">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button asChild variant="ghost" size="icon-sm" aria-label={tCommon("actions.back")}>
              <Link to="/">
                <ArrowLeft />
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{tCommon("nav.projects")}</TooltipContent>
        </Tooltip>

        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold leading-tight tracking-tight">
            {project.name}
          </h1>
          <p className="hidden truncate text-2xs leading-tight text-muted-foreground sm:block">
            {project.description || t("localProject")}
          </p>
        </div>

        <Badge
          variant="secondary"
          className="ml-1 shrink-0 font-mono"
          aria-label={tCommon("units.pages", { count: project.page_count })}
        >
          {project.page_count}
        </Badge>

        <div className="ml-auto flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={isFullView ? "secondary" : "ghost"}
                size="icon-xs"
                aria-pressed={isFullView}
                aria-label={
                  isFullView ? tCommon("fullView.exit") : tCommon("fullView.enter")
                }
                onClick={toggleFullView}
              >
                {isFullView ? <Minimize2 /> : <Maximize2 />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {isFullView ? tCommon("fullView.exit") : tCommon("fullView.enter")}
            </TooltipContent>
          </Tooltip>

          <Separator orientation="vertical" className="mx-1 h-5" />

          <div className="hidden items-center gap-0.5 lg:flex">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={layout.sourceVisible ? "secondary" : "ghost"}
                  size="icon-xs"
                  aria-pressed={layout.sourceVisible}
                  aria-label={
                    layout.sourceVisible ? t("panels.collapseLeft") : t("panels.expandLeft")
                  }
                  disabled={!layout.editorVisible}
                  onClick={() => updateLayout({ sourceVisible: !layout.sourceVisible })}
                >
                  {layout.sourceVisible ? <PanelLeftClose /> : <PanelLeftOpen />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {layout.sourceVisible ? t("panels.collapseLeft") : t("panels.expandLeft")}
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={layout.editorVisible ? "secondary" : "ghost"}
                  size="icon-xs"
                  aria-pressed={layout.editorVisible}
                  aria-label={
                    layout.editorVisible ? t("panels.collapseRight") : t("panels.expandRight")
                  }
                  disabled={!layout.sourceVisible}
                  onClick={() => updateLayout({ editorVisible: !layout.editorVisible })}
                >
                  {layout.editorVisible ? <PanelRightClose /> : <PanelRightOpen />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {layout.editorVisible ? t("panels.collapseRight") : t("panels.expandRight")}
              </TooltipContent>
            </Tooltip>
            <Separator orientation="vertical" className="mx-1 h-5" />
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={tCommon("menu.more")}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setActivityOpen(true)}>
                <Activity />
                <span>{t("activity.open")}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DownloadBackupMenuItem onOpen={() => setBackupOpen(true)} />
              <DropdownMenuItem onSelect={() => setBackupsOpen(true)}>
                <Archive />
                <span>{t("backups.open")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setRestorePagesOpen(true)}>
                <CopyPlus />
                <span>{t("restorePages.open")}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setRenameOpen(true)}>
                <Pencil />
                <span>{t("projectMenu.rename")}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => setDeleteOpen(true)}>
                <Trash2 />
                <span>{t("projectMenu.delete")}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div ref={containerRef} className="flex min-h-0 flex-1 flex-row">
        {layout.sourceVisible ? (
          <div
            className="flex min-h-0 min-w-0 flex-1 lg:flex-none"
            style={
              bothPanelsVisible
                ? { width: `${Math.round(layout.split * 100)}%` }
                : undefined
            }
          >
            <SourcePanel
              projectId={projectId}
              className="w-full"
              thumbnailsVisible={layout.sourcePagesVisible}
              onThumbnailsVisibleChange={(visible) =>
                updateLayout({ sourcePagesVisible: visible })
              }
            />
          </div>
        ) : null}

        {bothPanelsVisible ? (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t("panels.resize")}
            aria-valuemin={Math.round(MIN_SPLIT * 100)}
            aria-valuemax={Math.round(MAX_SPLIT * 100)}
            aria-valuenow={Math.round(layout.split * 100)}
            tabIndex={0}
            onPointerDown={startResize}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                updateLayout({ split: layout.split - 0.02 });
              } else if (event.key === "ArrowRight") {
                event.preventDefault();
                updateLayout({ split: layout.split + 0.02 });
              } else if (event.key === "Home") {
                event.preventDefault();
                updateLayout({ split: MIN_SPLIT });
              } else if (event.key === "End") {
                event.preventDefault();
                updateLayout({ split: MAX_SPLIT });
              }
            }}
            className="group flex w-1.5 shrink-0 cursor-col-resize touch-none items-center justify-center bg-border/30 transition-colors hover:bg-primary/25 focus-visible:bg-primary/25 focus-visible:outline-none"
          >
            <span
              className="h-8 w-0.5 rounded-pill bg-border transition-colors group-hover:bg-primary/60"
              aria-hidden="true"
            />
          </div>
        ) : null}

        {layout.editorVisible ? (
          <div className="flex min-h-0 min-w-0 flex-1">
            <EditorPanel projectId={projectId} className="w-full" />
          </div>
        ) : null}

        {assistantOpen ? <AssistantPanel projectId={projectId} /> : null}
      </div>

      {translatorOpen ? <TranslatorPanel projectId={projectId} /> : null}

      {reconstructionOpen ? <ReconstructionPanel projectId={projectId} /> : null}

      <RenameProjectDialog
        project={project}
        open={renameOpen}
        onOpenChange={setRenameOpen}
      />
      <DeleteProjectDialog
        project={project}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onDeleted={() => navigate("/", { replace: true })}
      />
      <ProjectActivityDialog
        projectId={projectId}
        projectName={project?.name}
        open={activityOpen}
        onOpenChange={setActivityOpen}
      />
      <LocalBackupsDialog
        projectId={projectId}
        open={backupsOpen}
        onOpenChange={setBackupsOpen}
      />
      <DownloadBackupDialog
        projectId={projectId}
        open={backupOpen}
        onOpenChange={setBackupOpen}
      />
      <RestorePagesDialog
        projectId={projectId}
        open={restorePagesOpen}
        onOpenChange={setRestorePagesOpen}
      />
      </div>
      </SourcePageContext.Provider>
      </ReconstructionPanelContext.Provider>
      </TranslatorPanelContext.Provider>
      </AssistantPanelContext.Provider>
    </WorkspaceActionsProvider>
  );
}
