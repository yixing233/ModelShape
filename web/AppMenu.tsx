import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { CaretDown, Check } from "@phosphor-icons/react";

export type AppMenuOption = { value: string; label: string };

type AppMenuProps = {
  label: string;
  value: string;
  options: AppMenuOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
};

const MENU_GAP = 4;
const VIEWPORT_EDGE = 8;
const MENU_MAX_HEIGHT = 280;

type MenuSide = "top" | "bottom";

/**
 * Positions a portalled list in viewport coordinates. It follows the trigger
 * below or above, aligns to the trigger's edges, and clamps to the window.
 */
function positionMenu(trigger: HTMLElement, list: HTMLElement) {
  const triggerRect = trigger.getBoundingClientRect();
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;
  const maxWidth = Math.max(0, viewportWidth - VIEWPORT_EDGE * 2);

  list.style.fontSize = getComputedStyle(trigger).fontSize;
  list.style.minWidth = `${Math.round(triggerRect.width)}px`;
  list.style.maxWidth = `${maxWidth}px`;
  list.style.maxHeight = `${MENU_MAX_HEIGHT}px`;
  // Measure from the window's left edge, where nothing narrows the list.
  list.style.left = "0px";
  list.style.top = "0px";

  const width = list.offsetWidth;
  const height = list.offsetHeight;
  const below = viewportHeight - triggerRect.bottom - MENU_GAP - VIEWPORT_EDGE;
  const above = triggerRect.top - MENU_GAP - VIEWPORT_EDGE;
  const side: MenuSide = height > below && above > below ? "top" : "bottom";
  const available = Math.max(0, side === "top" ? above : below);
  const maxHeight = Math.max(0, Math.min(height, available));

  const preferredLeft =
    triggerRect.left + width > viewportWidth - VIEWPORT_EDGE
      ? triggerRect.right - width
      : triggerRect.left;
  const left = Math.max(
    VIEWPORT_EDGE,
    Math.min(preferredLeft, viewportWidth - VIEWPORT_EDGE - width),
  );
  const top =
    side === "top"
      ? triggerRect.top - MENU_GAP - maxHeight
      : triggerRect.bottom + MENU_GAP;

  list.style.maxHeight = `${maxHeight}px`;
  list.style.left = `${Math.round(left)}px`;
  list.style.top = `${Math.round(top)}px`;
  list.dataset.side = side;
}

function containsTarget(
  target: EventTarget | null,
  ...containers: Array<HTMLElement | null>
) {
  return (
    target instanceof Node &&
    containers.some((container) => container?.contains(target))
  );
}

function moveIndex(current: number, delta: number, length: number) {
  if (!length) return current;
  return (current + delta + length) % length;
}

function useMenuController(
  value: string,
  options: AppMenuOption[],
  onChange: (value: string) => void,
) {
  const id = useId();
  const listId = `app-menu-${id.replace(/:/g, "")}`;
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const selected = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const [active, setActive] = useState(selected);

  useEffect(() => setActive(selected), [selected]);

  const optionLabels = options.map((option) => option.label).join("\n");
  useLayoutEffect(() => {
    if (open && triggerRef.current && listRef.current) {
      positionMenu(triggerRef.current, listRef.current);
    }
  }, [open, optionLabels]);

  useEffect(() => {
    // The list uses viewport coordinates, so focusing it scrolls nothing.
    if (open) listRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const follow = (event: Event) => {
      if (
        event.target instanceof Node &&
        listRef.current?.contains(event.target)
      ) {
        return;
      }
      if (triggerRef.current && listRef.current) {
        positionMenu(triggerRef.current, listRef.current);
      }
    };
    window.addEventListener("resize", follow);
    document.addEventListener("scroll", follow, true);
    return () => {
      window.removeEventListener("resize", follow);
      document.removeEventListener("scroll", follow, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!containsTarget(event.target, rootRef.current, listRef.current)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  const closeAndFocusTrigger = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    setActive(index);
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const move = (delta: number) => {
    setActive((current) => moveIndex(current, delta, options.length));
  };

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "Enter" ||
      event.key === " "
    ) {
      event.preventDefault();
      setActive(selected);
      setOpen(true);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  const onListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeAndFocusTrigger();
    } else if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      if (!open) setOpen(true);
      move(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActive(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActive(Math.max(0, options.length - 1));
    } else if (event.key === "Tab") {
      setOpen(false);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(active);
    }
  };

  return {
    listId,
    rootRef,
    triggerRef,
    listRef,
    open,
    selected,
    active,
    setActive,
    setOpen,
    choose,
    onTriggerKeyDown,
    onListKeyDown,
  };
}

/** A Magpie-style listbox trigger, with native keyboard semantics. */
export function AppMenu({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: AppMenuProps) {
  const menu = useMenuController(value, options, onChange);
  const selectedLabel =
    options.find((option) => option.value === value)?.label ?? value;

  return (
    <div className="app-menu" ref={menu.rootRef}>
      <button
        ref={menu.triggerRef}
        type="button"
        className="app-menu-trigger"
        aria-label={label}
        aria-haspopup="listbox"
        aria-controls={menu.listId}
        aria-expanded={menu.open}
        disabled={disabled}
        onClick={() => {
          menu.setActive(menu.selected);
          menu.setOpen((current) => !current);
        }}
        onKeyDown={menu.onTriggerKeyDown}
      >
        <span>{selectedLabel}</span>
        <span className="app-menu-chevron" aria-hidden="true">
          <CaretDown size={14} weight="regular" />
        </span>
      </button>
      {typeof document !== "undefined" &&
        createPortal(
          <div
            id={menu.listId}
            ref={menu.listRef}
            className="app-menu-list"
            role="listbox"
            aria-label={label}
            aria-activedescendant={`${menu.listId}-option-${menu.active}`}
            tabIndex={menu.open ? 0 : -1}
            hidden={!menu.open}
            onKeyDown={menu.onListKeyDown}
            onBlur={(event) => {
              if (
                !containsTarget(
                  event.relatedTarget,
                  menu.rootRef.current,
                  menu.listRef.current,
                )
              ) {
                menu.setOpen(false);
              }
            }}
          >
            {options.map((option, index) => (
              <button
                key={option.value}
                id={`${menu.listId}-option-${index}`}
                type="button"
                role="option"
                aria-selected={option.value === value}
                className={[
                  option.value === value ? "selected" : "",
                  index === menu.active ? "active" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                tabIndex={-1}
                onMouseEnter={() => menu.setActive(index)}
                onClick={() => menu.choose(index)}
              >
                <span>{option.label}</span>
                {option.value === value && (
                  <span className="app-menu-option-check" aria-hidden="true">
                    <Check size={14} weight="bold" />
                  </span>
                )}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
