import { useEffect, useRef, useState } from "react";
import type { Bootstrap, Job, Model, RunConfig } from "../src/types";
import { api, errorMessage, exportJob } from "./api";
import { terminal } from "./text";
import { useBankDownload } from "./useBankDownload";
import { useJobEvents } from "./useJobEvents";

type WorkbenchOptions = {
  onModelsLoaded?: (models: Model[]) => void;
};

export function useWorkbench({ onModelsLoaded }: WorkbenchOptions = {}) {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [job, setJob] = useState<Job | null>(null);
  const [history, setHistory] = useState<Job[]>([]);
  const [starting, setStarting] = useState(false);
  const loadingCatalog = useRef(false);
  const modelsCallback = useRef(onModelsLoaded);
  modelsCallback.current = onModelsLoaded;

  const bank = useBankDownload({
    onBankRefresh: (next) =>
      setBoot((current) =>
        current
          ? {
              ...current,
              bank: next.bank,
              bankStatus: next.bankStatus,
              ...(next.bankUpdate ? { bankUpdate: next.bankUpdate } : {}),
              bankError: next.bankError,
            }
          : next,
      ),
    onError: setError,
  });

  const load = async () => {
    if (loadingCatalog.current) return;
    loadingCatalog.current = true;
    setRefreshing(true);
    setError("");
    try {
      const next = await api<Bootstrap>("api/bootstrap");
      setBoot(next);
      setHistory(next.jobs || []);
      setJob(
        (current) =>
          next.jobs.find((item) => !terminal(item.state)) ||
          next.jobs.find((item) => item.id === current?.id) ||
          null,
      );
      modelsCallback.current?.(next.models);
      bank.syncFromBootstrap(next.bankDownload, next.bankUpdate);
      setError(next.gateway.error || "");
    } catch (failure) {
      setBoot(
        (current) =>
          current && {
            ...current,
            gateway: { ...current.gateway, reachable: false },
          },
      );
      setError(errorMessage(failure));
    } finally {
      setRefreshing(false);
      loadingCatalog.current = false;
    }
  };

  useEffect(() => {
    void load().then(bank.queryBankStatus);
  }, []);

  useJobEvents(
    job,
    (next) => {
      setJob((current) => (current?.id === next.id ? next : current));
      setHistory((list) => [
        next,
        ...list.filter((item) => item.id !== next.id),
      ]);
    },
    (failure) => setError(String(failure)),
  );

  const startJob = async (config: RunConfig) => {
    if (
      starting ||
      refreshing ||
      (config.method !== "hueprint" && bank.isRunning())
    )
      return;
    setStarting(true);
    setError("");
    try {
      const next = await api<Job>("api/jobs", {
        method: "POST",
        body: JSON.stringify(config),
      });
      setJob(next);
      setHistory((list) => [
        next,
        ...list.filter((item) => item.id !== next.id),
      ]);
      setBoot(
        (current) =>
          current && {
            ...current,
            ...(config.method === "hueprint"
              ? {}
              : { bankStatus: { state: "ready" as const } }),
            bank:
              config.method === "hueprint"
                ? current.bank
                : current.bank?.builtAt === next.bank.builtAt
                  ? current.bank
                  : { builtAt: next.bank.builtAt },
          },
      );
    } catch (failure) {
      setError(String(failure));
    } finally {
      setStarting(false);
    }
  };

  const cancelJob = async (id: string) => {
    try {
      const next = await api<Job>(`api/jobs/${id}/cancel`, { method: "POST" });
      setJob((current) => (current?.id === id ? next : current));
      setHistory((list) => list.map((item) => (item.id === id ? next : item)));
    } catch (failure) {
      setError(String(failure));
    }
  };

  const retrySample = async (
    jobId: string,
    resultId: string,
    sampleIndex: number,
  ) => {
    setError("");
    try {
      const next = await api<Job>(
        `api/jobs/${encodeURIComponent(jobId)}/results/${encodeURIComponent(resultId)}/samples/${sampleIndex}/retry`,
        { method: "POST" },
      );
      setJob(next);
      setHistory((list) => [
        next,
        ...list.filter((item) => item.id !== next.id),
      ]);
    } catch (failure) {
      setError(String(failure));
    }
  };

  const downloadJob = async (id: string) => {
    try {
      const blob = await exportJob(id);
      if (!blob) return;
      const anchor = document.createElement("a");
      anchor.href = URL.createObjectURL(blob);
      anchor.download = `fingerprint-${id}.json`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
    } catch (failure) {
      setError(String(failure));
    }
  };

  const deleteJob = async (id: string) => {
    try {
      await api(`api/jobs/${id}`, { method: "DELETE" });
      setHistory((list) => list.filter((item) => item.id !== id));
      if (job?.id === id) setJob(null);
    } catch (failure) {
      setError(String(failure));
    }
  };

  return {
    boot,
    refreshing,
    error,
    job,
    history,
    starting,
    bankDownload: bank.bankDownload,
    bankDownloadRunning: bank.bankDownloadRunning,
    bankUpdate: bank.bankUpdate,
    bankUpdateChecking: bank.bankUpdateChecking,
    downloadBank: bank.downloadBank,
    checkBankUpdate: bank.checkBankUpdate,
    load,
    startJob,
    cancelJob,
    retrySample,
    downloadJob,
    deleteJob,
  };
}
