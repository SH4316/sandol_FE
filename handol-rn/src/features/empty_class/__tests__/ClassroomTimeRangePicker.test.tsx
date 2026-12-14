import type { ReactElement } from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { clock } from '@/core/utils/koreaTime';
import { ClassroomTimeRangePicker } from '../components/ClassroomTimeRangePicker';
import { THUMB_RADIUS } from '../components/RangeSlider';
import { ticksFor, timeLabel } from '../query';
import { classroomQueryActions, useClassroomQuery } from '../queryStore';

const mockPan = {
  runOnJS: jest.fn().mockReturnThis(),
  activeOffsetX: jest.fn().mockReturnThis(),
  failOffsetY: jest.fn().mockReturnThis(),
  onStart: jest.fn().mockReturnThis(),
  onUpdate: jest.fn().mockReturnThis(),
  onFinalize: jest.fn().mockReturnThis(),
};
const mockTap = {
  runOnJS: jest.fn().mockReturnThis(),
  onEnd: jest.fn().mockReturnThis(),
};

jest.mock('react-native-gesture-handler', () => ({
  Gesture: { Pan: () => mockPan, Tap: () => mockTap, Race: jest.fn() },
  GestureDetector: ({ children }: { children: ReactElement<{ testID: string }> }) => (
    jest.requireActual('react').cloneElement(children, { testID: 'time-range-track' })
  ),
}));
jest.mock('@/core/haptics', () => ({ hapticSelection: jest.fn() }));
jest.mock('@/design-system', () => ({
  ...jest.requireActual('@/design-system/tokens'),
  ...jest.requireActual('@/design-system/components/HText'),
  ...jest.requireActual('@/design-system/components/Pressable'),
  ...jest.requireActual('@/design-system/components/HandolChip'),
}));

const startLabel = '조회 시작 시간';
const endLabel = '조회 종료 시간';
const adjust = (name: string, actionName: string) => (
  fireEvent(screen.getByRole('adjustable', { name }), 'accessibilityAction', { nativeEvent: { actionName } })
);

function CommittedTimeRange() {
  return <Text>{timeLabel(useClassroomQuery())}</Text>;
}

async function renderPicker() {
  const onPreview = jest.fn();
  await render(<><ClassroomTimeRangePicker onPreview={onPreview} /><CommittedTimeRange /></>);
  return onPreview;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(clock, 'now').mockReturnValue(Date.parse('2026-12-02T00:00:00Z'));
  classroomQueryActions.resetToNow();
  classroomQueryActions.setRange(570, 680);
});

afterEach(() => jest.restoreAllMocks());

it('announces each thumb and commits adjustments to the shared query one tick at a time', async () => {
  const onPreview = await renderPicker();
  expect(screen.getAllByRole('adjustable')).toHaveLength(2);

  const start = screen.getByRole('adjustable', { name: startLabel, value: { text: '09시 30분' } });
  expect(start.props.accessibilityActions.map(({ name }: { name: string }) => name)).toEqual(['increment', 'decrement']);
  expect(screen.getByRole('adjustable', { name: endLabel, value: { text: '11시 20분' } })).toBeOnTheScreen();

  await adjust(startLabel, 'increment');
  expect(screen.getByRole('adjustable', { name: startLabel, value: { text: '10시 20분' } })).toBeOnTheScreen();
  expect(screen.getByText('10:20 ~ 11:20')).toBeOnTheScreen();
  await adjust(endLabel, 'decrement');
  expect(screen.getByRole('adjustable', { name: endLabel, value: { text: '10시 30분' } })).toBeOnTheScreen();
  expect(screen.getByText('10:20 ~ 10:30')).toBeOnTheScreen();
  expect(onPreview.mock.calls).toEqual([[null], [null]]);

  await adjust(startLabel, 'increment');
  await adjust(endLabel, 'decrement');
  expect(screen.getByText('10:20 ~ 10:30')).toBeOnTheScreen();
  expect(onPreview).toHaveBeenCalledTimes(2);

  await adjust(startLabel, 'decrement');
  await adjust(endLabel, 'increment');
  expect(screen.getByText('09:30 ~ 11:20')).toBeOnTheScreen();
});

it('keeps accessibility adjustments inside the available time axis', async () => {
  classroomQueryActions.setRange(540, 1350);
  const onPreview = await renderPicker();
  await adjust(startLabel, 'decrement');
  await adjust(endLabel, 'increment');
  expect(screen.getByText('09:00 ~ 22:30')).toBeOnTheScreen();
  expect(onPreview).not.toHaveBeenCalled();
});

it('previews a touch drag until it ends and still commits a track tap', async () => {
  const onPreview = await renderPicker();
  const width = THUMB_RADIUS * 2 + (ticksFor(540).length - 1) * 10;
  await fireEvent(screen.getByTestId('time-range-track'), 'layout', { nativeEvent: { layout: { width } } });

  await act(() => { mockPan.onStart.mock.lastCall![0]({ x: THUMB_RADIUS + 20, translationX: 10 }); });
  expect(onPreview).toHaveBeenLastCalledWith(expect.objectContaining({ startMinutes: 620, endMinutes: 680 }));
  expect(screen.getByText('09:30 ~ 11:20')).toBeOnTheScreen();
  await act(() => { mockPan.onFinalize.mock.lastCall![0](); });
  expect(onPreview).toHaveBeenLastCalledWith(null);
  expect(screen.getByText('10:20 ~ 11:20')).toBeOnTheScreen();

  await act(() => { mockTap.onEnd.mock.lastCall![0]({ x: THUMB_RADIUS + 50 }, true); });
  expect(screen.getByText('10:20 ~ 11:30')).toBeOnTheScreen();
});
