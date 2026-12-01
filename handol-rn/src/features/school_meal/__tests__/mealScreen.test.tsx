import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { keepAll } from '@/core/utils/keepAll';
import { clock } from '@/core/utils/koreaTime';
import { fetchMeals, fetchRestaurants } from '../api';
import type { Meal, Restaurant } from '../model';
import MealScreen from '../screens/MealScreen';

jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native-reanimated', () => {
  const { Easing } = jest.requireActual<typeof import('react-native')>('react-native');
  return { Easing, default: { createAnimatedComponent: (component: unknown) => component }, __esModule: true };
});
jest.mock('lottie-react-native', () => 'LottieView');
jest.mock('../api', () => ({ fetchMeals: jest.fn(), fetchRestaurants: jest.fn() }));

const TODAY = '2026-12-02';
const restaurant: Restaurant = {
  id: 1, name: 'TIP 가가식당', price: 7000, building: null, imageUrl: null,
  breakfastTime: null, brunchTime: { start: '10:00', end: '12:00' }, lunchTime: null, dinnerTime: null,
};
const brunch: Meal = { id: 1, mealType: 'brunch', menu: ['토스트'], restaurantId: 1, imageUrl: null };
const lunch: Meal = { id: 2, mealType: 'lunch', menu: ['김치찌개'], restaurantId: 1, imageUrl: null };

let client: QueryClient;

beforeEach(() => {
  jest.spyOn(clock, 'now').mockReturnValue(Date.UTC(2026, 11, 2, 3)); // KST 12:00
  jest.mocked(fetchRestaurants).mockResolvedValue([restaurant]);
  jest.mocked(fetchMeals).mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

async function openMealScreen() {
  await render(<QueryClientProvider client={client}><MealScreen /></QueryClientProvider>);
}

test('adds the brunch tab after loading and displays the selected date’s menu', async () => {
  let resolveMeals: (meals: Meal[]) => void = () => undefined;
  jest.mocked(fetchMeals).mockImplementationOnce(() => new Promise((resolve) => { resolveMeals = resolve; }));
  jest.mocked(fetchMeals).mockResolvedValue([lunch]);
  await openMealScreen();

  expect(screen.getByRole('progressbar')).toBeVisible();
  expect(screen.queryByRole('button', { name: '브런치' })).toBeNull();
  expect(screen.getByRole('button', { name: '점심 • NOW' })).toBeSelected();

  await act(() => resolveMeals([brunch]));
  expect(await screen.findByRole('button', { name: '브런치' })).toBeSelected();
  expect(screen.getByText(keepAll('토스트'))).toBeVisible();

  await fireEvent.press(screen.getByRole('button', { name: /12\/3/ }));
  expect(await screen.findByText(keepAll('김치찌개'))).toBeVisible();
  expect(screen.queryByRole('button', { name: '브런치' })).toBeNull();
  expect(screen.getByRole('button', { name: '점심' })).toBeSelected();
  expect(fetchMeals).toHaveBeenCalledWith('2026-12-03');
});

test('keeps a manually picked brunch while it is served and resets it when it disappears', async () => {
  jest.mocked(fetchMeals).mockResolvedValue([brunch, lunch]);
  await openMealScreen();
  await fireEvent.press(await screen.findByRole('button', { name: '브런치' }));
  expect(screen.getByText(keepAll('토스트'))).toBeVisible();

  const key = ['school_meal', 'meals', TODAY];
  await act(() => { client.setQueryData(key, [{ ...brunch, menu: ['샌드위치'] }, lunch]); });
  expect(await screen.findByText(keepAll('샌드위치'))).toBeVisible();
  expect(screen.getByRole('button', { name: '브런치' })).toBeSelected();

  await act(() => { client.setQueryData(key, [lunch]); });
  expect(await screen.findByText(keepAll('김치찌개'))).toBeVisible();
  expect(screen.queryByRole('button', { name: '브런치' })).toBeNull();
  expect(screen.getByRole('button', { name: '점심 • NOW' })).toBeSelected();

  await act(() => { client.setQueryData(key, [brunch, lunch]); });
  await waitFor(() => expect(screen.getByRole('button', { name: '브런치' })).not.toBeSelected());
  expect(screen.getByRole('button', { name: '점심 • NOW' })).toBeSelected();
});
