import { createHash, randomUUID } from 'node:crypto';
import { supabaseAdmin, type DatabaseClient } from '../db/client.js';

const BUCKET = 'research-project-files';

export interface ResearchProjectFile {
  id: string;
  project_id: string;
  user_id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  storage_path: string;
  sections: Array<{ locator: string; text: string }>;
  summary: string;
  key_points: string[];
  warnings: string[];
  word_count: number;
  status: 'ready' | 'deleting';
  created_at: string;
}

export type ResearchProjectFileSummary = Omit<
  ResearchProjectFile,
  'sections' | 'sha256' | 'storage_path'
>;

const PUBLIC_FIELDS =
  'id,project_id,user_id,filename,mime_type,size_bytes,sha256,summary,key_points,warnings,word_count,status,created_at';

export class ResearchProjectFileRepository {
  constructor(private readonly client: DatabaseClient = supabaseAdmin) {}

  async list(userId: string, projectId: string): Promise<ResearchProjectFileSummary[]> {
    const { data, error } = await this.client
      .from('research_project_files')
      .select(PUBLIC_FIELDS)
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .eq('status', 'ready')
      .order('created_at', { ascending: false });
    if (error) throw new Error(`ResearchProjectFileRepository.list failed: ${error.message}`);
    return (data ?? []) as unknown as ResearchProjectFileSummary[];
  }

  async get(
    userId: string,
    projectId: string,
    fileId: string,
  ): Promise<ResearchProjectFile | null> {
    const { data, error } = await this.client
      .from('research_project_files')
      .select('*')
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .eq('id', fileId)
      .maybeSingle();
    if (error) throw new Error(`ResearchProjectFileRepository.get failed: ${error.message}`);
    return data as ResearchProjectFile | null;
  }

  async upload(
    userId: string,
    projectId: string,
    file: {
      filename: string;
      mimeType: string;
      buffer: Buffer;
      summary: string;
      keyPoints: string[];
      warnings: string[];
      wordCount: number;
      sections: Array<{ locator: string; text: string }>;
    },
  ): Promise<ResearchProjectFileSummary> {
    const id = randomUUID();
    const storagePath = `${userId}/${projectId}/${id}`;
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const { error: storageError } = await this.client.storage
      .from(BUCKET)
      .upload(storagePath, file.buffer, {
        contentType: file.mimeType,
        upsert: false,
      });
    if (storageError) {
      const { error: cleanupError } = await this.client.storage.from(BUCKET).remove([storagePath]);
      if (cleanupError) {
        throw new Error(
          `File upload failed and storage cleanup needs retry: ${cleanupError.message}`,
        );
      }
      throw new Error(
        `ResearchProjectFileRepository.upload storage failed: ${storageError.message}`,
      );
    }

    try {
      const { error } = await this.client.rpc('register_research_project_file', {
        p_user_id: userId,
        p_project_id: projectId,
        p_file_id: id,
        p_filename: file.filename,
        p_mime_type: file.mimeType,
        p_size_bytes: file.buffer.length,
        p_sha256: sha256,
        p_storage_path: storagePath,
        p_sections: file.sections,
        p_summary: file.summary,
        p_key_points: file.keyPoints,
        p_warnings: file.warnings,
        p_word_count: file.wordCount,
      });
      if (error) throw new Error(error.message);
      const saved = await this.get(userId, projectId, id);
      if (!saved) throw new Error('Registered project file could not be read back.');
      return {
        id: saved.id,
        project_id: saved.project_id,
        user_id: saved.user_id,
        filename: saved.filename,
        mime_type: saved.mime_type,
        size_bytes: saved.size_bytes,
        summary: saved.summary,
        key_points: saved.key_points,
        warnings: saved.warnings,
        word_count: saved.word_count,
        status: saved.status,
        created_at: saved.created_at,
      };
    } catch (error) {
      const { error: cleanupError } = await this.client.storage.from(BUCKET).remove([storagePath]);
      if (cleanupError) {
        throw new Error(
          `File registration failed and storage cleanup needs retry: ${cleanupError.message}`,
        );
      }
      throw error;
    }
  }

  async download(
    userId: string,
    projectId: string,
    fileId: string,
  ): Promise<{
    file: ResearchProjectFile;
    bytes: Buffer;
  } | null> {
    const file = await this.get(userId, projectId, fileId);
    if (!file || file.status !== 'ready') return null;
    const { data, error } = await this.client.storage.from(BUCKET).download(file.storage_path);
    if (error || !data)
      throw new Error(
        `ResearchProjectFileRepository.download failed: ${error?.message ?? 'File object missing'}`,
      );
    return { file, bytes: Buffer.from(await data.arrayBuffer()) };
  }

  async delete(userId: string, projectId: string, fileId: string): Promise<boolean> {
    const file = await this.get(userId, projectId, fileId);
    if (!file) return false;
    if (file.status !== 'deleting') {
      const { error } = await this.client
        .from('research_project_files')
        .update({ status: 'deleting' })
        .eq('id', fileId)
        .eq('project_id', projectId)
        .eq('user_id', userId);
      if (error)
        throw new Error(`ResearchProjectFileRepository.delete mark failed: ${error.message}`);
    }
    const { error: storageError } = await this.client.storage
      .from(BUCKET)
      .remove([file.storage_path]);
    if (storageError)
      throw new Error(
        `ResearchProjectFileRepository.delete storage failed: ${storageError.message}`,
      );
    const { error } = await this.client
      .from('research_project_files')
      .delete()
      .eq('id', fileId)
      .eq('project_id', projectId)
      .eq('user_id', userId);
    if (error)
      throw new Error(`ResearchProjectFileRepository.delete metadata failed: ${error.message}`);
    return true;
  }

  async removeProjectObjects(userId: string, projectId: string): Promise<void> {
    const { error: markError } = await this.client
      .from('research_project_files')
      .update({ status: 'deleting' })
      .eq('user_id', userId)
      .eq('project_id', projectId);
    if (markError)
      throw new Error(
        `ResearchProjectFileRepository.removeProjectObjects mark failed: ${markError.message}`,
      );
    const { data, error } = await this.client
      .from('research_project_files')
      .select('storage_path')
      .eq('user_id', userId)
      .eq('project_id', projectId);
    if (error)
      throw new Error(
        `ResearchProjectFileRepository.removeProjectObjects list failed: ${error.message}`,
      );
    const paths = (data ?? []).map((file) => file.storage_path as string);
    if (paths.length === 0) return;
    const { error: storageError } = await this.client.storage.from(BUCKET).remove(paths);
    if (storageError)
      throw new Error(
        `ResearchProjectFileRepository.removeProjectObjects storage failed: ${storageError.message}`,
      );
  }
}

export const researchProjectFileRepository = new ResearchProjectFileRepository();
