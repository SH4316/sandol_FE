import { fireEvent, render, screen } from '@testing-library/react-native';
import { refreshAsync } from 'expo-auth-session';
import { Text } from 'react-native';
import { AuthProvider, useAuth } from '@/core/auth/AuthProvider';
import type { AuthSession } from '@/core/auth/session';
import { TokenStorage } from '@/core/auth/tokenStorage';
import { env } from '@/core/env';
import { keepAll } from '@/core/utils/keepAll';
import { getToast, hideToast } from '@/design-system/components/toast';
import WithdrawConfirmScreen from '../screens/WithdrawConfirmScreen';

jest.mock('expo-auth-session', () => ({ refreshAsync: jest.fn() }));
jest.mock('expo-web-browser', () => ({}));
jest.mock('react-native-reanimated', () => {
  const { Easing, View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: { View, createAnimatedComponent: (component: unknown) => component },
    Easing,
    useAnimatedStyle: () => ({}),
    useSharedValue: (value: number) => ({ value }),
    withTiming: (value: number) => value,
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('lottie-react-native', () => 'LottieView');

const mockReset = jest.fn();

jest.mock('@/core/auth/tokenStorage', () => {
  const { TokenStorage } = jest.requireActual('@/core/auth/tokenStorage');
  const storage = new TokenStorage();
  return { TokenStorage: jest.fn(() => storage) };
});
jest.mock('expo-router', () => ({
  useNavigationContainerRef: () => ({
    getRootState: () => ({ index: 0, routeNames: ['user', 'login'], routes: [{ key: 'user', name: 'user' }] }),
    reset: mockReset,
  }),
}));

const DELETE_LABEL = '회원 탈퇴하기';
const RELOGIN_TOAST = '다시 로그인한 뒤 마이페이지에서 회원 탈퇴를 진행해 주세요.';
const SUCCESS_TOAST = '회원 탈퇴가 완료되었습니다';
const validSession: AuthSession = { accessToken: 'valid-token' };
const expiredSession: AuthSession = { accessToken: 'expired-token', accessTokenExpiresAt: 1, refreshToken: 'refresh-token' };

const storage = new TokenStorage();
let fetchMock: jest.SpiedFunction<typeof fetch>;

function SessionStatus() {
  return <Text>{useAuth().status}</Text>;
}

async function openWithdrawal(session?: AuthSession) {
  if (session) await storage.save(session);
  await render(
    <AuthProvider>
      <SessionStatus />
      <WithdrawConfirmScreen />
    </AuthProvider>,
  );
  expect(screen.getByRole('button', { name: DELETE_LABEL })).toBeDisabled();
  await fireEvent.press(screen.getByRole('checkbox'));
}

beforeEach(async () => {
  await storage.clear();
  await storage.writeForceLogin(false);
  mockReset.mockClear();
  jest.mocked(refreshAsync).mockReset();
  fetchMock = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network request'));
});

afterEach(() => {
  fetchMock.mockRestore();
  const toast = getToast();
  if (toast) hideToast(toast.id);
});

test.each([['missing', undefined], ['expired', expiredSession]] as const)(
  'asks the user to sign in again without deleting when the session is %s',
  async (_, session) => {
    jest.mocked(refreshAsync).mockRejectedValue({ code: 'invalid_grant' });
    await openWithdrawal(session);
    await fireEvent.press(screen.getByRole('button', { name: DELETE_LABEL }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(getToast()?.message).toBe(RELOGIN_TOAST);
    expect(screen.getByText('signedOut')).toBeTruthy();
    expect(mockReset).toHaveBeenCalledWith(expect.objectContaining({ routes: [expect.objectContaining({ name: 'login' })] }));
    expect(await storage.readForceLogin()).toBe(true);
  },
);

test('prompts reauthentication when Keycloak rejects the access token', async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
  await openWithdrawal(validSession);
  await fireEvent.press(screen.getByRole('button', { name: DELETE_LABEL }));

  expect(getToast()?.message).toBe(RELOGIN_TOAST);
  expect(screen.getByText('signedOut')).toBeTruthy();
  expect(await storage.read()).toBeNull();
  expect(await storage.readForceLogin()).toBe(true);
});

test('confirms withdrawal after Keycloak accepts the authenticated DELETE', async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  await openWithdrawal(validSession);
  await fireEvent.press(screen.getByRole('button', { name: DELETE_LABEL }));

  expect(fetchMock).toHaveBeenCalledWith(`${env.authIssuer}/account`, {
    method: 'DELETE', headers: { Authorization: 'Bearer valid-token' },
  });
  expect(getToast()?.message).toBe(SUCCESS_TOAST);
  expect(screen.getByText('signedOut')).toBeTruthy();
  expect(mockReset).toHaveBeenCalledWith(expect.objectContaining({ routes: [expect.objectContaining({ name: 'login' })] }));
  expect(await storage.read()).toBeNull();
});

test.each([['refresh outage', expiredSession], ['DELETE failure', validSession]] as const)(
  'keeps the session and displays the retry dialog after a %s',
  async (_, session) => {
    jest.mocked(refreshAsync).mockRejectedValue(new Error('Temporarily offline'));
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    await openWithdrawal(session);
    await fireEvent.press(screen.getByRole('button', { name: DELETE_LABEL }));

    expect(screen.getByText(keepAll('탈퇴 실패'))).toBeTruthy();
    expect(getToast()).toBeNull();
    expect(mockReset).not.toHaveBeenCalled();
    expect(await storage.read()).toEqual(session);
    expect(await storage.readForceLogin()).toBe(false);
  },
);
