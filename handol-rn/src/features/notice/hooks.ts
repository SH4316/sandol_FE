import { infiniteQueryOptions, useInfiniteQuery, type QueryClient } from '@tanstack/react-query';
import { fetchNoticePage, NOTICE_PAGE_SIZE, rememberNotices } from './api';

export const noticeListKey = (isDormitory: boolean) => ['notice', 'list', isDormitory] as const;

function noticeListOptions(isDormitory: boolean) {
  return infiniteQueryOptions({
    queryKey: noticeListKey(isDormitory),
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const page = await fetchNoticePage(isDormitory, pageParam);
      rememberNotices(page.items);
      return page;
    },
    getNextPageParam: (last) => (last.page * NOTICE_PAGE_SIZE < last.total ? last.page + 1 : undefined),
  });
}

/** 일반 공지 / 생활관 공지 (같은 로직이라 isDormitory 로 나눈다) */
export function useNoticeList(isDormitory: boolean) {
  return useInfiniteQuery(noticeListOptions(isDormitory));
}

/** 당겨서 새로고침: 1페이지를 다시 받으면 기존 페이지를 교체한다. */
export async function refreshNoticeFirstPage(client: QueryClient, isDormitory: boolean): Promise<void> {
  const options = noticeListOptions(isDormitory);
  if (client.getQueryState(options.queryKey)?.fetchStatus !== 'idle') return;
  try {
    await client.infiniteQuery({ ...options, pages: 1, staleTime: 0 });
  } catch {
    // The infinite query retains its cached pages and exposes the refetch error.
  }
}
