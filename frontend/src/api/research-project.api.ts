import { apiClient } from './client.js';

export interface ResearchProject {
  id: string;
  user_id: string;
  name: string;
  description: string;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProjectNote {
  id: string;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export interface ProjectFinding {
  id: string;
  title: string;
  content: string;
  status: 'draft' | 'supported' | 'needs_review';
  created_at: string;
  updated_at: string;
  research_project_finding_sources: Array<{
    source_id: string;
    evidence_excerpt: string | null;
    research_project_sources: {
      id: string;
      title: string;
      url: string;
      canonical_url: string | null;
    };
  }>;
}

export interface ProjectSource {
  id: string;
  url: string;
  canonical_url: string | null;
  title: string;
  domain: string | null;
  source_type: string;
  evidence_excerpt: string | null;
  note: string;
  created_at: string;
}

export interface ProjectConversation {
  conversation_id: string;
  created_at: string;
  conversations: { id: string; title: string; query: string; status: string; updated_at: string };
}

export interface ProjectReport {
  id: string;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
  research_project_report_sources: Array<{
    source_id: string;
    citation_index: number;
    source_title: string;
    source_url: string;
    source_canonical_url: string | null;
    source_domain: string | null;
    source_type: string;
  }>;
}

export interface ProjectFile {
  id: string;
  project_id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  summary: string;
  key_points: string[];
  warnings: string[];
  word_count: number;
  created_at: string;
}

export interface ProjectFileAnswer {
  answer: string;
  confidence: number;
  sources: Array<{ source: string; context: string; locator?: string }>;
}

export interface ResearchProjectDetail {
  project: ResearchProject;
  conversations: ProjectConversation[];
  sources: ProjectSource[];
  notes: ProjectNote[];
  findings: ProjectFinding[];
  reports: ProjectReport[];
  files: ProjectFile[];
}

export class ResearchProjectApi {
  list(includeArchived = false): Promise<{ projects: ResearchProject[] }> {
    return apiClient.get('/projects', { includeArchived });
  }

  search(query: string, includeArchived = false): Promise<{ projects: ResearchProject[] }> {
    return apiClient.get('/projects/search', { query, includeArchived });
  }

  create(input: { name: string; description: string }): Promise<{ project: ResearchProject }> {
    return apiClient.post('/projects', input);
  }

  get(id: string): Promise<ResearchProjectDetail> {
    return apiClient.get(`/projects/${id}`);
  }

  update(
    id: string,
    input: Partial<Pick<ResearchProject, 'name' | 'description' | 'archived'>>,
  ): Promise<{ project: ResearchProject }> {
    return apiClient.patch(`/projects/${id}`, input);
  }

  delete(id: string): Promise<void> {
    return apiClient.delete(`/projects/${id}`);
  }

  async uploadFile(projectId: string, file: File): Promise<{ file: ProjectFile }> {
    return apiClient.upload(`/projects/${projectId}/files`, file);
  }

  async deleteFile(projectId: string, fileId: string): Promise<void> {
    return apiClient.delete(`/projects/${projectId}/files/${fileId}`);
  }

  async downloadFile(projectId: string, fileId: string): Promise<{ blob: Blob; filename: string }> {
    return apiClient.download(`/projects/${projectId}/files/${fileId}/download`);
  }

  askFiles(projectId: string, fileIds: string[], question: string): Promise<ProjectFileAnswer> {
    return apiClient.post(`/projects/${projectId}/files/ask`, { fileIds, question });
  }

  createNote(
    id: string,
    input: { title: string; content: string },
  ): Promise<{ note: ProjectNote }> {
    return apiClient.post(`/projects/${id}/notes`, input);
  }

  updateNote(
    id: string,
    noteId: string,
    input: { title?: string; content?: string },
  ): Promise<{ note: ProjectNote }> {
    return apiClient.patch(`/projects/${id}/notes/${noteId}`, input);
  }

  deleteNote(id: string, noteId: string): Promise<void> {
    return apiClient.delete(`/projects/${id}/notes/${noteId}`);
  }

  createFinding(
    id: string,
    input: {
      title: string;
      content: string;
      status: ProjectFinding['status'];
      sources: Array<{ sourceId: string; evidenceExcerpt?: string }>;
    },
  ): Promise<{ finding: ProjectFinding }> {
    return apiClient.post(`/projects/${id}/findings`, input);
  }

  updateFinding(
    id: string,
    findingId: string,
    input: Partial<Pick<ProjectFinding, 'title' | 'content' | 'status'>>,
  ): Promise<{ finding: ProjectFinding }> {
    return apiClient.patch(`/projects/${id}/findings/${findingId}`, input);
  }

  deleteFinding(id: string, findingId: string): Promise<void> {
    return apiClient.delete(`/projects/${id}/findings/${findingId}`);
  }

  saveSource(
    id: string,
    input: { url: string; title: string; note: string; evidenceExcerpt?: string },
  ): Promise<{ source: ProjectSource }> {
    return apiClient.post(`/projects/${id}/sources`, input);
  }

  deleteSource(id: string, sourceId: string): Promise<void> {
    return apiClient.delete(`/projects/${id}/sources/${sourceId}`);
  }

  addConversation(id: string, conversationId: string): Promise<void> {
    return apiClient.post(`/projects/${id}/conversations`, { conversationId });
  }

  removeConversation(id: string, conversationId: string): Promise<void> {
    return apiClient.delete(`/projects/${id}/conversations/${conversationId}`);
  }

  generateReport(
    id: string,
    input: { title: string; query: string },
  ): Promise<{ report: ProjectReport }> {
    return apiClient.post(`/projects/${id}/reports/generate`, input);
  }
}

export const researchProjectApi = new ResearchProjectApi();
