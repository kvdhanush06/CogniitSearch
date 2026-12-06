import { supabaseAdmin } from '../db/client.js';

export interface ResearchProject {
  id: string;
  user_id: string;
  name: string;
  description: string;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface ResearchProjectFinding {
  id: string;
  project_id: string;
  user_id: string;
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

export interface ResearchProjectSource {
  id: string;
  project_id: string;
  user_id: string;
  url: string;
  canonical_url: string | null;
  title: string;
  domain: string | null;
  source_type: string;
  evidence_excerpt: string | null;
  note: string;
  created_at: string;
}

export interface ResearchProjectConversation {
  conversation_id: string;
  created_at: string;
  conversations: {
    id: string;
    title: string;
    query: string;
    status: string;
    archived: boolean;
    updated_at: string;
  };
}

export interface ResearchProjectNote {
  id: string;
  project_id: string;
  user_id: string;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export interface ResearchProjectReportSource {
  source_id: string;
  citation_index: number;
  source_title: string;
  source_url: string;
  source_canonical_url: string | null;
  source_domain: string | null;
  source_type: string;
}

export interface ResearchProjectReportRecord {
  id: string;
  project_id: string;
  user_id: string;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export interface ResearchProjectReport extends ResearchProjectReportRecord {
  research_project_report_sources: ResearchProjectReportSource[];
}

export class ResearchProjectRepository {
  async listFindings(userId: string, projectId: string): Promise<ResearchProjectFinding[]> {
    const { data, error } = await supabaseAdmin
      .from('research_project_findings')
      .select(
        '*, research_project_finding_sources(source_id, evidence_excerpt, research_project_sources(id, title, url, canonical_url))',
      )
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .order('updated_at', { ascending: false });
    if (error) throw new Error(`ResearchProjectRepository.listFindings failed: ${error.message}`);
    return (data as ResearchProjectFinding[]) ?? [];
  }

  async createFinding(
    userId: string,
    projectId: string,
    input: {
      title: string;
      content: string;
      status: ResearchProjectFinding['status'];
      sources: Array<{ sourceId: string; evidenceExcerpt?: string }>;
    },
  ): Promise<ResearchProjectFinding | null> {
    const { data: id, error } = await supabaseAdmin.rpc('save_research_project_finding', {
      p_user_id: userId,
      p_project_id: projectId,
      p_title: input.title,
      p_content: input.content,
      p_status: input.status,
      p_sources: input.sources.map((source) => ({
        source_id: source.sourceId,
        evidence_excerpt: source.evidenceExcerpt ?? null,
      })),
    });
    if (error) throw new Error(`ResearchProjectRepository.createFinding failed: ${error.message}`);
    if (typeof id !== 'string') return null;
    const { data, error: findingError } = await supabaseAdmin
      .from('research_project_findings')
      .select(
        '*, research_project_finding_sources(source_id, evidence_excerpt, research_project_sources(id, title, url, canonical_url))',
      )
      .eq('id', id)
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .single();
    if (findingError)
      throw new Error(
        `ResearchProjectRepository.createFinding readback failed: ${findingError.message}`,
      );
    return data as ResearchProjectFinding;
  }

  async updateFinding(
    userId: string,
    projectId: string,
    findingId: string,
    input: Partial<Pick<ResearchProjectFinding, 'title' | 'content' | 'status'>>,
  ): Promise<ResearchProjectFinding | null> {
    const { data, error } = await supabaseAdmin
      .from('research_project_findings')
      .update(input)
      .eq('id', findingId)
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .select(
        '*, research_project_finding_sources(source_id, evidence_excerpt, research_project_sources(id, title, url, canonical_url))',
      )
      .maybeSingle();
    if (error) throw new Error(`ResearchProjectRepository.updateFinding failed: ${error.message}`);
    return data as ResearchProjectFinding | null;
  }

  async deleteFinding(userId: string, projectId: string, findingId: string): Promise<boolean> {
    const { error, count } = await supabaseAdmin
      .from('research_project_findings')
      .delete({ count: 'exact' })
      .eq('id', findingId)
      .eq('project_id', projectId)
      .eq('user_id', userId);
    if (error) throw new Error(`ResearchProjectRepository.deleteFinding failed: ${error.message}`);
    return (count ?? 0) > 0;
  }

  async list(userId: string, includeArchived = false): Promise<ResearchProject[]> {
    let query = supabaseAdmin.from('research_projects').select('*').eq('user_id', userId);
    if (!includeArchived) query = query.eq('archived', false);
    const { data, error } = await query.order('updated_at', { ascending: false }).limit(100);
    if (error) throw new Error(`ResearchProjectRepository.list failed: ${error.message}`);
    return (data as ResearchProject[]) ?? [];
  }

  async search(userId: string, text: string, includeArchived = false): Promise<ResearchProject[]> {
    let query = supabaseAdmin.from('research_projects').select('*').eq('user_id', userId);
    if (!includeArchived) query = query.eq('archived', false);
    const escaped = text.replace(/[\\%_]/g, (character) => `\\${character}`);
    const { data, error } = await query
      .ilike('name', `%${escaped}%`)
      .order('updated_at', { ascending: false })
      .limit(100);
    if (error) throw new Error(`ResearchProjectRepository.search failed: ${error.message}`);
    return (data as ResearchProject[]) ?? [];
  }

  async get(userId: string, id: string): Promise<ResearchProject | null> {
    const { data, error } = await supabaseAdmin
      .from('research_projects')
      .select('*')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(`ResearchProjectRepository.get failed: ${error.message}`);
    return data as ResearchProject | null;
  }

  async create(
    userId: string,
    input: Pick<ResearchProject, 'name' | 'description'>,
  ): Promise<ResearchProject> {
    const { data, error } = await supabaseAdmin
      .from('research_projects')
      .insert({ ...input, user_id: userId })
      .select('*')
      .single();
    if (error) throw new Error(`ResearchProjectRepository.create failed: ${error.message}`);
    return data as ResearchProject;
  }

  async update(
    userId: string,
    id: string,
    input: Partial<Pick<ResearchProject, 'name' | 'description' | 'archived'>>,
  ): Promise<ResearchProject | null> {
    const { data, error } = await supabaseAdmin
      .from('research_projects')
      .update(input)
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(`ResearchProjectRepository.update failed: ${error.message}`);
    return data as ResearchProject | null;
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const { error, count } = await supabaseAdmin
      .from('research_projects')
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw new Error(`ResearchProjectRepository.delete failed: ${error.message}`);
    return (count ?? 0) > 0;
  }

  async addConversation(
    userId: string,
    projectId: string,
    conversationId: string,
  ): Promise<boolean> {
    const { error } = await supabaseAdmin
      .from('research_project_conversations')
      .insert({ user_id: userId, project_id: projectId, conversation_id: conversationId });
    if (error && error.code !== '23505')
      throw new Error(`ResearchProjectRepository.addConversation failed: ${error.message}`);
    return true;
  }

  async removeConversation(
    userId: string,
    projectId: string,
    conversationId: string,
  ): Promise<boolean> {
    const { error, count } = await supabaseAdmin
      .from('research_project_conversations')
      .delete({ count: 'exact' })
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .eq('conversation_id', conversationId);
    if (error)
      throw new Error(`ResearchProjectRepository.removeConversation failed: ${error.message}`);
    return (count ?? 0) > 0;
  }

  async listConversations(
    userId: string,
    projectId: string,
  ): Promise<ResearchProjectConversation[]> {
    const { data, error } = await supabaseAdmin
      .from('research_project_conversations')
      .select(
        'conversation_id, created_at, conversations(id, title, query, status, archived, updated_at)',
      )
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .order('created_at', { ascending: false });
    if (error)
      throw new Error(`ResearchProjectRepository.listConversations failed: ${error.message}`);
    return (data ?? []).flatMap((row) => {
      const conversation = row.conversations[0];
      return conversation ? [{ ...row, conversations: conversation }] : [];
    });
  }

  async listSources(userId: string, projectId: string): Promise<ResearchProjectSource[]> {
    const { data, error } = await supabaseAdmin
      .from('research_project_sources')
      .select('*')
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(`ResearchProjectRepository.listSources failed: ${error.message}`);
    return (data ?? []) as ResearchProjectSource[];
  }

  async saveSource(
    userId: string,
    projectId: string,
    input: {
      url: string;
      canonicalUrl?: string;
      title: string;
      domain?: string;
      sourceType: string;
      evidenceExcerpt?: string;
      note: string;
    },
  ): Promise<ResearchProjectSource> {
    const { data, error } = await supabaseAdmin
      .from('research_project_sources')
      .upsert(
        {
          url: input.url,
          canonical_url: input.canonicalUrl,
          title: input.title,
          domain: input.domain,
          source_type: input.sourceType,
          evidence_excerpt: input.evidenceExcerpt,
          note: input.note,
          project_id: projectId,
          user_id: userId,
        },
        { onConflict: 'project_id,url' },
      )
      .select('*')
      .single();
    if (error) throw new Error(`ResearchProjectRepository.saveSource failed: ${error.message}`);
    return data as ResearchProjectSource;
  }

  async removeSource(userId: string, projectId: string, sourceId: string): Promise<boolean> {
    const { error, count } = await supabaseAdmin
      .from('research_project_sources')
      .delete({ count: 'exact' })
      .eq('id', sourceId)
      .eq('project_id', projectId)
      .eq('user_id', userId);
    if (error) throw new Error(`ResearchProjectRepository.removeSource failed: ${error.message}`);
    return (count ?? 0) > 0;
  }

  async listNotes(userId: string, projectId: string): Promise<ResearchProjectNote[]> {
    const { data, error } = await supabaseAdmin
      .from('research_project_notes')
      .select('*')
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .order('updated_at', { ascending: false });
    if (error) throw new Error(`ResearchProjectRepository.listNotes failed: ${error.message}`);
    return (data ?? []) as ResearchProjectNote[];
  }

  async listReports(userId: string, projectId: string): Promise<ResearchProjectReport[]> {
    const { data, error } = await supabaseAdmin
      .from('research_project_reports')
      .select(
        '*, research_project_report_sources(source_id, citation_index, source_title, source_url, source_canonical_url, source_domain, source_type)',
      )
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .order('updated_at', { ascending: false });
    if (error) throw new Error(`ResearchProjectRepository.listReports failed: ${error.message}`);
    return (data ?? []) as ResearchProjectReport[];
  }

  async createReport(
    userId: string,
    projectId: string,
    input: { title: string; content: string; sourceIds: string[] },
  ): Promise<ResearchProjectReportRecord> {
    const { data, error } = await supabaseAdmin.rpc('save_research_project_report', {
      p_user_id: userId,
      p_project_id: projectId,
      p_title: input.title,
      p_content: input.content,
      p_source_ids: input.sourceIds,
    });
    if (error) throw new Error(`ResearchProjectRepository.createReport failed: ${error.message}`);
    return data as ResearchProjectReportRecord;
  }

  async createNote(
    userId: string,
    projectId: string,
    input: { title: string; content: string },
  ): Promise<ResearchProjectNote> {
    const { data, error } = await supabaseAdmin
      .from('research_project_notes')
      .insert({ ...input, project_id: projectId, user_id: userId })
      .select('*')
      .single();
    if (error) throw new Error(`ResearchProjectRepository.createNote failed: ${error.message}`);
    return data as ResearchProjectNote;
  }

  async updateNote(
    userId: string,
    projectId: string,
    noteId: string,
    input: { title?: string; content?: string },
  ): Promise<ResearchProjectNote | null> {
    const { data, error } = await supabaseAdmin
      .from('research_project_notes')
      .update(input)
      .eq('id', noteId)
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(`ResearchProjectRepository.updateNote failed: ${error.message}`);
    return data as ResearchProjectNote | null;
  }

  async deleteNote(userId: string, projectId: string, noteId: string): Promise<boolean> {
    const { error, count } = await supabaseAdmin
      .from('research_project_notes')
      .delete({ count: 'exact' })
      .eq('id', noteId)
      .eq('project_id', projectId)
      .eq('user_id', userId);
    if (error) throw new Error(`ResearchProjectRepository.deleteNote failed: ${error.message}`);
    return (count ?? 0) > 0;
  }
}

export const researchProjectRepository = new ResearchProjectRepository();
