// 工程存档：IndexedDB（idb-keyval）。索引里只放摘要与缩略图，正文按 id 取。
import { get, set, del, getMany } from 'idb-keyval';

const INDEX = 'artforge:projects';
const clone = typeof structuredClone === 'function' ? structuredClone : value => JSON.parse(JSON.stringify(value));
const keyOf = id => `artforge:project:${id}`;

export async function listProjects() {
  const index = (await get(INDEX)) || [];
  const projects = await getMany(index.map(e => keyOf(e.id)));
  return index.map((e, i) => ({ ...e, project: projects[i] })).filter(e => e.project);
}

export async function saveProject(project, thumb) {
  project.updatedAt = new Date().toISOString();
  await set(keyOf(project.id), clone(project));
  const index = (await get(INDEX)) || [];
  const entry = { id: project.id, name: project.name, updatedAt: project.updatedAt, thumb, count: project.materials.length };
  const rest = index.filter(e => e.id !== project.id);
  await set(INDEX, [entry, ...rest]);
}

export async function deleteProject(id) {
  await del(keyOf(id));
  const index = (await get(INDEX)) || [];
  await set(INDEX, index.filter(e => e.id !== id));
}

export async function getProject(id) {
  return get(keyOf(id));
}
