import { parseRemoteSchedule, remoteTimetable } from '../remoteSchedule';
import { buildBoard } from '../board';
import { usableOn } from '../remoteSource';

const direction = (id: string, from: string, segments: unknown[]) => ({ id, from, segments });

function body(overrides: Record<string, unknown> = {}, tweak?: (r: Record<string, unknown>[]) => void) {
  const routes = [
    {
      directions: [
        direction('main_in', 'jeongwang', [{ type: 'frequent', start: '08:40', end: '10:00' }, { type: 'fixed', time: '10:00' }]),
        direction('main_out', 'main_campus', [{ type: 'fixed', time: '09:00' }]),
      ],
    },
    {
      directions: [
        direction('campus2_out', 'main_campus', []),
        direction('campus2_in', 'campus2', [{ type: 'fixed', time: '09:40' }]),
        direction('campus2_from_station', 'jeongwang', [{ type: 'arrival_board', start: '17:00', end: '22:17' }]),
        direction('campus2_to_station', 'campus2', []),
      ],
    },
  ];
  tweak?.(routes as unknown as Record<string, unknown>[]);
  return {
    date: '2026-11-24',
    version: 'abc',
    day_type: 'weekday',
    stops: [
      { id: 'main_campus', name: '정문', lat: 37.3, lng: 126.7, boarding_note: '산융관 앞' },
      { id: 'jeongwang', name: '정왕역', lat: null, lng: null },
      { id: 'campus2', name: '제2캠퍼스' },
    ],
    routes,
    source: { needs_review: true },
    ...overrides,
  };
}

describe('parseRemoteSchedule', () => {
  it('정상 응답을 시간표로 바꾼다', () => {
    const r = parseRemoteSchedule(body());
    expect(r).not.toBeNull();
    expect(r?.needsReview).toBe(true);
    expect(r?.stops.main_campus).toMatchObject({ name: '정문', boardingNote: '산융관 앞' });
    expect(r?.stops.jeongwang.lat).toBeNull();
    const t = r && remoteTimetable(r, 'jeongwangToSchool');
    expect(t?.entries).toEqual([
      { type: 'flexible', start: 520, end: 600 },
      { type: 'fixed', start: 600 },
    ]);
  });
  it('도착버스 탑승의 승차 안내는 출발 정류장 boarding_note → 구간 note → 기본 문구', () => {
    const r = parseRemoteSchedule(body());
    expect(r && remoteTimetable(r, 'jeongwangToCampus2')?.entries[0].boardingNote).toBe('도착 버스 탑승');
    const withNote = parseRemoteSchedule(
      body({ stops: [{ id: 'jeongwang', name: '정왕역', boarding_note: '꽃집 앞' }, { id: 'main_campus', name: '정문' }, { id: 'campus2', name: '2' }] }),
    );
    expect(withNote && remoteTimetable(withNote, 'jeongwangToCampus2')?.entries[0].boardingNote).toBe('꽃집 앞');
  });
  it('segments 가 비면 미운행(null)', () => {
    const r = parseRemoteSchedule(body());
    expect(r && remoteTimetable(r, 'schoolToCampus2')).toBeNull();
  });
  it('방향 6개가 모두 없으면 통째로 버린다', () => {
    expect(parseRemoteSchedule(body({}, (routes) => (routes[1] as { directions: unknown[] }).directions.pop()))).toBeNull();
  });
  it('모르는 구간 종류 · 시각 형식은 통째로 버린다', () => {
    expect(parseRemoteSchedule(body({}, (r) => ((r[0] as { directions: { segments: unknown[] }[] }).directions[1].segments = [{ type: 'weird' }])))).toBeNull();
    expect(parseRemoteSchedule(body({}, (r) => ((r[0] as { directions: { segments: unknown[] }[] }).directions[1].segments = [{ type: 'fixed', time: '9:00' }])))).toBeNull();
    expect(parseRemoteSchedule(body({}, (r) => ((r[0] as { directions: { segments: unknown[] }[] }).directions[1].segments = [{ type: 'fixed', time: '24:00' }])))).toBeNull();
  });
  it('필드 타입이 계약과 다르면 null', () => {
    expect(parseRemoteSchedule(body({ routes: 'x' }))).toBeNull();
    expect(parseRemoteSchedule(body({ day_type: 'funday' }))).toBeNull();
    expect(parseRemoteSchedule(null)).toBeNull();
    expect(parseRemoteSchedule('text')).toBeNull();
  });
  it('서버 시간표가 있으면 내장 대신 쓴다', () => {
    const r = parseRemoteSchedule(body({ date: '2026-11-29' }));
    const b = buildBoard(r, 'schoolToJeongwang', new Date(Date.UTC(2026, 10, 29, 8, 55))); // 일요일이지만 서버가 정한 시간표
    expect(b.isReference).toBe(false);
    expect(b.next).toMatchObject({ status: 'upcoming', departureMinutes: 540 });
  });
  it('유효기간이 역순이거나 유효하지 않은 날짜면 거부한다', () => {
    expect(parseRemoteSchedule(body({ valid_from: '2026-02-30' }))).toBeNull();
    expect(parseRemoteSchedule(body({ valid_from: '2026-12-22', valid_to: '2026-09-01' }))).toBeNull();
    expect(parseRemoteSchedule(body({ valid_to: '2026-11-23' }))).toBeNull();
  });
  it('운행 기간 밖의 조회일에 서버가 돌려준 빈 시간표는 그날 미운행으로 표시한다', () => {
    const r = parseRemoteSchedule(body(
      { date: '2026-12-28', valid_from: '2026-09-01', valid_to: '2026-12-22' },
      (routes) => routes.forEach((route) => (route.directions as { segments: unknown[] }[]).forEach((d) => { d.segments = []; })),
    ));
    const now = new Date('2026-12-28T09:00:00Z');
    expect(r).not.toBeNull();
    expect(usableOn(r!, '2026-12-28', now)).toBe(true);
    expect(usableOn(r!, '2026-12-22', new Date('2026-12-22T09:00:00Z'))).toBe(false);
    expect(buildBoard(r, 'schoolToJeongwang', now).next.status).toBe('notOperating');
  });
});

describe('캐시 시간표 재사용', () => {
  it.each([
    ['2026-08-31', false],
    ['2026-09-01', true],
    ['2026-11-28', false],
    ['2026-12-22', true],
    ['2026-12-23', false],
  ])('기간과 요일을 확인한다: %s', (date, expected) => {
    const r = parseRemoteSchedule(body({ valid_from: '2026-09-01', valid_to: '2026-12-22' }));
    expect(usableOn(r!, date, new Date(`${date}T09:00:00Z`))).toBe(expected);
  });
  it('기간 필드가 생략된 기존 캐시는 조회일에만 쓰고, 명시적인 null은 열린 경계로 쓴다', () => {
    const today = new Date('2026-12-28T09:00:00Z');
    const legacy = parseRemoteSchedule(body());
    const open = parseRemoteSchedule(body({ valid_from: '2026-09-01', valid_to: null }));
    const unbounded = parseRemoteSchedule(body({ valid_from: null, valid_to: null }));
    expect(usableOn(legacy!, '2026-11-24', new Date('2026-11-24T09:00:00Z'))).toBe(true);
    expect(usableOn(legacy!, '2026-12-28', today)).toBe(false);
    expect(usableOn(open!, '2026-12-28', today)).toBe(true);
    expect(usableOn(unbounded!, '2026-12-28', today)).toBe(true);
  });
});
