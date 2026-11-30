import AsyncStorage from '@react-native-async-storage/async-storage';

import type { MachineState } from '@/features/emergency/machine';
import { INITIAL_STATE } from '@/features/emergency/machine';
import { hasVerificationExpired, isRestorable } from '@/features/emergency/restorePolicy';
import { logger } from '@/utils/logger';

const SCOPE = 'persistedState';
const KEY = 'safeher.emergencyState.v1';

/**
 * Survives the app being reloaded, killed, or reopened from a notification.
 *
 * SQLite already holds confirmed emergency *events*. What it cannot hold is the
 * in-flight machine state — specifically a VERIFYING countdown, which exists
 * only in memory. If the process dies mid-countdown, the alert that should have
 * fired simply never does, and the user is never told. Persisting the machine
 * closes that hole.
 *
 * AsyncStorage rather than SQLite because this is written on every phase change
 * and must be readable before the database has opened.
 */

interface PersistedShape {
  version: 1;
  savedAt: number;
  machine: MachineState;
  activeEventId: string | null;
}

export async function saveMachineState(machine: MachineState): Promise<void> {
  try {
    if (!isRestorable(machine.phase)) {
      await AsyncStorage.removeItem(KEY);
      return;
    }
    const payload: PersistedShape = {
      version: 1,
      savedAt: Date.now(),
      machine,
      activeEventId: machine.activeEventId,
    };
    await AsyncStorage.setItem(KEY, JSON.stringify(payload));
  } catch (error) {
    // Never fatal: losing persistence must not break a live emergency.
    logger.warn(SCOPE, 'Could not persist emergency state', error);
  }
}

export async function clearMachineState(): Promise<void> {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch (error) {
    logger.debug(SCOPE, 'Could not clear emergency state', error);
  }
}

/**
 * Reads back a persisted machine.
 *
 * A VERIFYING state whose deadline has already passed is **not** restored as a
 * countdown — the app was not running to honour it, and silently resuming a
 * countdown that expired ten minutes ago would either fire a stale emergency or
 * show a nonsensical negative timer. It is surfaced as expired so the caller can
 * decide, which is the honest handling of time that passed while dead.
 */
export async function loadMachineState(): Promise<
  { machine: MachineState; verificationExpired: boolean } | null
> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as PersistedShape;
    if (parsed.version !== 1 || !parsed.machine) {
      await clearMachineState();
      return null;
    }

    const machine = { ...INITIAL_STATE, ...parsed.machine };
    if (!isRestorable(machine.phase)) {
      await clearMachineState();
      return null;
    }

    const verificationExpired = hasVerificationExpired(machine, Date.now());

    logger.info(SCOPE, `Restored ${machine.phase}${verificationExpired ? ' (expired)' : ''}`);
    return { machine, verificationExpired };
  } catch (error) {
    logger.warn(SCOPE, 'Could not read persisted emergency state; discarding', error);
    await clearMachineState();
    return null;
  }
}
