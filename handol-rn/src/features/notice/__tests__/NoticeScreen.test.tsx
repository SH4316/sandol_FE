import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { RefreshControl } from 'react-native';
import { api } from '@/core/api/client';
import NoticeScreen from '../screens/NoticeScreen';
import { toggleBookmark } from '../storage';

jest.mock('expo-router', () => ({ router: { navigate: jest.fn(), push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('@/core/api/client', () => ({ api: { get: jest.fn() } }));
jest.mock('lottie-react-native', () => () => null);
jest.mock('react-native-gesture-handler', () => ({}));
jest.mock('react-native-reanimated', () => ({ Easing: { out: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const mockGet = jest.mocked(api.get);
const generalPath = '/notice-notification/notice';
const dormitoryPath = '/notice-notification/dormitory-notice';
const more = '이전 공지 더 불러오기';
const retry = '이전 공지 다시 불러오기';

const notice = (id: number, title: string) => ({
  id, title, url: `https://example.com/${id}`, author: '학생처', createAt: '2026-11-23T10:00:00',
});

function page(page: number, total: number, firstTitle = '학내 안내') {
  const offset = (page - 1) * 10;
  const items = Array.from({ length: Math.min(10, total - offset) }, (_, i) => (
    notice(offset + i + 1, i === 0 ? firstTitle : `학내 안내 ${offset + i + 1}`)
  ));
  return { page, total, size: 10, items };
}

const textOptions = { normalizer: (text: string) => text.replace(/\u200B/g, '') };

async function renderNotice() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  await render(<QueryClientProvider client={client}><NoticeScreen /></QueryClientProvider>);
}

const search = (query: string) => fireEvent.changeText(screen.getByLabelText('공지 검색'), query);
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const refresh = () => act(() => {
  const control = RefreshControl as typeof RefreshControl & { latestRef: RefreshControl };
  control.latestRef.props.onRefresh?.();
});

beforeEach(() => mockGet.mockReset());

it('can search past multiple empty result pages and stops at a full final page', async () => {
  let resolveSecondPage!: (response: ReturnType<typeof page>) => void;
  const secondPage = new Promise<ReturnType<typeof page>>((resolve) => { resolveSecondPage = resolve; });
  mockGet.mockResolvedValueOnce(page(1, 30)).mockReturnValueOnce(secondPage)
    .mockResolvedValueOnce(page(3, 30, '도서관 휴관'));
  await renderNotice();
  await screen.findByText('총 30건', textOptions);
  await search(' 도서관 ');

  expect(screen.getByText('불러온 공지 중 0건', textOptions)).toBeOnTheScreen();
  expect(mockGet).toHaveBeenCalledTimes(1);
  await press(more);
  await waitFor(() => expect(mockGet).toHaveBeenNthCalledWith(2, generalPath, { query: { page: 2, size: 10 } }));
  const loading = await screen.findByRole('button', { name: '이전 공지 불러오는 중', busy: true, disabled: true });
  await fireEvent.press(loading);
  await refresh();
  expect(mockGet).toHaveBeenCalledTimes(2);
  await act(() => { resolveSecondPage(page(2, 30)); });
  await screen.findByRole('button', { name: more, disabled: false });
  expect(screen.getByText('불러온 공지 중 0건', textOptions)).toBeOnTheScreen();

  await press(more);
  expect(await screen.findByLabelText('도서관 휴관')).toBeOnTheScreen();
  expect(screen.getByText('총 1건', textOptions)).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: more })).toBeNull();
  expect(mockGet).toHaveBeenCalledTimes(3);
  await press('검색어 지우기');
  expect(screen.getByText('총 30건', textOptions)).toBeOnTheScreen();
  expect(mockGet).toHaveBeenCalledTimes(3);
});

it('uses the shared general pages for category filters and retries failed pages without discarding results', async () => {
  mockGet.mockResolvedValueOnce(page(1, 12, '장학 안내')).mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(page(2, 12, '장학 신청'));
  await renderNotice();
  await screen.findByText('총 12건', textOptions);
  await press('장학');

  expect(screen.getByText('불러온 공지 중 1건', textOptions)).toBeOnTheScreen();
  expect(mockGet).toHaveBeenCalledTimes(1);
  await press(more);
  await screen.findByRole('button', { name: retry });
  expect(screen.getByText('이전 공지를 불러오지 못했습니다.', textOptions)).toBeOnTheScreen();
  expect(screen.getByLabelText('장학 안내')).toBeOnTheScreen();
  expect(screen.getByText('불러온 공지 중 1건', textOptions)).toBeOnTheScreen();

  await press(retry);
  expect(await screen.findByLabelText('장학 신청')).toBeOnTheScreen();
  expect(screen.getByText('총 2건', textOptions)).toBeOnTheScreen();
  expect(mockGet).toHaveBeenNthCalledWith(3, generalPath, { query: { page: 2, size: 10 } });
});

it('keeps older search results during a failed refresh and restarts at page one on success', async () => {
  let rejectRefresh!: (reason: Error) => void;
  const pendingRefresh = new Promise<ReturnType<typeof page>>((_, reject) => { rejectRefresh = reject; });
  mockGet.mockResolvedValueOnce(page(1, 21)).mockResolvedValueOnce(page(2, 21, '도서관 휴관'))
    .mockReturnValueOnce(pendingRefresh).mockResolvedValueOnce(page(1, 21, '도서관 개관'));
  await renderNotice();
  await screen.findByText('총 21건', textOptions);
  await search('도서관');
  await press(more);
  await screen.findByLabelText('도서관 휴관');

  await refresh();
  const blockedMore = await screen.findByRole('button', { name: more, disabled: true });
  expect(screen.getByLabelText('도서관 휴관')).toBeOnTheScreen();
  await refresh();
  await fireEvent.press(blockedMore);
  expect(mockGet).toHaveBeenCalledTimes(3);

  await act(() => { rejectRefresh(new Error('offline')); });
  await screen.findByText('공지 목록을 새로고침하지 못했습니다.', textOptions);
  expect(screen.getByLabelText('도서관 휴관')).toBeOnTheScreen();
  expect(screen.getByText('불러온 공지 중 1건', textOptions)).toBeOnTheScreen();

  await press('새로고침 다시 시도');
  expect(await screen.findByLabelText('도서관 개관')).toBeOnTheScreen();
  expect(screen.queryByLabelText('도서관 휴관')).toBeNull();
  expect(screen.queryByRole('button', { name: '새로고침 다시 시도' })).toBeNull();
  expect(mockGet).toHaveBeenCalledTimes(4);
  expect(mockGet).toHaveBeenNthCalledWith(4, generalPath, { query: { page: 1, size: 10 } });
});

it('searches dormitory pages separately and searches saved notices locally', async () => {
  const saved = { ...notice(41, '저장한 게시물'), createdAt: '2026-11-23T10:00:00' };
  await act(() => toggleBookmark(saved));
  try {
    mockGet.mockResolvedValueOnce(page(1, 1, '캠퍼스')).mockResolvedValueOnce(page(1, 11))
      .mockResolvedValueOnce(page(2, 11));
    await renderNotice();
    await screen.findByText('총 1건', textOptions);
    await search('입사');
    await press('생활관');
    await screen.findByRole('button', { name: more });
    expect(screen.getByText('불러온 공지 중 0건', textOptions)).toBeOnTheScreen();

    await press(more);
    expect(await screen.findByText('조건에 맞는 공지가 없습니다.', textOptions)).toBeOnTheScreen();
    expect(screen.getByText('총 0건', textOptions)).toBeOnTheScreen();
    expect(mockGet).toHaveBeenNthCalledWith(3, dormitoryPath, { query: { page: 2, size: 10 } });

    await press('저장한 공지');
    expect(screen.getByText('검색어와 일치하는 저장 공지가 없습니다.', textOptions)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: more })).toBeNull();
    await search('게시물');
    expect(screen.getByLabelText('저장한 게시물')).toBeOnTheScreen();
    expect(screen.getByText('총 1건', textOptions)).toBeOnTheScreen();
    expect(mockGet).toHaveBeenCalledTimes(3);
  } finally {
    await act(() => toggleBookmark(saved));
  }
});
