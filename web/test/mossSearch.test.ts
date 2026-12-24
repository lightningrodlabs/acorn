import { encodeHashToBase64 } from '@holochain/client'
import {
  BOARD_ICON_SRC,
  CARD_ICON_SRC,
  SearchOutcome,
  SearchProject,
  msOf,
  searchAcorn,
} from '../src/weave/mossSearch'
import { toSearchProject } from '../src/weave/mossSearchLoad'
import { CellIdWrapper } from '../src/domain/cellId'

const PROJECT_CELL =
  '132,45,36,204,129,221,8,19,206,244,229,30,210,95,157,234,241,47,13,85,105,207,55,138,160,87,204,162,244,122,186,195,125,254,5,185,165,224,66[:cell_id_divider:]132,32,36,97,138,27,24,136,8,80,164,189,194,243,82,224,72,205,215,225,2,27,126,146,190,40,102,187,244,75,191,172,155,196,247,226,220,92,1'
const CELL = CellIdWrapper.fromCellIdString(PROJECT_CELL)
const DNA = CELL.getDnaHash()

function hash(n: number): string {
  return encodeHashToBase64(new Uint8Array([132, 41, 36, ...Array(36).fill(n)]))
}

function outcome(n: number, fields: Partial<SearchOutcome> = {}): SearchOutcome {
  return {
    actionHash: hash(n),
    content: `Card ${n}`,
    description: '',
    tags: [],
    comments: [],
    ...fields,
  }
}

function project(outcomes: SearchOutcome[], fields: Partial<SearchProject> = {}): SearchProject {
  return {
    dnaHash: DNA,
    projectMetaActionHash: hash(200),
    name: 'Garden',
    outcomes,
    ...fields,
  }
}

const OPTS = { limit: 50, maxMatchesPerHit: 3 }

describe('searchAcorn()', () => {
  it('returns [] for an empty query', () => {
    expect(searchAcorn([project([outcome(1)])], '  ', OPTS)).toEqual([])
  })

  it('gives a name-only project hit without matches', () => {
    const hits = searchAcorn([project([], { updatedAt: 5_000_000 })], 'gard', OPTS)
    expect(hits).toHaveLength(1)
    expect(hits[0].assetInfo).toEqual({ name: 'Garden', icon_src: BOARD_ICON_SRC })
    expect(hits[0].matches).toBeUndefined()
    expect(hits[0].matchCount).toBeUndefined()
    expect(hits[0].lastModified).toBe(5_000)
    expect(encodeHashToBase64(hits[0].wal.hrl[1])).toBe(hash(200))
    expect(hits[0].wal.context).toBeUndefined()
  })

  it('does not hit every card when only the project name matches', () => {
    const hits = searchAcorn([project([outcome(1), outcome(2)])], 'garden', OPTS)
    expect(hits).toHaveLength(1)
    expect(hits[0].assetInfo.icon_src).toBe(BOARD_ICON_SRC)
  })

  it('gives a name-only card hit with the outcome WAL', () => {
    const hits = searchAcorn([project([outcome(1, { content: 'Plant trees' })])], 'trees', OPTS)
    expect(hits).toHaveLength(1)
    expect(hits[0].assetInfo).toEqual({ name: 'Garden: Plant trees', icon_src: CARD_ICON_SRC })
    expect(hits[0].matches).toBeUndefined()
    expect(hits[0].wal.context).toBe('outcome')
    expect(hits[0].wal.hrl[0]).toEqual(DNA)
    expect(encodeHashToBase64(hits[0].wal.hrl[1])).toBe(hash(1))
  })

  it('matches description, tags and comments, newest comment first, with times', () => {
    const o = outcome(1, {
      description: 'water the seeds daily',
      tags: ['seeds'],
      comments: [
        { content: 'old seeds note', updatedAt: 1_000_000 },
        { content: 'new seeds note', updatedAt: 9_000_000 },
      ],
      updatedAt: 2_000_000,
    })
    const hits = searchAcorn([project([o])], 'SEEDS', { limit: 50, maxMatchesPerHit: 10 })
    expect(hits).toHaveLength(1)
    const m = hits[0].matches!
    expect(m.map((x) => x.label)).toEqual(['Description', 'Tag', 'Comment', 'Comment'])
    expect(m[0].snippet).toEqual({ before: 'water the ', match: 'seeds', after: ' daily' })
    expect(m[2].snippet.before).toBe('new ')
    expect(m[2].timestamp).toBe(9_000)
    expect(m[3].timestamp).toBe(1_000)
    expect(m[0].timestamp).toBeUndefined()
    expect(hits[0].matchCount).toBeUndefined()
    expect(hits[0].lastModified).toBe(9_000)
  })

  it('cuts matches to maxMatchesPerHit and sets matchCount', () => {
    const o = outcome(1, { description: 'ab ab ab ab ab' })
    const hits = searchAcorn([project([o])], 'ab', { limit: 50, maxMatchesPerHit: 2 })
    expect(hits[0].matches).toHaveLength(2)
    expect(hits[0].matchCount).toBe(5)
  })

  it('sorts by lastModified, most recent first, hits without a time last, then cuts to limit', () => {
    const p = project(
      [
        outcome(1, { content: 'x one' }),
        outcome(2, { content: 'x two', updatedAt: 1_000_000 }),
        outcome(3, { content: 'x three', updatedAt: 3_000_000 }),
        outcome(4, { content: 'x four', updatedAt: 2_000_000 }),
      ],
      { name: 'Other' }
    )
    const names = searchAcorn([p], 'x ', OPTS).map((h) => h.assetInfo.name)
    expect(names).toEqual(['Other: x three', 'Other: x four', 'Other: x two', 'Other: x one'])
    const cut = searchAcorn([p], 'x ', { limit: 2, maxMatchesPerHit: 3 })
    expect(cut.map((h) => h.assetInfo.name)).toEqual(['Other: x three', 'Other: x four'])
  })

  it('searches across projects', () => {
    const a = project([outcome(1, { content: 'shared word' })], { name: 'A' })
    const b = project([outcome(2, { content: 'shared word' })], { name: 'B', projectMetaActionHash: hash(201) })
    expect(searchAcorn([a, b], 'shared', OPTS)).toHaveLength(2)
  })

  it('skips the project hit when the project meta is missing', () => {
    const hits = searchAcorn([project([], { projectMetaActionHash: undefined, name: '' })], 'a', OPTS)
    expect(hits).toEqual([])
  })
})

describe('msOf()', () => {
  it('turns microseconds into milliseconds', () => {
    expect(msOf(1_700_000_000_123_456)).toBe(1_700_000_000_123)
    expect(msOf(undefined)).toBeUndefined()
    expect(msOf(0)).toBeUndefined()
  })
})

describe('toSearchProject()', () => {
  const rec = <T>(actionHash: string, entry: T, updatedAt = 1) => ({
    actionHash,
    entryHash: actionHash,
    entry,
    createdAt: 1,
    updatedAt,
  })

  it('resolves tag text and groups comments by card; deleted cards are absent from the list call', () => {
    const p = toSearchProject(
      CELL,
      rec(hash(200), { name: 'Garden' } as any, 7),
      [rec(hash(1), { content: 'c', description: 'd', tags: [hash(50), hash(99)] } as any, 8)],
      [
        rec(hash(60), { outcomeActionHash: hash(1), content: 'hi' } as any, 9),
        rec(hash(61), { outcomeActionHash: hash(2), content: 'orphan' } as any, 10),
      ],
      [rec(hash(50), { text: 'urgent', backgroundColor: '#fff' })]
    )
    expect(p.name).toBe('Garden')
    expect(p.updatedAt).toBe(7)
    expect(p.outcomes).toHaveLength(1)
    expect(p.outcomes[0].tags).toEqual(['urgent'])
    expect(p.outcomes[0].comments).toEqual([{ content: 'hi', updatedAt: 9 }])
    expect(p.outcomes[0].updatedAt).toBe(8)
  })
})
