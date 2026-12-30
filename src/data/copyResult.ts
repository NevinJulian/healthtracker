export interface CopyResult {
  copied: number;
  skipped: number;
  archived?: number;
}

export function copyResultMessage({ copied, skipped, archived = 0 }: CopyResult): { title: string; message: string } {
  const parts: string[] = [];
  if (copied > 0) {
    parts.push(`Copied ${copied} ${copied === 1 ? 'meal' : 'meals'}.`);
    if (skipped > 0) parts.push(`Skipped ${skipped} already planned.`);
  } else if (skipped > 0) {
    parts.push(
      skipped === 1
        ? 'Nothing copied: that slot is already planned.'
        : `Nothing copied: ${archived > 0 ? '' : 'all '}${skipped} slots are already planned.`,
    );
  }
  if (archived > 0) {
    parts.push(
      archived === 1
        ? '1 meal skipped because its recipe is archived.'
        : `${archived} meals skipped because their recipe is archived.`,
    );
  }
  return {
    title: copied > 0 ? 'Copied' : 'Nothing copied',
    message: parts.join(' ') || 'Nothing to copy.',
  };
}
