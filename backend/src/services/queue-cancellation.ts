export function isRemovableQueuedJobState(state: string): boolean {
  return state === 'waiting' || state === 'delayed' || state === 'waiting-children';
}
