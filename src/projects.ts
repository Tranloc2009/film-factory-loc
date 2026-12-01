import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {z} from 'zod';
import {dataDir, loadJson, saveJson} from './io.ts';
import {productionManifestSchema, validateStory} from './schema.ts';
import type {ProductionManifest} from './schema.ts';
import type {ScriptFormat} from './story.ts';

const projectsFile = join(dataDir, 'projects.json');

export const productionProjectSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  sourceFormat: z.enum(['json', 'markdown', 'srt', 'vtt', 'txt', 'zip', 'sample']).default('json'),
  createdAt: z.string(),
  updatedAt: z.string(),
  manifest: productionManifestSchema,
});
export type ProductionProject = z.infer<typeof productionProjectSchema>;

export async function listProjects(): Promise<ProductionProject[]> {
  return loadJson<ProductionProject[]>(projectsFile, []);
}

export async function getProject(id: string): Promise<ProductionProject | undefined> {
  const list = await listProjects();
  return list.find(p => p.id === id);
}

export async function saveProject(input: {
  id?: string;
  name?: string;
  sourceFormat?: ScriptFormat | 'zip' | 'sample';
  manifest: ProductionManifest;
}): Promise<ProductionProject> {
  const manifest = productionManifestSchema.parse(input.manifest);
  validateStory(manifest.story);
  const list = await listProjects();
  const now = new Date().toISOString();
  const name = (input.name?.trim() || manifest.story.title).slice(0, 120);

  if (input.id) {
    const idx = list.findIndex(p => p.id === input.id);
    if (idx >= 0) {
      const updated: ProductionProject = {
        ...list[idx],
        name,
        sourceFormat: input.sourceFormat ?? list[idx].sourceFormat,
        updatedAt: now,
        manifest,
      };
      list[idx] = updated;
      await saveJson(projectsFile, list);
      return updated;
    }
  }

  const created: ProductionProject = {
    id: randomUUID(),
    name,
    sourceFormat: input.sourceFormat ?? 'json',
    createdAt: now,
    updatedAt: now,
    manifest,
  };
  list.unshift(created);
  await saveJson(projectsFile, list);
  return created;
}

export async function deleteProject(id: string): Promise<void> {
  const list = await listProjects();
  const next = list.filter(p => p.id !== id);
  if (next.length === list.length) throw Error('Không tìm thấy dự án sản xuất.');
  await saveJson(projectsFile, next);
}
