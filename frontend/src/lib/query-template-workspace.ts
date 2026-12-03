import type { QueryTemplate, QueryTemplateInput } from '@/api/query-template.api';

export function visibleQueryTemplates(
  templates: QueryTemplate[],
  projectId?: string,
): QueryTemplate[] {
  return templates.filter(
    (template) => template.project_id === null || template.project_id === (projectId ?? null),
  );
}

type EditableTemplateInput = QueryTemplateInput & { id?: string; user_id?: string };

export function buildQueryTemplatePayload(
  input: EditableTemplateInput,
  includeScope: true,
): QueryTemplateInput;
export function buildQueryTemplatePayload(
  input: EditableTemplateInput,
  includeScope?: false,
): Omit<QueryTemplateInput, 'projectId'>;
export function buildQueryTemplatePayload(
  input: EditableTemplateInput,
  includeScope = false,
): QueryTemplateInput | Omit<QueryTemplateInput, 'projectId'> {
  return {
    name: input.name.trim(),
    query: input.query.trim(),
    ...(includeScope && input.projectId ? { projectId: input.projectId } : {}),
    searchOptions: input.searchOptions,
  };
}
