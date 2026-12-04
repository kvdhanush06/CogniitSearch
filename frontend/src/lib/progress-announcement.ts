import type { PipelineStage } from '@/api';

const announcements: Record<PipelineStage, string> = {
  search: 'Searching sources.',
  rank: 'Ranking results.',
  crawl: 'Reading selected sources.',
  context: 'Preparing evidence context.',
  answer: 'Generating the answer.',
  citation: 'Checking citations.',
};

export function stageAnnouncement(stage: PipelineStage | null): string {
  return stage ? announcements[stage] : '';
}
