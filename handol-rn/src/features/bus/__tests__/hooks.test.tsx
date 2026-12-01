import type { PropsWithChildren } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { api, ApiError } from '@/core/api/client';
import { clock as kstClock } from '@/core/utils/koreaTime';
import { BusTimeCard } from '../components/BusTimeCard';
import { useShuttleBoard } from '../hooks';
import { CACHE_KEY } from '../remoteSource';
import { refreshShuttleClock, useShuttleClockMinute } from '../store';

jest.mock('../store', () => ({
  chooseDirection: jest.fn(),
  refreshShuttleClock: jest.fn(),
  useChosenDirection: () => 'schoolToJeongwang',
  useSecondTick: () => 0,
  useShuttleClockMinute: jest.fn(),
}));
jest.mock('@/core/location/userLocation', () => ({ useUserLocation: () => ({}) }));
jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }));
jest.mock('lottie-react-native', () => () => null);
jest.mock('react-native-gesture-handler', () => ({}));
jest.mock('react-native-reanimated', () => ({ Easing: { out: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

function response(version = 'abc', departure = '09:00') {
  return {
    date: '2027-03-02',
    version,
    day_type: 'weekday',
    valid_from: '2027-03-02',
    valid_to: '2027-03-03',
    stops: [],
    routes: [{
      directions: ['main_in', 'main_out', 'campus2_out', 'campus2_in', 'campus2_from_station', 'campus2_to_station'].map(
        (id) => ({ id, segments: id === 'main_out' ? [{ type: 'fixed', time: departure }] : [] }),
      ),
    }],
  };
}

const makeClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });

it('최신 서버 응답을 다음 날 오프라인에서 쓰고 유효기간이 지나면 감춘다', async () => {
  await AsyncStorage.removeItem(CACHE_KEY);
  const clock = jest.mocked(useShuttleClockMinute);
  clock.mockReturnValue(Date.UTC(2027, 2, 2, 8, 55));
  const body = response();
  const get = jest.spyOn(api, 'get').mockResolvedValueOnce(body).mockRejectedValue(new Error('offline'));
  const client = makeClient();
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

  try {
    const { result, rerender, unmount } = await renderHook(() => useShuttleBoard('schoolToJeongwang'), { wrapper });
    try {
      await waitFor(() => expect(result.current.next.departureMinutes).toBe(540));
      expect(result.current.isReference).toBe(false);
      expect(JSON.parse((await AsyncStorage.getItem(CACHE_KEY))!)).toEqual(body);

      clock.mockReturnValue(Date.UTC(2027, 2, 3, 8, 55));
      await rerender(undefined);
      await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
      expect(result.current.next.departureMinutes).toBe(540);
      expect(result.current.isReference).toBe(true);

      clock.mockReturnValue(Date.UTC(2027, 2, 4, 8, 55));
      await rerender(undefined);
      await waitFor(() => expect(get).toHaveBeenCalledTimes(3));
      expect(result.current.next.status).toBe('unavailable');
      expect(result.current.upcoming).toEqual([]);
    } finally {
      await unmount();
    }
  } finally {
    client.clear();
    get.mockRestore();
  }
});

it('홈 카드에서 당일 캐시를 참고로 표시하고 새로고침의 304 응답으로 확인한다', async () => {
  await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(response()));
  jest.mocked(useShuttleClockMinute).mockReturnValue(Date.UTC(2027, 2, 2, 7, 55));
  const wallClock = jest.spyOn(kstClock, 'now').mockReturnValue(Date.UTC(2027, 2, 1, 22, 55));
  const updated = response('def', '09:15');
  let resolveUpdate!: (body: typeof updated) => void;
  const pendingUpdate = new Promise<typeof updated>((resolve) => { resolveUpdate = resolve; });
  const get = jest.spyOn(api, 'get')
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new ApiError('Not Modified', { status: 304 }))
    .mockReturnValueOnce(pendingUpdate)
    .mockRejectedValue(new Error('offline'));
  const client = makeClient();
  const newSession = makeClient();
  const timetableQueryKey = ['bus', 'timetable', '2027-03-02'];
  const options = { normalizer: (text: string) => text.replace(/\u200B/g, '') };
  const refreshCard = () => fireEvent.press(screen.getByRole('button', { name: '새로고침' }));
  try {
    const app = await render(<QueryClientProvider client={client}><BusTimeCard /></QueryClientProvider>);
    await screen.findByText('참고 시간표', options);
    expect(screen.getByText('09:00 출발', options)).toBeOnTheScreen();
    await waitFor(() => expect(client.getQueryData(timetableQueryKey)).toBeNull());

    await refreshCard();
    await waitFor(() => expect(screen.queryByText('참고 시간표', options)).toBeNull());
    expect(get).toHaveBeenNthCalledWith(2, '/static-info/bus/timetable', expect.objectContaining({
      query: { date: '2027-03-02' },
      headers: { 'If-None-Match': '"abc-20270302"' },
    }));
    expect(refreshShuttleClock).toHaveBeenCalled();

    await refreshCard();
    await refreshCard();
    expect(get).toHaveBeenCalledTimes(3);
    await act(() => { resolveUpdate(updated); });
    await screen.findByText('09:15 출발', options);
    expect(screen.queryByText('참고 시간표', options)).toBeNull();
    expect(JSON.parse((await AsyncStorage.getItem(CACHE_KEY))!)).toEqual(updated);
    await app.unmount();

    await render(<QueryClientProvider client={newSession}><BusTimeCard /></QueryClientProvider>);
    await screen.findByText('참고 시간표', options);
    expect(screen.getByText('09:15 출발', options)).toBeOnTheScreen();
    expect(get).toHaveBeenCalledTimes(4);
  } finally {
    client.clear();
    newSession.clear();
    get.mockRestore();
    wallClock.mockRestore();
    jest.mocked(refreshShuttleClock).mockClear();
  }
});

it('새로고침 도중 화면을 떠나면 요청을 취소하고 새로고침은 정상 종료된다', async () => {
  await AsyncStorage.removeItem(CACHE_KEY);
  jest.mocked(useShuttleClockMinute).mockReturnValue(Date.UTC(2027, 2, 2, 7, 55));
  const wallClock = jest.spyOn(kstClock, 'now').mockReturnValue(Date.UTC(2027, 2, 1, 22, 55));
  const get = jest.spyOn(api, 'get').mockResolvedValueOnce(response()).mockReturnValueOnce(new Promise(() => undefined));
  const client = makeClient();
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  try {
    const { result, unmount } = await renderHook(() => useShuttleBoard('schoolToJeongwang'), { wrapper });
    await waitFor(() => expect(result.current.next.departureMinutes).toBe(540));
    let refresh!: Promise<void>;
    await act(() => { refresh = result.current.refresh(); });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    const signal = get.mock.lastCall?.[1]?.signal;
    await Promise.all([unmount(), expect(refresh).resolves.toBeUndefined()]);
    expect(signal?.aborted).toBe(true);
  } finally {
    client.clear();
    get.mockRestore();
    wallClock.mockRestore();
    jest.mocked(refreshShuttleClock).mockClear();
  }
});
