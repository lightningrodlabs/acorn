import { assert, test } from 'vitest'
import { runScenario, type PlayerApp } from '@holochain-open-dev/tryorama'
import {
  decodeHashFromBase64,
  encodeHashToBase64,
  type CellId,
} from '@holochain/client'

import { appletServices } from '../../web/src/weave/appletService'
import ProjectsZomeApi from '../../web/src/api/projectsApi'
import ProfilesZomeApi from '../../web/src/api/profilesApi'
import { setAppWs } from '../../web/src/hcWebsockets'
import { passphraseToUid } from '../../web/src/secrets'
import { expectSearchContract } from './weave-test-kit/expect-search-contract'

const happPath = process.cwd() + '/../happs/happ/workdir/acorn.happ'
const appSource = { appBundleSource: { type: 'path' as const, value: happPath } }

// Runs the tool's own Moss search (web/src/weave/appletService.ts and its
// loader) over records that a real conductor returns. The unit tests in web/
// give the search hand-built records, so they cannot see a loader that reads
// a wrong field or a time in the wrong unit.
test('Moss search over real records follows the search contract', async () => {
  await runScenario(async (scenario) => {
    const startedAt = Date.now()
    const alice: PlayerApp = await scenario.addPlayerWithApp(appSource)
    const appWs = alice.appWs
    const agent = encodeHashToBase64(alice.agentPubKey)
    // The UI's own zome api, so each record has the shape that the UI writes.
    const api = new ProjectsZomeApi(appWs as any)
    const hash = (record: { actionHash: string }) =>
      decodeHashFromBase64(record.actionHash)

    // The steps of installProject.ts and createProject.ts: a clone cell of
    // the projects role, the agent's profile in it, then the project meta.
    const createProject = async (name: string, passphrase: string) => {
      const cloned = await appWs.createCloneCell({
        role_name: 'projects',
        modifiers: { network_seed: passphraseToUid(passphrase) },
      })
      const cellId: CellId = cloned.cell_id
      await new ProfilesZomeApi(appWs as any, cellId).profile.createWhoami({
        firstName: 'Alice',
        lastName: 'Tester',
        handle: 'alice',
        status: 'Online',
        avatarUrl: '',
        agentPubKey: agent,
        isImported: false,
      })
      const meta = await api.projectMeta.simpleCreateProjectMeta(cellId, {
        creatorAgentPubKey: agent,
        createdAt: Date.now(),
        name,
        image: null,
        passphrase,
        isImported: false,
        isMigrated: null,
        layeringAlgorithm: 'LongestPath' as any,
        topPriorityOutcomes: [],
      })
      return { cellId, dnaHash: cellId[0], meta }
    }
    const outcomeEntry = (content: string, description: string, tags: string[]) => ({
      content,
      creatorAgentPubKey: agent,
      editorAgentPubKey: null,
      timestampCreated: Date.now(),
      timestampUpdated: null,
      scope: {
        Small: { achievementStatus: 'NotAchieved', targetDate: null, taskList: [] },
      } as any,
      tags,
      description,
      isImported: false,
      githubLink: '',
    })
    // The call that ProjectView.connector.tsx makes for a new card.
    const createOutcome = async (
      cellId: CellId,
      content: string,
      description = '',
      tags: string[] = []
    ) =>
      (
        await api.outcome.createOutcomeWithConnection(cellId, {
          entry: outcomeEntry(content, description, tags),
          maybeLinkedOutcome: null,
        })
      ).outcome
    const comment = (cellId: CellId, outcome: { actionHash: string }, content: string) =>
      api.outcomeComment.create(cellId, {
        outcomeActionHash: outcome.actionHash,
        content,
        creatorAgentPubKey: agent,
        unixTimestamp: Date.now(),
        isImported: false,
      })

    const farm = await createProject('Old farm', 'one two three four five')
    const garden = await createProject('Plain garden', 'six seven eight nine ten')
    const archive = await createProject('Zebra archive', 'red blue green pink grey')

    const zebraTag = await api.tag.create(farm.cellId, {
      text: 'zebra-work',
      backgroundColor: '#000000',
    })
    const plainTag = await api.tag.create(farm.cellId, {
      text: 'chores',
      backgroundColor: '#ffffff',
    })

    // The query word is only in the title: a hit without matches.
    const titleOnly = await createOutcome(farm.cellId, 'Feed the zebra', 'Daily', [
      plainTag.actionHash,
    ])
    // The query word is two times in the description, in a tag and in a comment.
    const described = await createOutcome(
      farm.cellId,
      'Stripes',
      'About the zebra and the Zebra crossing',
      [zebraTag.actionHash, plainTag.actionHash]
    )
    const plain = await createOutcome(farm.cellId, 'Mend the fence', 'Wood', [
      plainTag.actionHash,
    ])
    const deleted = await createOutcome(farm.cellId, 'Zebra gone', 'A zebra')
    // The query word is only in a comment that is deleted.
    const quiet = await createOutcome(farm.cellId, 'Quiet')
    // In the second project. The query word is only in a comment.
    const commented = await createOutcome(garden.cellId, 'Horses')
    // The query word comes into the title through an update.
    const renamed = await createOutcome(garden.cellId, 'Old name')
    // The query word goes out of the title through an update.
    const unnamed = await createOutcome(garden.cellId, 'Zebra no more')
    // In a project that the agent leaves.
    const archived = await createOutcome(archive.cellId, 'Zebra in the archive')

    await api.outcome.deleteOutcomeFully(farm.cellId, deleted.actionHash)
    const gone = await comment(farm.cellId, quiet, 'A zebra was here')
    await api.outcomeComment.delete(farm.cellId, gone.actionHash)
    await comment(farm.cellId, plain, 'Nothing here')
    await api.outcome.update(garden.cellId, {
      actionHash: unnamed.actionHash,
      entry: outcomeEntry('New name', '', []),
    })
    // uninstallProject.ts
    await appWs.disableCloneCell({
      clone_cell_id: { type: 'dna_hash', value: archive.dnaHash },
    })

    // From here each write makes its item the most recent one.
    await comment(garden.cellId, commented, 'A zebra is not a horse')
    await api.outcome.update(garden.cellId, {
      actionHash: renamed.actionHash,
      entry: outcomeEntry('Zebra renamed', '', []),
    })
    await comment(farm.cellId, described, 'No match in this comment')
    await comment(farm.cellId, described, 'The zebra wins')
    // A comment without the query word makes its card more recent.
    await comment(farm.cellId, titleOnly, 'A late comment')
    // The query word comes into the project name through an update.
    await api.projectMeta.update(farm.cellId, {
      actionHash: farm.meta.actionHash,
      entry: { ...farm.meta.entry, name: 'Zebra farm' },
    })

    // index.tsx gives the applet client to hcWebsockets at start. getAssetInfo
    // reads the list of project cells through it.
    setAppWs(appWs as any)

    const hits = await expectSearchContract({
      services: appletServices,
      client: appWs,
      query: 'zebra',
      dnaHash: farm.dnaHash,
      startedAt,
      expected: [
        { hash: hash(farm.meta), name: 'Zebra farm' },
        { hash: hash(titleOnly), name: 'Zebra farm: Feed the zebra' },
        {
          hash: hash(described),
          name: 'Zebra farm: Stripes',
          matches: ['zebra', 'Zebra'],
        },
        {
          hash: hash(commented),
          name: 'Plain garden: Horses',
          matches: ['zebra'],
          dnaHash: garden.dnaHash,
        },
        {
          hash: hash(renamed),
          name: 'Plain garden: Zebra renamed',
          dnaHash: garden.dnaHash,
        },
      ],
      absent: [
        hash(garden.meta),
        hash(archive.meta),
        hash(plain),
        hash(deleted),
        hash(quiet),
        hash(unnamed),
        hash(archived),
      ],
      order: [
        hash(farm.meta),
        hash(titleOnly),
        hash(described),
        hash(renamed),
        hash(commented),
      ],
      recordInfoFor: () => ({
        roleName: 'projects',
        integrityZomeName: 'projects_integrity',
        entryType: 'outcome',
      }),
    })

    const [projectHit, titleHit, describedHit, renamedHit, commentedHit] = hits
    // A project WAL has no context. A card WAL has the context 'outcome'.
    assert.equal(projectHit.wal.context, undefined)
    for (const hit of [titleHit, describedHit, commentedHit, renamedHit]) {
      assert.equal(hit.wal.context, 'outcome')
    }
    for (const hit of [projectHit, titleHit, renamedHit]) {
      assert.equal(hit.matches, undefined, 'a name-only hit has no matches')
    }
    assert.deepEqual(
      describedHit.matches.map((m: any) => m.label),
      ['Description', 'Description', 'Tag', 'Comment']
    )
    assert.equal(describedHit.matches[2].snippet.after, '-work')
    assert.equal(describedHit.matches[3].snippet.before, 'The ')
    assert.deepEqual(
      describedHit.matches.map((m: any) => m.timestamp !== undefined),
      [false, false, false, true],
      'only the comment match has a time'
    )
    assert.deepEqual(
      commentedHit.matches.map((m: any) => m.label),
      ['Comment']
    )
    // A card's time is the time of its newest comment, or of its last update.
    assert.equal(describedHit.lastModified, describedHit.matches[3].timestamp)
    assert.equal(commentedHit.lastModified, commentedHit.matches[0].timestamp)
  })
})
