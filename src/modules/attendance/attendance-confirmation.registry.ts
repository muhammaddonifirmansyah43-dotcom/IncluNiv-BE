const activeConfirmations = new Map<number, number>();

export function beginAttendanceConfirmation(assignmentId: number): void {
  const currentCount = activeConfirmations.get(assignmentId) ?? 0;
  activeConfirmations.set(assignmentId, currentCount + 1);
}

export function endAttendanceConfirmation(assignmentId: number): void {
  const currentCount = activeConfirmations.get(assignmentId) ?? 0;

  if (currentCount <= 1) {
    activeConfirmations.delete(assignmentId);
    return;
  }

  activeConfirmations.set(assignmentId, currentCount - 1);
}

export function isAttendanceConfirmationActive(
  assignmentId: number
): boolean {
  return activeConfirmations.has(assignmentId);
}
