import { messageOf } from './errors.js';
import type { Backend, CheckContext, DeviceInfo, Estimate, Reason, Verdict } from './types.js';

export interface Limits {
  maxDownloadMB: number;
  maxRealTimeFactor: number;
}

/** Memory left for speech models. An unknown amount is undefined, and never fails a backend. */
export interface MemoryBudget {
  gpu?: number;
  system?: number;
}

/** A backend together with the outcome of checking it on this device. */
export interface Candidate<B extends Backend = Backend> {
  backend: B;
  verdict: Verdict;
  /** The user chose to ignore a failed estimate. */
  overridden: boolean;
}

/** Only failed estimates can be overridden. A missing feature or language cannot. */
export function isOverridable(reason: Reason): boolean {
  return (
    reason.code === 'too-large' || reason.code === 'not-enough-memory' || reason.code === 'too-slow'
  );
}

export function isUsable(candidate: Candidate): boolean {
  const { verdict, overridden } = candidate;
  return verdict.status === 'available' || (overridden && isOverridable(verdict.reason));
}

/**
 * What is left after the app's reserve. Browsers do not reveal GPU memory, so without a figure
 * from the user this guesses half of the system memory, which suits shared-memory laptops.
 */
export function memoryBudget(
  device: DeviceInfo,
  settings: { gpuMemoryMB?: number | undefined; reserveGpuMemoryMB: number },
): MemoryBudget {
  const system = device.systemMemoryMB;
  const gpu = settings.gpuMemoryMB ?? (system === undefined ? undefined : system / 2);
  return {
    ...(gpu === undefined ? {} : { gpu: Math.max(0, gpu - settings.reserveGpuMemoryMB) }),
    ...(system === undefined ? {} : { system }),
  };
}

/** Takes a chosen model's memory off the budget, so that the next one is checked against the rest. */
export function deduct(budget: MemoryBudget, estimate: Estimate | undefined): MemoryBudget {
  const available = estimate && budget[estimate.memoryPool];
  if (available === undefined) return budget;
  return { ...budget, [estimate!.memoryPool]: Math.max(0, available - estimate!.memoryMB) };
}

/** Checks every backend, in the order given. The first usable candidate is the one to pick. */
export function checkBackends<B extends Backend>(
  backends: readonly B[],
  context: CheckContext,
  options: {
    limits: Limits;
    budget: MemoryBudget;
    overrides: readonly string[];
    /** What the user chose for each backend's own options, by backend id. */
    saved?: Readonly<Record<string, CheckContext['options']>>;
  },
): Promise<Candidate<B>[]> {
  return Promise.all(
    backends.map(async (backend) => ({
      backend,
      verdict: applyLimits(
        await safeCheck(backend, { ...context, options: options.saved?.[backend.id] ?? {} }),
        options.limits,
        options.budget,
      ),
      overridden: options.overrides.includes(backend.id),
    })),
  );
}

async function safeCheck(backend: Backend, context: CheckContext): Promise<Verdict> {
  try {
    return await backend.check(context);
  } catch (error) {
    return { status: 'unavailable', reason: { code: 'failed', message: messageOf(error) } };
  }
}

function applyLimits(verdict: Verdict, limits: Limits, budget: MemoryBudget): Verdict {
  if (verdict.status === 'unavailable' || !verdict.estimate) return verdict;
  const { estimate } = verdict;
  const reason = failedLimit(estimate, verdict.needsDownload ?? false, limits, budget);
  return reason ? { ...verdict, status: 'unavailable', reason } : verdict;
}

function failedLimit(
  { downloadMB, memoryMB, memoryPool, realTimeFactor }: Estimate,
  needsDownload: boolean,
  limits: Limits,
  budget: MemoryBudget,
): Reason | undefined {
  if (needsDownload && downloadMB > limits.maxDownloadMB) {
    return { code: 'too-large', downloadMB, limitMB: limits.maxDownloadMB };
  }
  const availableMB = budget[memoryPool];
  if (availableMB !== undefined && memoryMB > availableMB) {
    return { code: 'not-enough-memory', memoryMB, availableMB };
  }
  if (realTimeFactor > limits.maxRealTimeFactor) {
    return { code: 'too-slow', realTimeFactor, limit: limits.maxRealTimeFactor };
  }
  return undefined;
}
