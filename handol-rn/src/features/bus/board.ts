import { isoDate } from '@/core/utils/dateFormatter';
import { builtinTimetable, dayTypeOf, hasBuiltinTimetable } from './scheduleData';
import { calculateNextShuttle, upcomingEntries, withTransfer } from './nextShuttle';
import { reversedDirection, type NextShuttle, type ShuttleDirection, type ShuttleEntry, type ShuttleTimetable } from './model';
import { remoteTimetable, type RemoteSchedule } from './remoteSchedule';
import { computeConnections, legsOf, type ShuttleConnection } from './transfer';

/** 방향별 오늘 시간표. 서버 시간표가 있으면 그것을, 없으면 내장 시간표를 앱 공휴일 목록으로 고른다. now = KST 벽시계 Date */
export function timetableOf(schedule: RemoteSchedule | null, direction: ShuttleDirection, now: Date): ShuttleTimetable | null {
  if (schedule) return remoteTimetable(schedule, direction);
  return hasBuiltinTimetable(now) ? builtinTimetable(direction, dayTypeOf(now)) : null;
}

export interface ShuttleBoard {
  /** 내장 시간표 또는 서버에서 다시 확인하지 못한 캐시를 사용하는지 */
  isReference: boolean;
  timetable: ShuttleTimetable | null;
  /** 반대 방향 시간표 (시간표 화면 두 번째 카드) */
  reversedTimetable: ShuttleTimetable | null;
  next: NextShuttle;
  upcoming: ShuttleEntry[];
  /** 정왕역 ↔ 제2캠퍼스만. 본교를 거치지 않으면 null */
  transfers: ShuttleConnection[] | null;
}

/** 홈 카드와 셔틀 화면이 함께 쓰는 한 방향의 계산 결과 */
export function buildBoard(schedule: RemoteSchedule | null, direction: ShuttleDirection, now: Date, isCached = false): ShuttleBoard {
  if (!schedule && !hasBuiltinTimetable(now)) {
    return {
      isReference: false,
      timetable: null,
      reversedTimetable: null,
      next: {
        status: 'unavailable',
        statusLabel: '시간표 확인 불가',
        subText: '학교 공지에서 최신 시간표를 확인해 주세요.',
      },
      upcoming: [],
      transfers: null,
    };
  }
  const nowMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const timetable = timetableOf(schedule, direction, now);
  const legs = legsOf(direction);
  const transfers = legs
    ? computeConnections(timetableOf(schedule, legs[0], now), timetableOf(schedule, legs[1], now), nowMinutes)
    : null;
  const isReference = isCached || !schedule || schedule.date !== isoDate(now);
  const next = withTransfer(calculateNextShuttle(timetable, nowMinutes), transfers);
  if (isReference && (next.status === 'notOperating' || next.status === 'closed')) {
    next.statusLabel = '다음 출발 정보 없음';
    next.subText = '학교 공지에서 최신 시간표를 확인해 주세요.';
  }
  return {
    isReference,
    timetable,
    reversedTimetable: timetableOf(schedule, reversedDirection(direction), now),
    next,
    upcoming: upcomingEntries(timetable, nowMinutes),
    transfers,
  };
}
