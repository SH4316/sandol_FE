import { useCallback } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { HandolButton, HPressable, HText, LoadingIndicator, MaterialIcon, colors, metrics, radius, spacing } from '@/design-system';
import { isNewNotice, keyOf, newCutoff, type Notice } from '../model';
import { toggleBookmark, useBookmarks, useSeen } from '../storage';
import { NoticeCard } from './NoticeCard';
import { SummaryRow } from './NoticeHeader';

/** 목록 끝에서 이만큼(px) 안으로 스크롤하면 다음 페이지를 부른다(Flutter _pagingController) */
const LOAD_MORE_EXTENT = 300;

/** 요약 줄('최신 공지 · 총 N건 · 최신순') 아래에 공지 카드를 늘어놓는다. */
export function NoticeList({
  items,
  total,
  isPartial = false,
  isLoadingMore = false,
  onEndReached,
  onLoadMore,
  loadMoreError = false,
  onRefresh,
  isRefreshing = false,
  refreshError = false,
  emptyText = '공지사항이 없습니다.',
}: {
  items: Notice[];
  total: number;
  isPartial?: boolean;
  isLoadingMore?: boolean;
  onEndReached?: () => void;
  onLoadMore?: () => void;
  loadMoreError?: boolean;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  refreshError?: boolean;
  emptyText?: string | null;
}) {
  const bookmarks = useBookmarks();
  const seen = useSeen();
  const cutoff = newCutoff();
  const open = useCallback((n: Notice) => router.push({ pathname: '/notice/detail', params: { id: keyOf(n) } }), []);

  return (
    <FlatList
      data={items}
      keyExtractor={keyOf}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      ItemSeparatorComponent={Gap}
      ListHeaderComponent={
        <View>
          <SummaryRow total={total} isPartial={isPartial} />
          {refreshError && !isRefreshing && (
            <View style={styles.more}>
              <HText variant="caption" tone="muted" accessibilityLiveRegion="polite" style={styles.moreError}>
                공지 목록을 새로고침하지 못했습니다.
              </HText>
              <HandolButton label="새로고침 다시 시도" onPress={onRefresh} variant="outlined" height={48} style={styles.moreButton} />
            </View>
          )}
        </View>
      }
      ListEmptyComponent={
        emptyText ? (
          <HText variant="caption" tone="muted" style={styles.empty}>
            {emptyText}
          </HText>
        ) : undefined
      }
      ListFooterComponent={
        onLoadMore ? (
          <MoreNoticesButton
            onPress={onLoadMore}
            isLoading={isLoadingMore}
            isRefreshing={isRefreshing}
            hasError={loadMoreError}
          />
        ) : isLoadingMore ? (
          <View style={styles.more}>
            <LoadingIndicator />
          </View>
        ) : undefined
      }
      // 스크롤할 때만 확인한다: 사용자가 스크롤하기 전엔 다음 페이지를 부르지 않는다
      onScroll={
        onEndReached
          ? ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
              if (contentSize.height - layoutMeasurement.height - contentOffset.y <= LOAD_MORE_EXTENT) onEndReached();
            }
          : undefined
      }
      scrollEventThrottle={16}
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} colors={[colors.primary]} progressBackgroundColor={colors.background} />
        ) : undefined
      }
      renderItem={({ item }) => (
        <NoticeCard
          notice={item}
          isSaved={bookmarks.some((b) => b.id === item.id)}
          isNew={isNewNotice(item, seen, cutoff)}
          onToggleSaved={() => void toggleBookmark(item)}
          onPress={() => open(item)}
        />
      )}
    />
  );
}

function MoreNoticesButton({ onPress, isLoading, isRefreshing, hasError }: {
  onPress: () => void;
  isLoading: boolean;
  isRefreshing: boolean;
  hasError: boolean;
}) {
  const label = hasError ? '이전 공지 다시 불러오기' : '이전 공지 더 보기';
  const disabled = isLoading || isRefreshing;
  return (
    <View style={styles.pagination}>
      {hasError && !isLoading && !isRefreshing && (
        <HText variant="caption" tone="muted" accessibilityLiveRegion="polite" style={styles.moreError}>
          이전 공지를 불러오지 못했습니다.
        </HText>
      )}
      <HPressable
        accessibilityRole="button"
        accessibilityLabel={isLoading ? '이전 공지 불러오는 중' : label}
        accessibilityState={{ busy: isLoading, disabled }}
        disabled={disabled}
        onPress={onPress}
        style={styles.loadMore}
      >
        <HText variant="caption" tone={disabled ? 'muted' : 'secondary'}>
          {isLoading ? '불러오는 중' : label}
        </HText>
        {isLoading ? (
          <ActivityIndicator size="small" color={colors.muted} />
        ) : (
          <MaterialIcon name="keyboardArrowDown" size={18} color={colors.muted} />
        )}
      </HPressable>
    </View>
  );
}

const Gap = () => <View style={{ height: spacing.sm }} />;

const styles = StyleSheet.create({
  content: { paddingHorizontal: metrics.pageGutter, paddingTop: spacing.md, paddingBottom: spacing.xl },
  empty: { textAlign: 'center', paddingVertical: 60 },
  more: { padding: spacing.md, alignItems: 'center' },
  moreError: { textAlign: 'center', marginBottom: spacing.sm },
  moreButton: { width: 'auto' },
  pagination: { paddingVertical: spacing.xs, alignItems: 'center' },
  loadMore: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
});
