export function shouldStartWorkersInApi(useBullMq: boolean, runWorkersInApi: boolean): boolean {
  return useBullMq && runWorkersInApi;
}
