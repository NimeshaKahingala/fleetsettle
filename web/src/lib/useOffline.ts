import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

export const useOffline = (): boolean =>
  !useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
  );
