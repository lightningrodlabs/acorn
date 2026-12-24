import { AppClient } from '@holochain/client'
import { getProjectCellIdStrings } from '../projectAppIds'
import ProjectsZomeApi from '../api/projectsApi'
import { WireRecord } from '../api/hdkCrud'
import { CellIdWrapper } from '../domain/cellId'
import { Outcome, OutcomeComment, ProjectMeta, Tag } from '../types'
import { SearchOutcome, SearchProject } from './mossSearch'

/**
 * Loads what Moss search needs from every project cell this agent has
 * joined: four list calls per project (project meta, outcomes, comments,
 * tags), none per card. The Redux store is not used: it keeps no action
 * timestamps and holds only the projects opened in this window.
 *
 * The result is kept for a short time so that typing in Moss's search bar
 * does not reload it for every keystroke.
 */

const CACHE_MS = 30_000
const cache = new WeakMap<
  AppClient,
  { at: number; projects: Promise<SearchProject[]> }
>()

export function loadSearchProjects(
  appClient: AppClient
): Promise<SearchProject[]> {
  const cached = cache.get(appClient)
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.projects
  const projects = loadAll(appClient)
  cache.set(appClient, { at: Date.now(), projects })
  projects.catch(() => cache.delete(appClient))
  return projects
}

async function loadAll(appClient: AppClient): Promise<SearchProject[]> {
  const appInfo = await appClient.appInfo()
  const cellIdStrings = await getProjectCellIdStrings(appInfo)
  const api = new ProjectsZomeApi(appClient)
  const results = await Promise.allSettled(
    cellIdStrings.map((cellIdString) =>
      loadProject(api, CellIdWrapper.fromCellIdString(cellIdString))
    )
  )
  const projects: SearchProject[] = []
  for (const result of results) {
    if (result.status === 'fulfilled') projects.push(result.value)
    else console.warn('Moss search: could not load a project', result.reason)
  }
  return projects
}

async function loadProject(
  api: ProjectsZomeApi,
  cell: CellIdWrapper
): Promise<SearchProject> {
  const cellId = cell.getCellId()
  const [projectMeta, outcomes, comments, tags] = await Promise.all([
    api.projectMeta
      .fetchProjectMeta(cellId)
      .catch((): WireRecord<ProjectMeta> | undefined => undefined),
    api.outcome.fetch(cellId, { All: null }),
    api.outcomeComment.fetch(cellId, { All: null }),
    api.tag.fetch(cellId, { All: null }),
  ])
  return toSearchProject(cell, projectMeta, outcomes, comments, tags)
}

export function toSearchProject(
  cell: CellIdWrapper,
  projectMeta: WireRecord<ProjectMeta> | undefined,
  outcomes: WireRecord<Outcome>[],
  comments: WireRecord<OutcomeComment>[],
  tags: WireRecord<Tag>[]
): SearchProject {
  const tagText = new Map(tags.map((t) => [t.actionHash, t.entry.text]))
  const commentsByOutcome = new Map<string, WireRecord<OutcomeComment>[]>()
  for (const comment of comments) {
    const key = comment.entry.outcomeActionHash
    const list = commentsByOutcome.get(key)
    if (list) list.push(comment)
    else commentsByOutcome.set(key, [comment])
  }
  const searchOutcomes: SearchOutcome[] = outcomes.map((o) => ({
    actionHash: o.actionHash,
    content: o.entry.content ?? '',
    description: o.entry.description ?? '',
    tags: (o.entry.tags ?? [])
      .map((hash) => tagText.get(hash))
      .filter((text): text is string => !!text),
    comments: (commentsByOutcome.get(o.actionHash) ?? []).map((c) => ({
      content: c.entry.content ?? '',
      updatedAt: c.updatedAt,
    })),
    updatedAt: o.updatedAt,
  }))
  return {
    dnaHash: cell.getDnaHash(),
    projectMetaActionHash: projectMeta?.actionHash,
    name: projectMeta?.entry.name ?? '',
    updatedAt: projectMeta?.updatedAt,
    outcomes: searchOutcomes,
  }
}
