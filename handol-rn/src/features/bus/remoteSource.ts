import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, ApiError } from '@/core/api/client';
import { dayTypeOf } from './scheduleData';
import { parseRemoteSchedule, type RemoteSchedule } from './remoteSchedule';

export const CACHE_KEY = 'bus.shuttle_timetable';

/** 마지막 성공 응답(기기 캐시). 없거나 깨졌으면 null */
export async function readScheduleCache(): Promise<RemoteSchedule | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    return raw ? parseRemoteSchedule(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/**
 * 같은 날짜의 미운행 응답도 그대로 쓴다. 다른 날짜에는 두 날짜가 모두 운행 기간에
 * 속하고 요일 구분이 같은 경우에만 재사용한다. (today = KST 벽시계 Date)
 */
export function usableOn(cached: RemoteSchedule, todayIso: string, today: Date): boolean {
  const { date, validFrom, validTo, dayType } = cached;
  if (date === todayIso) return true;
  if (validFrom === undefined || validTo === undefined || dayType !== dayTypeOf(today)) return false;
  return (
    (validFrom === null || (date >= validFrom && todayIso >= validFrom)) &&
    (validTo === null || (date <= validTo && todayIso <= validTo))
  );
}

/**
 * 오늘(KST) 시간표를 서버에서 받는다. 같은 날 캐시가 있으면 날짜를 포함한 ETag 로 재검증한다.
 */
export async function fetchRemoteSchedule(
  todayIso: string,
  cached: RemoteSchedule | null,
  signal?: AbortSignal,
): Promise<RemoteSchedule | null> {
  const sameDay = cached?.date === todayIso;
  try {
    const body = await api.get<unknown>('/static-info/bus/timetable', {
      query: { date: todayIso },
      headers: sameDay && cached ? { 'If-None-Match': `"${cached.version}-${todayIso.replace(/-/g, '')}"` } : undefined,
      signal,
    });
    const remote = parseRemoteSchedule(body);
    if (signal?.aborted || remote?.date !== todayIso) return null;
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(body)).catch(() => undefined);
    return remote;
  } catch (e) {
    return sameDay && e instanceof ApiError && e.status === 304 ? cached : null;
  }
}
