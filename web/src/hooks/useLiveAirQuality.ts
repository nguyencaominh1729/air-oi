import { useCallback, useEffect, useRef, useState } from 'react';
import type { AirQualityBundle } from '../types/airQuality';
import {
  extractOfflineFallbackSnapshots,
  fetchOpenMeteoLiveFeed,
  type LiveFeedResult,
} from '../lib/openMeteoLive';

export interface UseLiveAirQualityState {
  liveFeed: LiveFeedResult | null;
  liveLoading: boolean;
  refreshLive: () => Promise<void>;
  setOfflinePreview: () => void;
}

/**
 * Shared real-time Open-Meteo air quality state used across Overview, OpenMeteoLiveCard,
 * and Webcam AR ("Không khí ngay thời điểm này"). Auto-fetches once bundle is ready and
 * degrades cleanly to offline 2026-02-18 snapshots when offline or unreachable.
 */
export function useLiveAirQuality(
  bundle: AirQualityBundle | null,
): UseLiveAirQualityState {
  const [liveFeed, setLiveFeed] = useState<LiveFeedResult | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const fetchedOnceRef = useRef(false);

  const refreshLive = useCallback(async () => {
    if (!bundle) return;
    setLiveLoading(true);
    try {
      const result = await fetchOpenMeteoLiveFeed(bundle, { timeoutMs: 8000 });
      setLiveFeed(result);
    } finally {
      setLiveLoading(false);
    }
  }, [bundle]);

  const setOfflinePreview = useCallback(() => {
    if (!bundle) return;
    setLiveFeed({
      source: 'offline-fallback',
      fetchedAtIso: new Date().toISOString(),
      fallbackReason:
        'Đang xem chế độ Offline Fallback dùng ngày cuối 2026-02-18 trong bundle.',
      snapshots: extractOfflineFallbackSnapshots(bundle),
    });
  }, [bundle]);

  useEffect(() => {
    if (!bundle || fetchedOnceRef.current) return;
    fetchedOnceRef.current = true;
    void refreshLive();
  }, [bundle, refreshLive]);

  useEffect(() => {
    if (!bundle) return;
    const handleOffline = () => {
      setLiveFeed({
        source: 'offline-fallback',
        fetchedAtIso: new Date().toISOString(),
        fallbackReason:
          'Mất kết nối mạng (Offline) — tự động chuyển sang dữ liệu ngày cuối trong bundle.',
        snapshots: extractOfflineFallbackSnapshots(bundle),
      });
    };
    const handleOnline = () => {
      void refreshLive();
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [bundle, refreshLive]);

  return {
    liveFeed,
    liveLoading,
    refreshLive,
    setOfflinePreview,
  };
}
