/**
 * The sensor stream is shared by monitoring, the training recorder and the
 * sensor debug screen. One of them finishing must not cut off the others.
 */
const mockAccelRemove = jest.fn();

jest.mock('expo-sensors', () => ({
  Accelerometer: {
    isAvailableAsync: jest.fn(async () => true),
    setUpdateInterval: jest.fn(),
    addListener: jest.fn(() => ({ remove: mockAccelRemove })),
  },
  Gyroscope: {
    isAvailableAsync: jest.fn(async () => true),
    setUpdateInterval: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

import { sensorMonitor } from '@/features/sensors/sensorService';

beforeEach(() => {
  mockAccelRemove.mockClear();
});

it('keeps sampling for monitoring after the training recorder stops', async () => {
  await sensorMonitor.start('monitoringService');
  await sensorMonitor.start('training');

  sensorMonitor.stop('training');
  expect(sensorMonitor.isRunning).toBe(true);
  expect(mockAccelRemove).not.toHaveBeenCalled();

  sensorMonitor.stop('monitoringService');
  expect(sensorMonitor.isRunning).toBe(false);
  expect(mockAccelRemove).toHaveBeenCalledTimes(1);
});

it('ignores a stop from an owner that never started', async () => {
  await sensorMonitor.start('monitoringService');
  sensorMonitor.stop('training');
  expect(sensorMonitor.isRunning).toBe(true);
  sensorMonitor.stop('monitoringService');
  expect(sensorMonitor.isRunning).toBe(false);
});
