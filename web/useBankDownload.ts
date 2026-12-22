import { useEffect, useRef, useState } from "react";
import type { BankDownload, BankUpdate, Bootstrap } from "../src/types";
import { api, errorMessage, HttpError } from "./api";

type BankStatusResponse = Pick<Bootstrap, "bankDownload" | "bankUpdate">;
type BankDownloadResponse = Pick<
  Bootstrap,
  "bank" | "bankStatus" | "bankDownload" | "bankUpdate"
> & {
  error?: string;
};
type BankCheckResponse = Pick<
  Bootstrap,
  "bank" | "bankStatus" | "bankDownload" | "bankUpdate"
> & {
  error?: string;
};

type Options = {
  onBankRefresh: (bootstrap: Bootstrap) => void;
  onError: (message: string) => void;
};

export function useBankDownload({ onBankRefresh, onError }: Options) {
  const [bankDownload, setBankDownload] = useState<BankDownload>();
  const [bankUpdate, setBankUpdate] = useState<BankUpdate>();
  const bankDownloadRef = useRef<BankDownload | undefined>(undefined);
  const bankUpdateRef = useRef<BankUpdate | undefined>(undefined);
  const bankPosting = useRef(false);
  const bankChecking = useRef(false);
  const bankStatusUnavailable = useRef(false);
  const bankFinalized = useRef(false);
  const callbacks = useRef({ onBankRefresh, onError });
  callbacks.current = { onBankRefresh, onError };

  const bankDownloadRunning = bankDownload?.state === "running";
  const bankUpdateChecking = bankUpdate?.state === "checking";

  const applyBankDownload = (next: BankDownload | undefined) => {
    if (next?.state === "running") bankFinalized.current = false;
    bankDownloadRef.current = next;
    setBankDownload(next);
  };

  const applyBankUpdate = (next: BankUpdate | undefined) => {
    bankUpdateRef.current = next;
    setBankUpdate(next);
  };

  const refreshBank = async () => {
    try {
      const next = await api<Bootstrap>("api/bootstrap");
      callbacks.current.onBankRefresh(next);
    } catch (error) {
      callbacks.current.onError(errorMessage(error));
    }
  };

  const finishBankDownload = (next: BankDownload) => {
    if (bankFinalized.current) return;
    bankFinalized.current = true;
    bankDownloadRef.current = next;
    setBankDownload(next);
    if (next.state === "completed") {
      applyBankUpdate(undefined);
    }
    void refreshBank();
  };

  const queryBankStatus = async () => {
    try {
      const status = await api<BankStatusResponse>("api/bank/status");
      bankStatusUnavailable.current = false;
      const next = status.bankDownload;
      if (
        next &&
        !(next.state === "idle" && bankDownloadRef.current?.state === "running")
      ) {
        applyBankDownload(next);
      }
      if (
        status.bankUpdate &&
        bankUpdateRef.current?.state !== "checking"
      ) {
        applyBankUpdate(status.bankUpdate);
      }
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) {
        bankStatusUnavailable.current = true;
      }
    }
  };

  const syncFromBootstrap = (
    next: BankDownload | undefined,
    nextUpdate?: BankUpdate,
  ) => {
    if (
      next &&
      !(next.state === "idle" && bankDownloadRef.current?.state === "running")
    ) {
      applyBankDownload(next);
    }
    if (nextUpdate && bankUpdateRef.current?.state !== "checking") {
      applyBankUpdate(nextUpdate);
    }
  };

  const checkBankUpdate = async () => {
    if (
      bankChecking.current ||
      bankUpdateRef.current?.state === "checking" ||
      bankDownloadRef.current?.state === "running"
    )
      return;
    bankChecking.current = true;
    applyBankUpdate({ state: "checking" });
    try {
      const result = await api<BankCheckResponse>("api/bank/check", {
        method: "POST",
      });
      if (result.bankUpdate) {
        applyBankUpdate(result.bankUpdate);
      } else if (result.error) {
        applyBankUpdate({
          state: "failed",
          checkedAt: new Date().toISOString(),
          error: result.error,
        });
      } else {
        applyBankUpdate(undefined);
      }
      if ("bank" in result && result.bankStatus) {
        callbacks.current.onBankRefresh(result as Bootstrap);
      }
    } catch (error) {
      applyBankUpdate({
        state: "failed",
        checkedAt: new Date().toISOString(),
        error: errorMessage(error),
      });
    } finally {
      bankChecking.current = false;
    }
  };

  const downloadBank = async () => {
    if (bankPosting.current || bankDownloadRef.current?.state === "running")
      return;
    bankPosting.current = true;
    applyBankDownload({
      state: "running",
      phase: "checking",
      completedParts: 0,
      totalParts: 0,
      downloadedBytes: 0,
      totalBytes: 0,
    });
    callbacks.current.onError("");
    try {
      const result = await api<BankDownloadResponse>("api/bank/download", {
        method: "POST",
      });
      const next = result.bankDownload;
      if (next?.state === "running") {
        applyBankDownload(next);
      } else if (next?.state === "completed" || next?.state === "failed") {
        finishBankDownload(next);
      }
      if (result.error) {
        callbacks.current.onError(result.error);
        if (next?.state !== "completed" && next?.state !== "failed") {
          finishBankDownload({ state: "failed", error: result.error });
        }
      } else if (!next && bankStatusUnavailable.current) {
        finishBankDownload({ state: "completed" });
      }
    } catch (error) {
      const message = errorMessage(error);
      callbacks.current.onError(message);
      finishBankDownload({ state: "failed", error: message });
    } finally {
      bankPosting.current = false;
    }
  };

  useEffect(() => {
    if (!bankDownloadRunning) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      if (cancelled) return;
      try {
        const status = await api<BankStatusResponse>("api/bank/status");
        bankStatusUnavailable.current = false;
        if (cancelled) return;
        const next = status.bankDownload;
        if (next?.state === "running") {
          applyBankDownload(next);
        } else if (next?.state === "completed" || next?.state === "failed") {
          finishBankDownload(next);
          return;
        } else if (next?.state === "idle" && !bankPosting.current) {
          applyBankDownload(next);
          await refreshBank();
          return;
        }
      } catch (error) {
        if (cancelled) return;
        if (error instanceof HttpError && error.status === 404) {
          bankStatusUnavailable.current = true;
          if (!bankPosting.current) applyBankDownload(undefined);
          return;
        }
      }
      if (!cancelled) timer = setTimeout(() => void poll(), 250);
    };
    timer = setTimeout(() => void poll(), 250);
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [bankDownloadRunning]);

  return {
    bankDownload,
    bankDownloadRunning,
    bankUpdate,
    bankUpdateChecking,
    isRunning: () => bankDownloadRef.current?.state === "running",
    syncFromBootstrap,
    queryBankStatus,
    downloadBank,
    checkBankUpdate,
  };
}
