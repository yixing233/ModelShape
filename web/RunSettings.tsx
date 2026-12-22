import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent,
  type SetStateAction,
} from "react";
import { createPortal } from "react-dom";
import {
  CaretDown,
  MagnifyingGlass,
  SlidersHorizontal,
  X,
} from "@phosphor-icons/react";
import type { Account, Model, RunConfig } from "../src/types";
import { AppMenu } from "./AppMenu";
import { VendorMark } from "./VendorMark";
import {
  agentProfileLabel,
  hueprintPresetLabel,
  integerInRange,
  localize,
  methodLabel,
  type AgentProfile,
  type Text,
} from "./text";
import "./settings.css";

const POPOVER_GAP = 4;
const POPOVER_EDGE = 8;
const POPOVER_MAX_HEIGHT = 360;
const AGENT_PROFILES: AgentProfile[] = [
  "default",
  "codex",
  "antigravity",
  "claude",
  "deepseek-harness",
];

export type SettingsConfig = {
  method: NonNullable<RunConfig["method"]>;
  preset: NonNullable<RunConfig["preset"]>;
  api: RunConfig["api"];
  agent: AgentProfile;
  effort: string;
  serviceTier: RunConfig["serviceTier"];
  strict: boolean;
  stream: boolean;
  sampleParallel: number | string;
  deadlineSeconds: number | string;
};

type RunSettingsProps = {
  t: Text;
  models: Model[];
  accounts: Account[];
  ready: boolean;
  provider: string;
  onProvider: Dispatch<SetStateAction<string>>;
  selected: string;
  onSelect: Dispatch<SetStateAction<string>>;
  account: string;
  onAccount: Dispatch<SetStateAction<string>>;
  config: SettingsConfig;
  onConfig: Dispatch<SetStateAction<SettingsConfig>>;
  runId?: string;
};

function placeModelsPopover(trigger: HTMLElement, popover: HTMLElement) {
  const rect = trigger.getBoundingClientRect();
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;
  const maxWidth = Math.max(0, viewportWidth - POPOVER_EDGE * 2);
  const width = Math.min(Math.max(rect.width, 360), maxWidth);
  const maxViewportHeight = Math.max(0, viewportHeight - POPOVER_EDGE * 2);

  popover.style.width = `${Math.round(width)}px`;
  popover.style.maxHeight = `${Math.min(POPOVER_MAX_HEIGHT, maxViewportHeight)}px`;
  popover.style.left = "0px";
  popover.style.top = "0px";

  const naturalHeight = Math.min(
    popover.offsetHeight,
    POPOVER_MAX_HEIGHT,
    maxViewportHeight,
  );
  const below = viewportHeight - rect.bottom - POPOVER_GAP - POPOVER_EDGE;
  const above = rect.top - POPOVER_GAP - POPOVER_EDGE;
  const opensUp = naturalHeight > below && above > below;
  const room = Math.max(0, opensUp ? above : below);
  let height = Math.min(naturalHeight, room);
  let top: number;

  if (
    height >= Math.min(140, naturalHeight) ||
    naturalHeight <= Math.max(above, below)
  ) {
    top = opensUp ? rect.top - POPOVER_GAP - height : rect.bottom + POPOVER_GAP;
  } else {
    height = Math.min(naturalHeight, maxViewportHeight);
    top = Math.max(
      POPOVER_EDGE,
      Math.min(
        rect.bottom + POPOVER_GAP,
        viewportHeight - POPOVER_EDGE - height,
      ),
    );
  }

  const maxTop = Math.max(POPOVER_EDGE, viewportHeight - POPOVER_EDGE - height);
  top = Math.max(POPOVER_EDGE, Math.min(top, maxTop));
  const left = Math.max(
    POPOVER_EDGE,
    Math.min(rect.left, viewportWidth - POPOVER_EDGE - width),
  );

  popover.style.maxHeight = `${Math.max(0, Math.min(height, maxViewportHeight))}px`;
  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
  popover.dataset.side = opensUp ? "top" : "bottom";
}

export function RunSettings({
  t,
  models,
  accounts,
  ready,
  provider,
  onProvider,
  selected,
  onSelect,
  account,
  onAccount,
  config,
  onConfig,
  runId,
}: RunSettingsProps) {
  const id = useId().replace(/:/g, "");
  const bodyId = `run-settings-body-${id}`;
  const methodLabelId = `run-settings-method-label-${id}`;
  const modelsLabelId = `run-settings-models-label-${id}`;
  const modelsCountId = `run-settings-models-count-${id}`;
  const modelsListId = `run-settings-models-list-${id}`;
  const modelsName = `run-settings-models-${id}`;
  const accountId = `run-settings-account-${id}`;
  const accountListId = `run-settings-account-list-${id}`;
  const advancedId = `run-settings-advanced-${id}`;
  const errorId = `run-settings-error-${id}`;

  const [open, setOpen] = useState(() => !runId);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [modelsOpen, setModelsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const hueprint = config.method === "hueprint";

  const modelsFieldRef = useRef<HTMLDivElement>(null);
  const modelsTriggerRef = useRef<HTMLButtonElement>(null);
  const modelsPopoverRef = useRef<HTMLDivElement>(null);
  const modelsSearchRef = useRef<HTMLInputElement>(null);
  const modelsListRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (runId) setOpen(false);
  }, [runId]);

  useEffect(() => {
    if (!open) setModelsOpen(false);
  }, [open]);

  const modelById = useMemo(
    () => new Map(models.map((model) => [model.id, model])),
    [models],
  );
  const selectedModel = selected ? modelById.get(selected) : undefined;
  const geminiSelected = (selectedModel?.nativeEndpoints ?? []).some(
    (endpoint) => endpoint.toLowerCase().includes("generatecontent"),
  );

  useEffect(() => {
    if (
      (config.api === "gemini" || geminiSelected) &&
      config.serviceTier === "ultrafast"
    ) {
      onConfig((current) => ({ ...current, serviceTier: "default" }));
    }
  }, [config.api, config.serviceTier, geminiSelected, onConfig]);

  const providerOptions = useMemo(() => {
    const values = [
      "all",
      ...Array.from(new Set(models.map((model) => model.provider))),
    ];
    if (provider && !values.includes(provider)) values.push(provider);
    return values.map((value) => ({
      value,
      label:
        value === "all"
          ? localize(t, "全部提供商", "全部提供者", "All providers")
          : value,
    }));
  }, [models, provider, t]);

  const filteredModels = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return models
      .filter((model) => {
        if (provider !== "all" && model.provider !== provider) return false;
        if (!normalizedQuery) return true;
        return `${model.name} ${model.id} ${model.provider}`
          .toLowerCase()
          .includes(normalizedQuery);
      })
      .sort((left, right) => left.provider.localeCompare(right.provider));
  }, [models, provider, query]);

  const accountOptions = useMemo(
    () =>
      accounts.filter(
        (entry) => !selectedModel || selectedModel.provider === entry.provider,
      ),
    [accounts, selectedModel],
  );

  const effortChoices = useMemo(
    () => selectedModel?.efforts ?? [],
    [selectedModel],
  );

  const effectiveEffort = effortChoices.includes(config.effort)
    ? config.effort
    : "";
  const configValid =
    integerInRange(config.sampleParallel, 1, 3) &&
    integerInRange(config.deadlineSeconds, 10, 900);

  const updateConfig = (patch: Partial<SettingsConfig>) => {
    onConfig((current) => ({ ...current, ...patch }));
  };

  const changeMethod = (method: SettingsConfig["method"]) => {
    if (method === config.method) return;
    updateConfig({ method });
  };

  const closeModels = (restoreFocus: boolean) => {
    setModelsOpen(false);
    if (restoreFocus) modelsTriggerRef.current?.focus();
  };

  const selectModel = (modelId: string) => {
    onSelect(modelId);
    closeModels(true);
  };

  useLayoutEffect(() => {
    if (modelsOpen && modelsTriggerRef.current && modelsPopoverRef.current) {
      placeModelsPopover(modelsTriggerRef.current, modelsPopoverRef.current);
    }
  }, [modelsOpen, query, provider, selected, models.length, ready]);

  useEffect(() => {
    if (!modelsOpen) return;
    const frame = requestAnimationFrame(() => {
      modelsSearchRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [modelsOpen]);

  useEffect(() => {
    if (!modelsOpen) return;

    const inside = (node: EventTarget | null) =>
      node instanceof Node &&
      Boolean(
        modelsFieldRef.current?.contains(node) ||
        modelsPopoverRef.current?.contains(node),
      );

    const closeOutside = (event: PointerEvent) => {
      if (!inside(event.target)) setModelsOpen(false);
    };
    const follow = (event: Event) => {
      if (
        event.target instanceof Node &&
        modelsPopoverRef.current?.contains(event.target)
      ) {
        return;
      }
      if (modelsTriggerRef.current && modelsPopoverRef.current) {
        placeModelsPopover(modelsTriggerRef.current, modelsPopoverRef.current);
      }
    };
    const reposition = () => {
      if (modelsTriggerRef.current && modelsPopoverRef.current) {
        placeModelsPopover(modelsTriggerRef.current, modelsPopoverRef.current);
      }
    };

    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("scroll", follow, true);
    window.addEventListener("resize", reposition);
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(reposition);
    if (observer && modelsTriggerRef.current)
      observer.observe(modelsTriggerRef.current);

    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", reposition);
      observer?.disconnect();
    };
  }, [modelsOpen]);

  const focusOption = (index: number) => {
    const options = Array.from(
      modelsListRef.current?.querySelectorAll<HTMLInputElement>(
        'input[type="radio"]:not(:disabled)',
      ) || [],
    );
    if (!options.length) return;
    options[(index + options.length) % options.length]?.focus();
  };

  const onPopoverKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeModels(true);
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      closeModels(true);
    }
  };

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusOption(0);
    } else if (event.key === "Enter") {
      const first = filteredModels[0];
      if (!first) return;
      event.preventDefault();
      selectModel(first.id);
    }
  };

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const options = Array.from(
      modelsListRef.current?.querySelectorAll<HTMLInputElement>(
        'input[type="radio"]:not(:disabled)',
      ) || [],
    );
    if (!options.length) return;
    const index = options.indexOf(event.target as HTMLInputElement);
    if (index < 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusOption(index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusOption(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusOption(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusOption(options.length - 1);
    }
  };

  const providerLabel =
    provider === "all"
      ? localize(t, "全部提供商", "全部提供者", "All providers")
      : provider;
  const selectedSummary =
    selectedModel?.id ||
    selected ||
    localize(t, "未选择模型", "未選擇模型", "No model selected");
  const streamState = config.stream
    ? localize(t, "开", "開", "On")
    : localize(t, "关", "關", "Off");
  const agentLabel = agentProfileLabel(t, config.agent);
  const runSummary = hueprint
    ? `${methodLabel(t, config.method)} · ${hueprintPresetLabel(t, config.preset)} · ${providerLabel} / ${selectedSummary}`
    : `${providerLabel} / ${selectedSummary} · ${t.agent} ${agentLabel} · ${t.stream} ${streamState}`;
  return (
    <section
      className={`config-panel run-settings ${open ? "is-open" : "is-collapsed"}`}
      aria-label={t.settings}
      data-open={open ? "true" : "false"}
      data-method={config.method}
    >
      <div className="run-settings-method-bar">
        <div className="run-settings-method-group">
          <span id={methodLabelId} className="run-settings-label">
            {t.method}
          </span>
          <div
            className={
              "run-settings-method-control" +
              (config.method === "hueprint" ? " is-hueprint" : "")
            }
            role="radiogroup"
            aria-labelledby={methodLabelId}
          >
            <label
              className={
                "run-settings-method-option" +
                (config.method === "numeric" ? " is-selected" : "")
              }
            >
              <input
                type="radio"
                name={`run-settings-method-${id}`}
                value="numeric"
                checked={config.method === "numeric"}
                onChange={() => changeMethod("numeric")}
              />
              <span>{t.methodNumeric}</span>
            </label>
            <label
              className={
                "run-settings-method-option" +
                (config.method === "hueprint" ? " is-selected" : "")
              }
            >
              <input
                type="radio"
                name={`run-settings-method-${id}`}
                value="hueprint"
                checked={config.method === "hueprint"}
                onChange={() => changeMethod("hueprint")}
              />
              <span>{t.methodHueprint}</span>
            </label>
          </div>
        </div>
        {hueprint && (
          <div className="run-settings-preset-group">
            <span className="run-settings-label">{t.preset}</span>
            <div className="run-settings-preset">
              <AppMenu
                label={t.preset}
                value={config.preset}
                options={[
                  { value: "quick", label: t.presetQuick },
                  { value: "standard", label: t.presetStandard },
                ]}
                onChange={(value) =>
                  updateConfig({
                    preset: value === "standard" ? "standard" : "quick",
                  })
                }
              />
            </div>
          </div>
        )}
      </div>
      <button
        type="button"
        className="run-settings-summary"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((current) => !current)}
      >
        <SlidersHorizontal
          className="run-settings-summary-icon"
          size={16}
          aria-hidden="true"
        />
        <span className="run-settings-summary-title">{t.settings}</span>
        <span className="run-settings-summary-divider" aria-hidden="true" />
        <span className="run-settings-summary-copy">
          <span className="run-settings-summary-primary" title={runSummary}>
            {runSummary}
          </span>
        </span>
        <CaretDown
          className={`run-settings-chevron ${open ? "open" : ""}`}
          size={16}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="run-settings-body" id={bodyId}>
          <div className="run-settings-row run-settings-primary">
            <div className="run-settings-field">
              <span className="run-settings-label">{t.provider}</span>
              <AppMenu
                label={t.provider}
                value={provider}
                options={providerOptions}
                onChange={onProvider}
                disabled={!ready}
              />
            </div>

            <div
              className="run-settings-field run-settings-models-field"
              ref={modelsFieldRef}
            >
              <div className="run-settings-label-row">
                <span className="run-settings-label" id={modelsLabelId}>
                  {t.model}
                </span>
                <span
                  className="run-settings-count"
                  id={modelsCountId}
                  aria-live="polite"
                >
                  {selectedModel ? "1/1" : "0/1"} {t.selected}
                </span>
              </div>
              <button
                type="button"
                ref={modelsTriggerRef}
                className="run-settings-model-trigger"
                aria-haspopup="dialog"
                aria-expanded={modelsOpen}
                aria-controls={modelsOpen ? modelsListId : undefined}
                aria-labelledby={modelsLabelId}
                aria-describedby={modelsCountId}
                disabled={!ready}
                onClick={() => setModelsOpen((current) => !current)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setModelsOpen(true);
                  } else if (event.key === "Escape" && modelsOpen) {
                    event.preventDefault();
                    closeModels(true);
                  }
                }}
              >
                <MagnifyingGlass
                  className="run-settings-model-search-icon"
                  size={15}
                  aria-hidden="true"
                />
                {selectedModel && (
                  <VendorMark
                    family={selectedModel.provider}
                    model={selectedModel.id}
                    size={15}
                    fallback={false}
                  />
                )}
                <span
                  className={`run-settings-model-value ${
                    selectedModel || !ready ? "" : "is-placeholder"
                  }`}
                >
                  {!ready
                    ? localize(
                        t,
                        "正在加载模型…",
                        "正在載入模型…",
                        "Loading models…",
                      )
                    : selectedModel
                      ? selectedModel.name || selectedModel.id
                      : localize(t, "选择模型…", "選擇模型…", "Select model…")}
                </span>
                {selectedModel && (
                  <code
                    className="run-settings-model-inline-id"
                    title={selectedModel.id}
                  >
                    {selectedModel.id}
                  </code>
                )}
                <CaretDown
                  className={`run-settings-chevron ${modelsOpen ? "open" : ""}`}
                  size={15}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          <div className="run-settings-row run-settings-secondary">
            <div className="run-settings-field">
              <label className="run-settings-label" htmlFor={accountId}>
                {t.account}
              </label>
              <input
                id={accountId}
                className="run-settings-input"
                value={account}
                list={accountListId}
                onChange={(event) => onAccount(event.target.value)}
                placeholder={localize(
                  t,
                  "可选：账号 ID 或名称",
                  "可選：帳號 ID 或名稱",
                  "Optional account ID or name",
                )}
                autoComplete="off"
              />
              <datalist id={accountListId}>
                {accountOptions.map((entry) => (
                  <option
                    key={`${entry.provider}/${entry.id}`}
                    value={entry.id}
                  >
                    {entry.name} · {entry.provider}
                  </option>
                ))}
              </datalist>
            </div>

            <div className="run-settings-field">
              <span className="run-settings-label">{t.protocol}</span>
              <AppMenu
                label={t.protocol}
                value={config.api}
                options={[
                  { value: "auto", label: localize(t, "自动", "自動", "Auto") },
                  { value: "chat_completions", label: "chat_completions" },
                  { value: "responses", label: "responses" },
                  { value: "messages", label: "messages" },
                  { value: "gemini", label: "Gemini" },
                ]}
                onChange={(value) => {
                  const api = value as SettingsConfig["api"];
                  updateConfig({
                    api,
                    ...((api === "gemini" || geminiSelected) &&
                    config.serviceTier === "ultrafast"
                      ? { serviceTier: "default" as const }
                      : {}),
                  });
                }}
              />
            </div>

            <div className="run-settings-field">
              <span className="run-settings-label">{t.effort}</span>
              <AppMenu
                label={t.effort}
                value={effectiveEffort}
                options={[
                  {
                    value: "",
                    label: localize(t, "默认", "預設", "Default"),
                  },
                  ...effortChoices.map((value) => ({ value, label: value })),
                ]}
                onChange={(value) => updateConfig({ effort: value })}
              />
            </div>

            <div className="run-settings-field">
              <span className="run-settings-label">{t.agent}</span>
              <AppMenu
                label={t.agent}
                value={config.agent}
                options={AGENT_PROFILES.map((value) => ({
                  value,
                  label: agentProfileLabel(t, value),
                }))}
                onChange={(value) =>
                  updateConfig({ agent: value as SettingsConfig["agent"] })
                }
              />
            </div>
          </div>

          <div className="run-settings-switches">
            <div className="run-settings-switch-cell">
              <div className="run-settings-switch-copy">
                <strong>{t.stream}</strong>
                <small>
                  {localize(
                    t,
                    "边生成边显示",
                    "邊產生邊顯示",
                    "Show output as it is generated",
                  )}
                </small>
              </div>
              <button
                type="button"
                className={"run-settings-switch " + (config.stream ? "on" : "")}
                role="switch"
                aria-label={t.stream}
                aria-checked={config.stream}
                onClick={() => updateConfig({ stream: !config.stream })}
              >
                <i aria-hidden="true" />
              </button>
            </div>
            <div
              className={
                "run-settings-switch-cell" + (hueprint ? " is-disabled" : "")
              }
            >
              <div className="run-settings-switch-copy">
                <strong>{t.strict}</strong>
                <small>
                  {hueprint
                    ? localize(
                        t,
                        "光谱指纹下固定关闭",
                        "光譜指紋下固定關閉",
                        "Always off for HuePrint",
                      )
                    : localize(
                        t,
                        "仅接受完整的 3 条采样",
                        "僅接受完整的 3 條取樣",
                        "Require all three samples",
                      )}
                </small>
              </div>
              <button
                type="button"
                className={
                  "run-settings-switch " +
                  (!hueprint && config.strict ? "on" : "")
                }
                role="switch"
                aria-label={t.strict}
                aria-checked={!hueprint && config.strict}
                disabled={hueprint}
                onClick={() => updateConfig({ strict: !config.strict })}
              >
                <i aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="run-settings-advanced">
            <button
              type="button"
              className="ghost-button run-settings-advanced-toggle"
              aria-expanded={advancedOpen}
              aria-controls={advancedId}
              onClick={() => setAdvancedOpen((current) => !current)}
            >
              <CaretDown
                className={`run-settings-chevron ${advancedOpen ? "open" : ""}`}
                size={14}
                aria-hidden="true"
              />
              <span>
                {hueprint
                  ? localize(
                      t,
                      "服务等级、并行与超时",
                      "服務等級、並行與逾時",
                      "Service tier, concurrency & deadline",
                    )
                  : localize(
                      t,
                      "服务等级、样本并行与超时",
                      "服務等級、樣本並行與逾時",
                      "Service tier, sample concurrency & deadline",
                    )}
              </span>
            </button>

            {advancedOpen && (
              <div className="run-settings-advanced-body" id={advancedId}>
                <div className="run-settings-advanced-grid">
                  <div className="run-settings-field">
                    <span className="run-settings-label">{t.tier}</span>
                    <AppMenu
                      label={t.tier}
                      value={config.serviceTier}
                      options={[
                        {
                          value: "default",
                          label: localize(t, "默认", "預設", "Default"),
                        },
                        { value: "flex", label: "Flex" },
                        { value: "fast", label: "Fast" },
                        ...(config.api === "gemini" || geminiSelected
                          ? []
                          : [
                              {
                                value: "ultrafast" as const,
                                label: localize(
                                  t,
                                  "极速",
                                  "極速",
                                  "Ultra-fast",
                                ),
                              },
                            ]),
                      ]}
                      onChange={(value) =>
                        updateConfig({
                          serviceTier: value as SettingsConfig["serviceTier"],
                        })
                      }
                    />
                  </div>

                  <label className="run-settings-field">
                    <span className="run-settings-label">
                      {t.sampleParallel}
                    </span>
                    <input
                      className="run-settings-input"
                      type="number"
                      min="1"
                      max="3"
                      step="1"
                      aria-invalid={
                        !integerInRange(config.sampleParallel, 1, 3)
                      }
                      aria-describedby={!configValid ? errorId : undefined}
                      value={config.sampleParallel}
                      onChange={(event) =>
                        updateConfig({ sampleParallel: event.target.value })
                      }
                    />
                  </label>

                  <label className="run-settings-field">
                    <span className="run-settings-label">{t.deadline}</span>
                    <input
                      className="run-settings-input"
                      type="number"
                      min="10"
                      max="900"
                      step="1"
                      aria-invalid={
                        !integerInRange(config.deadlineSeconds, 10, 900)
                      }
                      aria-describedby={!configValid ? errorId : undefined}
                      value={config.deadlineSeconds}
                      onChange={(event) =>
                        updateConfig({ deadlineSeconds: event.target.value })
                      }
                    />
                  </label>
                </div>
                {!configValid && (
                  <p className="run-settings-error" id={errorId} role="alert">
                    {localize(
                      t,
                      "样本并行数须为 1–3 的整数，超时须为 10–900 的整数秒。",
                      "樣本並行數須為 1–3 的整數，逾時須為 10–900 的整數秒。",
                      "Sample parallelism must be an integer from 1–3; deadline must be 10–900 whole seconds.",
                    )}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {open &&
        modelsOpen &&
        modelsTriggerRef.current &&
        createPortal(
          <div
            ref={modelsPopoverRef}
            className="run-settings-popover"
            role="dialog"
            aria-label={localize(t, "选择模型", "選擇模型", "Select model")}
            onKeyDown={onPopoverKeyDown}
          >
            <div className="run-settings-popover-search">
              <MagnifyingGlass size={15} aria-hidden="true" />
              <input
                ref={modelsSearchRef}
                value={query}
                placeholder={t.search}
                aria-label={t.search}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onSearchKeyDown}
              />
              {query && (
                <button
                  type="button"
                  className="icon-button run-settings-search-clear"
                  aria-label={localize(
                    t,
                    "清除搜索",
                    "清除搜尋",
                    "Clear search",
                  )}
                  title={localize(t, "清除搜索", "清除搜尋", "Clear search")}
                  onClick={() => {
                    setQuery("");
                    modelsSearchRef.current?.focus();
                  }}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </div>
            <div
              ref={modelsListRef}
              id={modelsListId}
              className="run-settings-model-list"
              role="radiogroup"
              aria-label={t.model}
              onKeyDown={onListKeyDown}
            >
              {!ready ? (
                <div className="run-settings-empty">
                  <p>
                    {localize(
                      t,
                      "正在加载模型…",
                      "正在載入模型…",
                      "Loading models…",
                    )}
                  </p>
                </div>
              ) : filteredModels.length ? (
                filteredModels.map((model) => {
                  const isSelected = selected === model.id;
                  return (
                    <label
                      className={`run-settings-model-option ${
                        isSelected ? "selected" : ""
                      }`}
                      key={model.id}
                    >
                      <input
                        type="radio"
                        name={modelsName}
                        value={model.id}
                        aria-label={`${model.name} · ${model.id}`}
                        checked={selected === model.id}
                        onChange={() => selectModel(model.id)}
                        onClick={() => {
                          if (isSelected) selectModel(model.id);
                        }}
                      />
                      <VendorMark
                        family={model.provider}
                        model={model.id}
                        size={16}
                        fallback={false}
                      />
                      <span className="run-settings-model-copy">
                        <strong title={model.name}>{model.name}</strong>
                        <small title={model.id}>{model.id}</small>
                      </span>
                      <span
                        className="run-settings-model-provider"
                        title={model.provider}
                      >
                        {model.provider}
                      </span>
                    </label>
                  );
                })
              ) : (
                <div className="run-settings-empty">
                  <p>
                    {models.length
                      ? localize(
                          t,
                          "没有匹配的模型",
                          "沒有相符的模型",
                          "No matching models",
                        )
                      : t.noModels}
                  </p>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </section>
  );
}
