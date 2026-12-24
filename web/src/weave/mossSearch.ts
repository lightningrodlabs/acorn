import { DnaHash, decodeHashFromBase64 } from '@holochain/client'
import {
  SearchHit,
  SearchMatch,
  SearchOptions,
  SearchSnippet,
  WAL,
} from '@theweave/api'

/**
 * Moss search over the projects this agent has joined, for
 * `AppletServices.searchAssets` and the legacy `search` in appletService.ts.
 *
 * One hit per project and one per card (outcome). A project's name is the
 * hit's name, so a match there gives a hit without `matches`. A card's title
 * is its name (shown as "<project>: <title>", as getAssetInfo does); its
 * description, the text of its tags and its comments give one match per
 * place the query occurs.
 */

export const BOARD_ICON_SRC = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 30 30"><g id="hierarchy" transform="translate(-2.5 -2.348)"><rect id="Rectangle_102" data-name="Rectangle 102" width="10" height="7" transform="translate(12 3.848)" fill="none" stroke="%23000" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5"/><rect id="Rectangle_103" data-name="Rectangle 103" width="10" height="7" transform="translate(21 23.848)" fill="none" stroke="%23000" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5"/><rect id="Rectangle_104" data-name="Rectangle 104" width="10" height="7" transform="translate(4 23.848)" fill="none" stroke="%23000" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5"/><path id="Path_178" data-name="Path 178" d="M7,18.712V12H23.78v6.712" transform="translate(2.034 5.424)" fill="none" stroke="%23000" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5"/><path id="Path_179" data-name="Path 179" d="M12,14.712V8" transform="translate(5.424 2.712)" fill="none" stroke="%23000" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5"/></g></svg>`
export const CARD_ICON_SRC = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" class="devfont devfont-profile"><path d="M21 4H3v16h18V4z"></path><path d="M11 8H7v4h4V8z"></path><path d="M15 8h2"></path><path d="M15 12h2"></path><path d="M7 16h10"></path></svg>`

export interface SearchComment {
  content: string
  /** Action timestamp of the comment's latest version, in microseconds. */
  updatedAt?: number
}

export interface SearchOutcome {
  /** The outcome's original action hash (base64): the hash in its WAL. */
  actionHash: string
  content: string
  description: string
  /** Text of the outcome's tags. */
  tags: string[]
  comments: SearchComment[]
  /** Action timestamp of the outcome's latest version, in microseconds. */
  updatedAt?: number
}

export interface SearchProject {
  dnaHash: DnaHash
  /** The project meta's action hash (base64): the hash in the project's WAL. */
  projectMetaActionHash?: string
  name: string
  /** Action timestamp of the project meta's latest version, in microseconds. */
  updatedAt?: number
  outcomes: SearchOutcome[]
}

const RADIUS = 40

/** Every place where `needle` (lower case) occurs in `text`, ignoring case. */
function occurrences(text: string, needle: string): SearchSnippet[] {
  if (!text || !needle) return []
  const lower = text.toLowerCase()
  const out: SearchSnippet[] = []
  let at = lower.indexOf(needle)
  while (at !== -1) {
    const end = at + needle.length
    out.push({
      before: text.slice(Math.max(0, at - RADIUS), at),
      match: text.slice(at, end),
      after: text.slice(end, end + RADIUS),
    })
    at = lower.indexOf(needle, end)
  }
  return out
}

/** Milliseconds since the epoch from a Holochain timestamp in microseconds. */
export function msOf(timestamp: number | undefined): number | undefined {
  return typeof timestamp === 'number' &&
    Number.isFinite(timestamp) &&
    timestamp > 0
    ? Math.floor(timestamp / 1000)
    : undefined
}

function outcomeMatches(outcome: SearchOutcome, needle: string): SearchMatch[] {
  const list: SearchMatch[] = []
  const add = (text: string, label: string, timestamp?: number) => {
    for (const snippet of occurrences(text, needle)) {
      const match: SearchMatch = { snippet, label }
      if (timestamp !== undefined) match.timestamp = timestamp
      list.push(match)
    }
  }
  add(outcome.description, 'Description')
  for (const tag of outcome.tags) add(tag, 'Tag')
  const comments = [...outcome.comments].sort(
    (a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
  )
  for (const comment of comments) {
    add(comment.content, 'Comment', msOf(comment.updatedAt))
  }
  return list
}

/** When the card last changed: its latest version or its newest comment, in ms. */
export function outcomeLastModified(outcome: SearchOutcome): number | undefined {
  const times = [outcome.updatedAt, ...outcome.comments.map((c) => c.updatedAt)]
    .map(msOf)
    .filter((t): t is number => t !== undefined)
  return times.length ? Math.max(...times) : undefined
}

/**
 * The projects and cards that contain `query`, as Moss search hits, most
 * recent first, hits without a time last, at most `options.limit`. Deleted
 * cards and comments are not in the input: the list calls leave them out.
 */
export function searchAcorn(
  projects: SearchProject[],
  query: string,
  options: SearchOptions
): SearchHit[] {
  const needle = query.trim().toLowerCase()
  if (!needle || options.limit <= 0) return []

  const found: { hit: SearchHit; order: number }[] = []
  const push = (
    wal: WAL,
    name: string,
    nameMatches: boolean,
    icon_src: string,
    matches: SearchMatch[],
    lastModified: number | undefined
  ) => {
    if (!matches.length && !nameMatches) return
    const hit: SearchHit = { wal, assetInfo: { name, icon_src } }
    if (lastModified !== undefined) hit.lastModified = lastModified
    const kept = matches.slice(0, Math.max(0, options.maxMatchesPerHit))
    if (kept.length) hit.matches = kept
    if (matches.length > kept.length) hit.matchCount = matches.length
    found.push({ hit, order: found.length })
  }

  for (const project of projects) {
    if (project.projectMetaActionHash) {
      push(
        {
          hrl: [
            project.dnaHash,
            decodeHashFromBase64(project.projectMetaActionHash),
          ],
        },
        project.name,
        project.name.toLowerCase().includes(needle),
        BOARD_ICON_SRC,
        [],
        msOf(project.updatedAt)
      )
    }
    for (const outcome of project.outcomes) {
      // same WAL shape as mainViewTarget.childOutcomeWal: the asset view
      // opens a card only with context 'outcome'
      push(
        {
          hrl: [project.dnaHash, decodeHashFromBase64(outcome.actionHash)],
          context: 'outcome',
        },
        `${project.name}: ${outcome.content}`,
        outcome.content.toLowerCase().includes(needle),
        CARD_ICON_SRC,
        outcomeMatches(outcome, needle),
        outcomeLastModified(outcome)
      )
    }
  }

  found.sort((a, b) => {
    const ta = a.hit.lastModified
    const tb = b.hit.lastModified
    if (ta === undefined && tb === undefined) return a.order - b.order
    if (ta === undefined) return 1
    if (tb === undefined) return -1
    return tb - ta || a.order - b.order
  })
  return found.slice(0, options.limit).map((f) => f.hit)
}
