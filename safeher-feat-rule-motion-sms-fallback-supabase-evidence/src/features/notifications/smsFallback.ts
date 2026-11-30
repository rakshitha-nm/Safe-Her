import { describeSmsFailure } from '@/features/notifications/smsErrors';

/**
 * Delivery with a fallback across every SIM.
 *
 * Pure apart from the `send` it is given, so the whole retry policy is testable
 * without a phone.
 *
 * Order:
 *   1. Everyone is sent to with Android's default SIM.
 *   2. Each contact that failed for a SIM-related reason (a modem error, a
 *      generic failure, …) is retried on each SIM in turn until one works.
 *
 * Contacts are retried individually, not only when everybody failed: one
 * contact's message hitting a modem error must not leave them unreached while
 * the others got through. Failures a SIM cannot fix — a malformed number, a
 * missing permission — are not retried.
 */

export interface FallbackSim {
  id: number;
  displayName: string;
}

export interface FallbackResult {
  sentContactIds: string[];
  /** The reason is the most recent attempt's. */
  failed: { contactId: string; reason: string }[];
  /** contactId -> SIM id, for contacts reached only by an explicit-SIM retry. */
  sentViaSim: Record<string, number>;
}

export type SendFn = (contactId: string, simId?: number) => Promise<void>;

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function sendWithSimFallback(
  contactIds: string[],
  send: SendFn,
  listSims: () => Promise<FallbackSim[]>,
  onFailure?: (contactId: string, reason: string, sim: FallbackSim | null) => void
): Promise<FallbackResult> {
  const result: FallbackResult = { sentContactIds: [], failed: [], sentViaSim: {} };
  let retryable: { contactId: string; reason: string }[] = [];

  for (const contactId of contactIds) {
    try {
      await send(contactId);
      result.sentContactIds.push(contactId);
    } catch (error) {
      const reason = reasonOf(error);
      onFailure?.(contactId, reason, null);
      if (describeSmsFailure(reason).retryWithSim) retryable.push({ contactId, reason });
      else result.failed.push({ contactId, reason });
    }
  }

  // Only ask for the SIM list when something needs it: enumeration needs
  // READ_PHONE_STATE and is pointless on a fully successful send.
  if (retryable.length > 0) {
    const sims = await listSims();
    for (const sim of sims) {
      if (retryable.length === 0) break;
      const still: typeof retryable = [];
      for (const pending of retryable) {
        try {
          await send(pending.contactId, sim.id);
          result.sentContactIds.push(pending.contactId);
          result.sentViaSim[pending.contactId] = sim.id;
        } catch (error) {
          const reason = reasonOf(error);
          onFailure?.(pending.contactId, reason, sim);
          if (describeSmsFailure(reason).retryWithSim) still.push({ contactId: pending.contactId, reason });
          else result.failed.push({ contactId: pending.contactId, reason });
        }
      }
      retryable = still;
    }
  }

  result.failed.push(...retryable);
  return result;
}
