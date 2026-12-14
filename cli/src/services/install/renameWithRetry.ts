import fs from 'fs-extra';

const RETRYABLE_RENAME_CODES: Record<string, true> = {
  EPERM: true,
  EBUSY: true,
  EACCES: true,
};

/**
 * Renames with bounded retries for the transient Windows sharing errors that
 * EPERM/EBUSY/EACCES represent; any other code fails on the first attempt.
 */
export async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await fs.rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (!RETRYABLE_RENAME_CODES[code] || attempt >= 4) throw error;
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 10 * (attempt + 1));
      });
    }
  }
}
