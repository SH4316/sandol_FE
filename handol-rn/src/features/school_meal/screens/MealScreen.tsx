import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { AppTopBar, ErrorRetryView, GradientBackground, HText, LoadingIndicator, colors, metrics, spacing } from '@/design-system';
import { MealCards } from '../components/MealCards';
import { DateStrip, MealTabs } from '../components/MealPickers';
import { useMeals, useRestaurants } from '../hooks';
import { buildRestaurantMenus, currentMinutes, defaultMeal, mealTabsFor, nowMealType, todayIso, weekDays, type MealType } from '../model';

/**
 * 학식 탭 (Figma 학식-2): 요일 스트립(이번 주 월~일) → 끼니 탭 →
 * 그 끼니를 내는 식당 카드.
 */
export default function MealScreen() {
  // 화면을 만들 때 한 번만 정한다 (restaurant_detail_page.dart late final _today). 자정을 넘겨도 고른 날이 바뀌지 않는다.
  const [today] = useState(todayIso);
  const [day, setDay] = useState(today);
  /** 사용자가 끼니 탭을 직접 고른 값. null 이면 기본 끼니 규칙을 따른다. */
  const [picked, setPicked] = useState<MealType | null>(null);
  const restaurants = useRestaurants();
  const meals = useMeals(day);
  const client = useQueryClient();

  const isToday = day === today;
  const menus = restaurants.data && meals.data ? buildRestaurantMenus(restaurants.data, meals.data) : null;
  const types = mealTabsFor(menus);
  const visiblePick = picked && types.includes(picked) ? picked : null;
  if (menus && visiblePick !== picked) setPicked(visiblePick);
  const nowMinutes = currentMinutes();
  const mealType = visiblePick ?? defaultMeal({ isToday, menus, nowMinutes });

  return (
    <GradientBackground>
      <AppTopBar
        title="학식"
        titleNode={<HText variant="title">학식</HText>}
        onBack={() => router.navigate('/home')}
        backgroundColor={colors.transparent}
        horizontalPadding={metrics.pageGutter - 10}
      />
      <ScrollView contentContainerStyle={styles.content}>
        <DateStrip
          days={weekDays()}
          selected={day}
          onSelect={(d) => {
            setDay(d);
            setPicked(null); // 날짜를 바꾸면 기본 끼니 규칙을 다시 적용
          }}
        />
        <View style={styles.gap18} />
        <MealTabs types={types} selected={mealType} nowType={isToday ? nowMealType(nowMinutes) : null} onSelect={setPicked} />
        <View style={styles.gap24} />
        {restaurants.isPending ? (
          <View style={styles.loading}>
            <LoadingIndicator />
          </View>
        ) : restaurants.isError ? (
          <ErrorRetryView
            title="식당 정보를 불러올 수 없습니다."
            onRetry={() => void client.invalidateQueries({ queryKey: ['school_meal', 'restaurants'] })}
          />
        ) : meals.isPending ? (
          <View style={styles.mealsLoading}>
            <LoadingIndicator />
          </View>
        ) : meals.isError ? (
          <ErrorRetryView
            title="식단 정보를 불러올 수 없습니다."
            onRetry={() => void client.invalidateQueries({ queryKey: ['school_meal', 'meals', day] })}
          />
        ) : menus && <MealCards menus={menus} mealType={mealType} />}
      </ScrollView>
    </GradientBackground>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: metrics.pageGutter, paddingTop: 12, paddingBottom: spacing.xl },
  gap18: { height: 18 },
  gap24: { height: 24 },
  loading: { paddingTop: 60, alignItems: 'center' },
  mealsLoading: { paddingVertical: 40, alignItems: 'center' },
});
