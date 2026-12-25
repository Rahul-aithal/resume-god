import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import type { ProfileSource } from "@resume-god/api-client";
import { fetchSources } from "./api";

export const isSyncing = (source: ProfileSource) => source.status === "syncing";

/** The shared sources list. Polls only while a sync runs; when one finishes,
 * its new suggestions and the profile are fetched again. */
export function useSources(enabled = true) {
  const queryClient = useQueryClient();
  const wasSyncing = useRef(false);
  return useQuery({
    queryKey: ["sources"],
    queryFn: async () => {
      const data = await fetchSources();
      const syncing = data.sources.some(isSyncing);
      if (wasSyncing.current && !syncing) {
        void queryClient.invalidateQueries({ queryKey: ["suggestions"] });
        void queryClient.invalidateQueries({ queryKey: ["profile"] });
      }
      wasSyncing.current = syncing;
      return data;
    },
    enabled,
    refetchInterval: (query) =>
      query.state.data?.sources.some(isSyncing) ? 2_000 : false,
  });
}

/** "3 min ago", "2 days ago". */
export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 60) return "just now";
  const units: Array<[number, string]> = [
    [60, "min"],
    [3600, "hour"],
    [86400, "day"],
  ];
  let label = "";
  for (const [size, name] of units) {
    if (seconds >= size) {
      const value = Math.floor(seconds / size);
      label = `${value} ${name}${value === 1 || name === "min" ? "" : "s"} ago`;
    }
  }
  return label;
}
