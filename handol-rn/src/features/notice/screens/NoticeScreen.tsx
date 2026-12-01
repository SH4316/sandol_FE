import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { AppTopBar, ErrorRetryView, GradientBackground, HText, LoadingIndicator, colors, metrics } from '@/design-system';
import type { NoticePage } from '../api';
import { FilterChips, SearchBox } from '../components/NoticeHeader';
import { NoticeList } from '../components/NoticeList';
import { noticeListKey, refreshNoticeFirstPage, useNoticeList } from '../hooks';
import { filterNotices, isKeywordFilter, keyOf, type Notice, type NoticeFilter } from '../model';
import { loadBookmarks, markSeen, useBookmarks } from '../storage';

/** 지금 불러와 있는 공지(전체 · 생활관) */
function loadedNotices(client: ReturnType<typeof useQueryClient>): Notice[] {
  return [false, true].flatMap(
    (isDormitory) =>
      client.getQueryData<InfiniteData<NoticePage>>(noticeListKey(isDormitory))?.pages.flatMap((p) => p.items) ?? [],
  );
}

/** 공지 목록 (전체 · 분류 · 생활관). 분류와 검색은 지금까지 불러온 목록 안에서 거른다. */
function ListTab({ filter, query }: { filter: NoticeFilter; query: string }) {
  const isDormitory = filter === 'dormitory';
  const list = useNoticeList(isDormitory);
  const client = useQueryClient();
  const items = useMemo(() => {
    // New notices can shift an existing notice onto the next offset page.
    const seen = new Set<string>();
    const unique = (list.data?.pages ?? []).flatMap((page) => page.items.filter((notice) => {
      const key = keyOf(notice);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }));
    return filterNotices(unique, filter, query);
  }, [list.data, filter, query]);
  if (list.isPending) {
    return (
      <View style={styles.center}>
        <LoadingIndicator />
      </View>
    );
  }
  if (!list.data) return <ErrorRetryView title="공지사항을 불러올 수 없습니다." onRetry={() => void list.refetch()} />;
  const narrowed = isKeywordFilter(filter) || query.trim() !== '';
  const isPartial = narrowed && list.hasNextPage;
  const total = narrowed ? items.length : (list.data.pages.at(-1)?.total ?? 0);
  const loadMore = () => {
    if (list.hasNextPage && list.fetchStatus === 'idle') void list.fetchNextPage({ cancelRefetch: false });
  };
  const showLoadMore = list.hasNextPage && (narrowed || list.isFetchNextPageError || items.length === 0);
  // Reopen the list at the top when the category changes, without remounting its query.
  return (
    <NoticeList
      key={filter}
      items={items}
      total={total}
      isPartial={isPartial}
      emptyText={isPartial ? null : narrowed ? '조건에 맞는 공지가 없습니다.' : undefined}
      isLoadingMore={list.isFetchingNextPage}
      onEndReached={list.hasNextPage && !showLoadMore ? loadMore : undefined}
      onLoadMore={showLoadMore ? loadMore : undefined}
      loadMoreError={list.isFetchNextPageError}
      isRefreshing={list.isRefetching}
      onRefresh={() => {
        if (list.fetchStatus === 'idle') void refreshNoticeFirstPage(client, isDormitory);
      }}
    />
  );
}

function SavedTab({ query }: { query: string }) {
  const bookmarks = useBookmarks();
  const items = filterNotices(bookmarks, 'saved', query);
  const emptyText = bookmarks.length ? '검색어와 일치하는 저장 공지가 없습니다.' : '저장한 공지가 없습니다.';
  return <NoticeList items={items} total={items.length} emptyText={emptyText} />;
}

/** 공지사항 탭 (Figma 공지사항2): 검색창 · 분류 칩 · 공지별 카드 */
export default function NoticeScreen() {
  const [filter, setFilter] = useState<NoticeFilter>('all');
  const [query, setQuery] = useState('');
  const client = useQueryClient();

  useEffect(() => {
    void loadBookmarks();
  }, []);

  // 목록을 떠나면(다른 화면·탭으로 이동, 앱이 백그라운드로) 불러온 공지를 '본 공지'로 남긴다.
  useFocusEffect(
    useCallback(() => {
      const sub = AppState.addEventListener('change', (s) => {
        if (s === 'background') void markSeen(loadedNotices(client));
      });
      return () => {
        sub.remove();
        void markSeen(loadedNotices(client));
      };
    }, [client]),
  );

  return (
    <GradientBackground>
      <AppTopBar
        title="공지사항"
        titleNode={<HText variant="title">공지사항</HText>}
        onBack={() => router.navigate('/home')}
        backgroundColor={colors.transparent}
        horizontalPadding={metrics.pageGutter - 10}
      />
      <View style={styles.search}>
        <SearchBox value={query} onChange={setQuery} />
      </View>
      <View style={styles.chips}>
        <FilterChips selected={filter} onSelect={setFilter} />
      </View>
      <View style={styles.flex}>
        {filter === 'saved' ? <SavedTab query={query} /> : <ListTab key={filter === 'dormitory' ? 'dormitory' : 'general'} filter={filter} query={query} />}
      </View>
    </GradientBackground>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  search: { paddingHorizontal: metrics.pageGutter, paddingTop: 38 },
  chips: { paddingHorizontal: metrics.pageGutter, paddingTop: 12 },
});
