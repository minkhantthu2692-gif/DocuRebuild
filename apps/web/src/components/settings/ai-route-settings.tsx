import { CircleAlert } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import type {
  AiConnection,
  AiModel,
  AiTaskCapability,
  AiTaskId,
  AiTaskRoute,
} from "@docurebuild/shared-types";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useApiErrorMessage } from "@/hooks/use-api-error";
import { useAiModels, useUpdateAiRoute } from "@/hooks/use-ai";

const TASK_ORDER: readonly AiTaskId[] = [
  "ocr_cleanup",
  "region_proposals",
  "equation_transcription",
  "table_structure",
  "assistant_chat",
  "translation",
];

const NONE = "__none__";

/** The global default route serves every task, so it is not capability-bound. */
type RouteCapability = AiTaskCapability | "any";

function fitsCapability(model: AiModel, capability: RouteCapability): boolean {
  if (capability === "any") return true;
  if (capability === "vision") {
    const modalities = model.input_modalities;
    return modalities === null || modalities.includes("image");
  }
  const modalities = model.output_modalities;
  return modalities === null || modalities.includes("text");
}

function hasOwnTarget(route: AiTaskRoute | null): route is AiTaskRoute {
  return Boolean(route && route.connection_id && route.model_id);
}

/* -------------------------------------------------------------------------- */
/*                                   Route form                               */
/* -------------------------------------------------------------------------- */

/**
 * One editable route. A task without its own route starts from the global
 * default, so enabling an override never leaves the task pointing at nothing.
 */
function useRouteForm(route: AiTaskRoute, inheritFrom: AiTaskRoute | null) {
  const { t } = useTranslation("settings");
  const errorMessage = useApiErrorMessage();
  const update = useUpdateAiRoute();
  const inherited = hasOwnTarget(route) ? route : inheritFrom;

  const [connectionId, setConnectionId] = useState(inherited?.connection_id ?? "");
  const [modelId, setModelId] = useState(inherited?.model_id ?? "");
  const [fallbackConnectionId, setFallbackConnectionId] = useState(
    inherited?.fallback_connection_id ?? "",
  );
  const [fallbackModelId, setFallbackModelId] = useState(
    inherited?.fallback_model_id ?? "",
  );
  const [temperature, setTemperature] = useState(String(inherited?.temperature ?? 0));
  const [timeout, setTimeoutSeconds] = useState(
    String(inherited?.timeout_seconds ?? 60),
  );
  const [requestLimit, setRequestLimit] = useState(
    String(inherited?.request_limit ?? 0),
  );

  const parsedTemperature = Number(temperature);
  const temperatureValid =
    Number.isFinite(parsedTemperature) && parsedTemperature >= 0 && parsedTemperature <= 2;
  const parsedTimeout = Number(timeout);
  const timeoutValid =
    Number.isInteger(parsedTimeout) && parsedTimeout >= 5 && parsedTimeout <= 600;
  const parsedLimit = Number(requestLimit);
  const limitValid =
    Number.isInteger(parsedLimit) && parsedLimit >= 0 && parsedLimit <= 100_000;

  const dirty =
    connectionId !== (inherited?.connection_id ?? "") ||
    modelId !== (inherited?.model_id ?? "") ||
    fallbackConnectionId !== (inherited?.fallback_connection_id ?? "") ||
    fallbackModelId !== (inherited?.fallback_model_id ?? "") ||
    temperature !== String(inherited?.temperature ?? 0) ||
    timeout !== String(inherited?.timeout_seconds ?? 60) ||
    requestLimit !== String(inherited?.request_limit ?? 0);

  const valid = temperatureValid && timeoutValid && limitValid;
  const missingModel = Boolean(connectionId) && !modelId;
  const missingFallbackModel = Boolean(fallbackConnectionId) && !fallbackModelId;

  const changeConnection = (value: string) => {
    setConnectionId(value === NONE ? "" : value);
    setModelId("");
  };

  const changeFallbackConnection = (value: string) => {
    setFallbackConnectionId(value === NONE ? "" : value);
    setFallbackModelId("");
  };

  const save = () => {
    if (!valid || missingModel || missingFallbackModel) return;
    update.mutate(
      {
        task: route.task,
        payload: {
          connection_id: connectionId || null,
          model_id: connectionId ? modelId : null,
          fallback_connection_id: fallbackConnectionId || null,
          fallback_model_id: fallbackConnectionId ? fallbackModelId : null,
          temperature: parsedTemperature,
          timeout_seconds: parsedTimeout,
          request_limit: parsedLimit,
        },
      },
      {
        onSuccess: () => toast.success(t("ai.routeSaved")),
        onError: (error) => toast.error(errorMessage(error)),
      },
    );
  };

  return {
    dirty,
    valid,
    temperatureValid,
    timeoutValid,
    limitValid,
    missingModel,
    missingFallbackModel,
    update,
    save,
    connectionId,
    modelId,
    fallbackConnectionId,
    fallbackModelId,
    temperature,
    timeout,
    requestLimit,
    setModelId: (value: string) => setModelId(value === NONE ? "" : value),
    setFallbackModelId: (value: string) => setFallbackModelId(value === NONE ? "" : value),
    changeConnection,
    changeFallbackConnection,
    setTemperature,
    setTimeoutSeconds,
    setRequestLimit,
  };
}

type RouteForm = ReturnType<typeof useRouteForm>;

/* -------------------------------------------------------------------------- */
/*                               Shared controls                              */
/* -------------------------------------------------------------------------- */

interface RouteFieldsProps {
  form: RouteForm;
  connections: AiConnection[];
  capability: RouteCapability;
  labelPrefix: string;
}

/** Connection, model, fallback connection and fallback model for one route. */
function RouteFields({ form, connections, capability, labelPrefix }: RouteFieldsProps) {
  const { t } = useTranslation("settings");
  const primaryParams = {
    ...(capability === "any" ? {} : { capability }),
    favoritesOnly: true,
  };
  const modelsQuery = useAiModels(form.connectionId || null, primaryParams);
  const fallbackModelsQuery = useAiModels(form.fallbackConnectionId || null, {
    ...primaryParams,
  });

  const models = (modelsQuery.data ?? []).filter((model) =>
    fitsCapability(model, capability),
  );
  const fallbackModels = (fallbackModelsQuery.data ?? []).filter((model) =>
    fitsCapability(model, capability),
  );
  const hasModel = (list: AiModel[], value: string) =>
    list.some((model) => model.model_id === value);

  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1 text-xs">
          <span className="font-medium">{t("ai.routeConnection")}</span>
          <Select value={form.connectionId || NONE} onValueChange={form.changeConnection}>
            <SelectTrigger aria-label={`${labelPrefix}: ${t("ai.routeConnection")}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t("ai.routeNone")}</SelectItem>
              {connections.map((connection) => (
                <SelectItem key={connection.id} value={connection.id}>
                  {connection.name} · {connection.provider_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        <label className="space-y-1 text-xs">
          <span className="font-medium">{t("ai.routeModel")}</span>
          <Select
            value={form.modelId || NONE}
            disabled={!form.connectionId}
            onValueChange={form.setModelId}
          >
            <SelectTrigger aria-label={`${labelPrefix}: ${t("ai.routeModel")}`}>
              <SelectValue placeholder={t("ai.routeChooseModel")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t("ai.routeChooseModel")}</SelectItem>
              {form.modelId && !hasModel(models, form.modelId) ? (
                <SelectItem value={form.modelId}>{form.modelId}</SelectItem>
              ) : null}
              {models.map((model) => (
                <SelectItem key={model.id} value={model.model_id}>
                  {model.display_name || model.model_id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1 text-xs">
          <span className="font-medium">{t("ai.routeFallbackConnection")}</span>
          <Select
            value={form.fallbackConnectionId || NONE}
            onValueChange={form.changeFallbackConnection}
          >
            <SelectTrigger aria-label={`${labelPrefix}: ${t("ai.routeFallbackConnection")}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t("ai.routeNoFallback")}</SelectItem>
              {connections
                .filter((connection) => connection.id !== form.connectionId)
                .map((connection) => (
                  <SelectItem key={connection.id} value={connection.id}>
                    {connection.name} · {connection.provider_name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </label>

        <label className="space-y-1 text-xs">
          <span className="font-medium">{t("ai.routeFallbackModel")}</span>
          <Select
            value={form.fallbackModelId || NONE}
            disabled={!form.fallbackConnectionId}
            onValueChange={form.setFallbackModelId}
          >
            <SelectTrigger aria-label={`${labelPrefix}: ${t("ai.routeFallbackModel")}`}>
              <SelectValue placeholder={t("ai.routeChooseModel")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t("ai.routeChooseModel")}</SelectItem>
              {form.fallbackModelId && !hasModel(fallbackModels, form.fallbackModelId) ? (
                <SelectItem value={form.fallbackModelId}>{form.fallbackModelId}</SelectItem>
              ) : null}
              {fallbackModels.map((model) => (
                <SelectItem key={model.id} value={model.model_id}>
                  {model.display_name || model.model_id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>

      {form.connectionId && models.length === 0 ? (
        <p className="text-2xs leading-relaxed text-muted-foreground">
          {t("ai.routeFavoritesOnlyHint")}
        </p>
      ) : null}
    </div>
  );
}

interface AdvancedFieldsProps {
  form: RouteForm;
  labelPrefix: string;
}

function AdvancedFields({ form, labelPrefix }: AdvancedFieldsProps) {
  const { t } = useTranslation("settings");
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <label className="space-y-1 text-xs">
        <span className="font-medium">{t("ai.routeTemperature")}</span>
        <Input
          type="number"
          min={0}
          max={2}
          step="0.1"
          value={form.temperature}
          aria-invalid={!form.temperatureValid}
          aria-label={`${labelPrefix}: ${t("ai.routeTemperature")}`}
          onChange={(event) => form.setTemperature(event.target.value)}
        />
      </label>
      <label className="space-y-1 text-xs">
        <span className="font-medium">{t("ai.routeTimeout")}</span>
        <Input
          type="number"
          min={5}
          max={600}
          step={1}
          value={form.timeout}
          aria-invalid={!form.timeoutValid}
          aria-label={`${labelPrefix}: ${t("ai.routeTimeout")}`}
          onChange={(event) => form.setTimeoutSeconds(event.target.value)}
        />
      </label>
      <label className="space-y-1 text-xs">
        <span className="font-medium">{t("ai.routeLimit")}</span>
        <Input
          type="number"
          min={0}
          step={1}
          value={form.requestLimit}
          aria-invalid={!form.limitValid}
          aria-label={`${labelPrefix}: ${t("ai.routeLimit")}`}
          onChange={(event) => form.setRequestLimit(event.target.value)}
        />
      </label>
    </div>
  );
}

function RouteWarnings({ warnings }: { warnings: string[] }) {
  const { t } = useTranslation("settings");
  if (warnings.length === 0) return null;
  return (
    <ul className="space-y-0.5">
      {warnings.map((warning) => (
        <li key={warning} className="flex items-start gap-1.5 text-2xs text-warning">
          <CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          {t(`ai.routeWarnings.${warning}`, { defaultValue: warning })}
        </li>
      ))}
    </ul>
  );
}

interface RouteSaveRowProps {
  form: RouteForm;
  allowUnchanged: boolean;
  onReset?: () => void;
}

function RouteSaveRow({ form, allowUnchanged, onReset }: RouteSaveRowProps) {
  const { t } = useTranslation("settings");
  const disabled =
    !form.valid ||
    form.missingModel ||
    form.missingFallbackModel ||
    form.update.isPending ||
    (!form.dirty && !allowUnchanged);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" disabled={disabled} onClick={form.save}>
        {t("ai.saveRoute")}
      </Button>
      {onReset ? (
        <Button variant="ghost" size="sm" onClick={onReset} disabled={form.update.isPending}>
          {t("ai.resetToDefault")}
        </Button>
      ) : null}
      {form.missingModel || form.missingFallbackModel ? (
        <span className="text-2xs text-warning">{t("ai.routeModelRequired")}</span>
      ) : form.dirty ? (
        <span className="text-2xs text-muted-foreground">{t("ai.unsaved")}</span>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                               Global default                               */
/* -------------------------------------------------------------------------- */

function GlobalRouteCard({
  route,
  connections,
}: {
  route: AiTaskRoute;
  connections: AiConnection[];
}) {
  const { t } = useTranslation("settings");
  const form = useRouteForm(route, null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const label = t("ai.globalRouteTitle");

  return (
    <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold">{label}</h4>
            <Badge variant={route.configured ? "success" : "outline"}>
              {route.configured ? t("ai.routeConfigured") : t("ai.routeNotConfigured")}
            </Badge>
          </div>
          <p className="max-w-xl text-2xs leading-relaxed text-muted-foreground">
            {t("ai.globalRouteDescription")}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setAdvancedOpen((value) => !value)}
        >
          {advancedOpen ? t("ai.hideAdvanced") : t("ai.showAdvanced")}
        </Button>
      </div>

      <RouteFields
        form={form}
        connections={connections}
        capability="any"
        labelPrefix={label}
      />
      {advancedOpen ? <AdvancedFields form={form} labelPrefix={label} /> : null}
      <RouteWarnings warnings={route.warnings} />
      <RouteSaveRow form={form} allowUnchanged={false} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                             Per-task overrides                             */
/* -------------------------------------------------------------------------- */

function TaskRouteCard({
  route,
  globalRoute,
  connections,
}: {
  route: AiTaskRoute;
  globalRoute: AiTaskRoute | null;
  connections: AiConnection[];
}) {
  const { t } = useTranslation("settings");
  const errorMessage = useApiErrorMessage();
  const update = useUpdateAiRoute();
  const hasOwnRoute = hasOwnTarget(route);
  const inherited = hasOwnTarget(globalRoute) ? globalRoute : null;
  const [customMode, setCustomMode] = useState(hasOwnRoute);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const form = useRouteForm(route, inherited);
  const taskLabel = t(`ai.tasks.${route.task}`);
  const effectiveConfigured = hasOwnRoute ? route.configured : Boolean(inherited?.configured);

  const reset = () => {
    setCustomMode(false);
    if (!hasOwnRoute) return;
    update.mutate(
      {
        task: route.task,
        payload: {
          connection_id: null,
          model_id: null,
          fallback_connection_id: null,
          fallback_model_id: null,
        },
      },
      {
        onSuccess: () => toast.success(t("ai.routeResetDone")),
        onError: (error) => {
          setCustomMode(true);
          toast.error(errorMessage(error));
        },
      },
    );
  };

  return (
    <div className="space-y-2 rounded-md border border-border/60 bg-background/40 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-xs font-semibold">{taskLabel}</h4>
          <Badge variant={hasOwnRoute ? "default" : "outline"}>
            {hasOwnRoute ? t("ai.routeCustom") : t("ai.routeUsingDefault")}
          </Badge>
          <Badge variant="outline">
            {route.capability === "vision" ? t("ai.capabilityVision") : t("ai.capabilityText")}
          </Badge>
          {!effectiveConfigured ? (
            <Badge variant="warning">{t("ai.routeNotConfigured")}</Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-2xs">
            <span className="text-muted-foreground">{t("ai.customOverride")}</span>
            <Switch
              checked={customMode}
              aria-label={`${taskLabel}: ${t("ai.customOverride")}`}
              onChange={(event) => {
                if (event.target.checked) {
                  setCustomMode(true);
                } else {
                  reset();
                }
              }}
            />
          </label>
          {customMode ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAdvancedOpen((value) => !value)}
            >
              {advancedOpen ? t("ai.hideAdvanced") : t("ai.showAdvanced")}
            </Button>
          ) : null}
        </div>
      </div>

      {customMode ? (
        <>
          <RouteFields
            form={form}
            connections={connections}
            capability={route.capability}
            labelPrefix={taskLabel}
          />
          {advancedOpen ? <AdvancedFields form={form} labelPrefix={taskLabel} /> : null}
          <RouteWarnings warnings={route.warnings} />
          <RouteSaveRow form={form} allowUnchanged={!hasOwnRoute} onReset={reset} />
        </>
      ) : (
        <div className="space-y-1 text-xs">
          {inherited ? (
            <>
              <p>
                <span className="text-muted-foreground">{t("ai.routeInherits")}</span>{" "}
                {inherited.connection_name} ·{" "}
                {inherited.model_display_name || inherited.model_id}
              </p>
              <p className="text-2xs text-muted-foreground">
                {inherited.fallback_connection_id && inherited.fallback_model_id
                  ? t("ai.routeInheritsFallback", {
                      connection: inherited.fallback_connection_name ?? "",
                      model: inherited.fallback_model_id,
                    })
                  : t("ai.routeNoFallback")}
              </p>
            </>
          ) : (
            <p className="text-2xs leading-relaxed text-muted-foreground">
              {t("ai.routeDefaultNotConfigured")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                  Section                                   */
/* -------------------------------------------------------------------------- */

interface AiRouteSettingsProps {
  routes: AiTaskRoute[];
  connections: AiConnection[];
  loading: boolean;
}

export function AiRouteSettings({ routes, connections, loading }: AiRouteSettingsProps) {
  const { t } = useTranslation("settings");
  const globalRoute = routes.find((route) => route.task === "default") ?? null;
  const taskRoutes = routes
    .filter((route) => route.task !== "default")
    .sort(
      (a, b) =>
        TASK_ORDER.indexOf(a.task as AiTaskId) - TASK_ORDER.indexOf(b.task as AiTaskId),
    );

  return (
    <div className="space-y-2">
      <div className="space-y-0.5">
        <h4 className="text-xs font-semibold">{t("ai.routesTitle")}</h4>
        <p className="max-w-xl text-2xs leading-relaxed text-muted-foreground">
          {t("ai.routesDescription")}
        </p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-2 text-2xs text-muted-foreground">
          <Spinner />
          {t("ai.routesLoading")}
        </div>
      ) : connections.length === 0 ? (
        <p className="text-2xs text-muted-foreground">{t("ai.routesNeedConnection")}</p>
      ) : (
        <div className="space-y-2">
          {globalRoute ? (
            <GlobalRouteCard
              key={`default:${globalRoute.updated_at ?? ""}`}
              route={globalRoute}
              connections={connections}
            />
          ) : null}
          {taskRoutes.map((route) => (
            <TaskRouteCard
              key={`${route.task}:${route.updated_at ?? ""}:${route.connection_id ?? ""}:${route.model_id ?? ""}:${globalRoute?.updated_at ?? ""}`}
              route={route}
              globalRoute={globalRoute}
              connections={connections}
            />
          ))}
        </div>
      )}
    </div>
  );
}
