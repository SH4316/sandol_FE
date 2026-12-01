import type { PropsWithChildren } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import { api } from '@/core/api/client';
import { useShuttleBoard } from '../hooks';
import { CACHE_KEY } from '../remoteSource';
import { useShuttleClockMinute } from '../store';

jest.mock('../store', () => ({ useShuttleClockMinute: jest.fn() }));
jest.mock('@/core/location/userLocation', () => ({ useUserLocation: jest.fn() }));

it('최신 서버 응답을 다음 날 오프라인에서 쓰고 유효기간이 지나면 감춘다', async () => {
  await AsyncStorage.removeItem(CACHE_KEY);
  const clock = jest.mocked(useShuttleClockMinute);
  clock.mockReturnValue(Date.UTC(2027, 2, 2, 8, 55));
  const body = {
    date: '2027-03-02',
    version: 'abc',
    day_type: 'weekday',
    valid_from: '2027-03-02',
    valid_to: '2027-03-03',
    stops: [],
    routes: [{
      directions: ['main_in', 'main_out', 'campus2_out', 'campus2_in', 'campus2_from_station', 'campus2_to_station'].map(
        (id) => ({ id, segments: id === 'main_out' ? [{ type: 'fixed', time: '09:00' }] : [] }),
      ),
    }],
  };
  const get = jest.spyOn(api, 'get').mockResolvedValueOnce(body).mockRejectedValue(new Error('offline'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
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
