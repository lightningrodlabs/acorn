import { AppClient } from '@holochain/client'
import {
  AppletServices,
  AssetInfo,
  RecordInfo,
  SearchHit,
  WAL,
} from '@theweave/api'

import { WalWrapper } from '../domain/wal'
import { AcornState } from './acornState'
import { BOARD_ICON_SRC, CARD_ICON_SRC, searchAcorn } from './mossSearch'
import { loadSearchProjects } from './mossSearchLoad'

export const appletServices: AppletServices = {
  creatables: {
    board: {
      label: 'Project',
      icon_src: 'hierarchy.svg',
    },
  },
  getAssetInfo: async (
    appletClient: AppClient,
    wal: WAL,
    recordInfo: RecordInfo
  ): Promise<AssetInfo | undefined> => {
    if (!recordInfo) {
      throw new Error('Null WAL not supported, must supply a recordInfo')
    }
    const walWrapper = WalWrapper.fromWal(wal)
    const acornState = await AcornState.fromAppClient(appletClient)

    /** assume that no context means it is a project reference */
    if (!walWrapper.hasContext()) {
      const matchingProjectMeta = acornState.findProjectMetaByActionHashB64(
        walWrapper.getHrlRecordHashB64()
      )
      if (!matchingProjectMeta) {
        throw new Error('No matching project meta found')
      }
      return {
        icon_src: BOARD_ICON_SRC,
        name: matchingProjectMeta.entry.name,
      }
    }

    const matchingOutcome = acornState.findOutcomeByActionHashB64(
      walWrapper.getHrlRecordHashB64()
    )
    if (!matchingOutcome) {
      throw new Error('No matching outcome found')
    }
    const projectMeta = acornState.getProjectMetaByCellIdString(
      matchingOutcome.cellIdWrapper.getCellIdString()
    )
    if (!projectMeta) {
      throw new Error('No matching project meta found')
    }
    return {
      icon_src: CARD_ICON_SRC,
      name: `${projectMeta.entry.name}: ${matchingOutcome.outcome.entry.content}`,
    }
  },

  searchAssets: async (
    appletClient,
    _appletHash,
    _weaveServices,
    searchFilter,
    options
  ): Promise<Array<SearchHit>> => {
    if (!searchFilter.trim()) return []
    const projects = await loadSearchProjects(appletClient)
    return searchAcorn(projects, searchFilter, options)
  },

  // for an older Moss that only calls search: the WALs of the same hits
  search: async (
    appletClient,
    _appletHash,
    _weaveServices,
    searchFilter
  ): Promise<Array<WAL>> => {
    if (!searchFilter.trim()) return []
    const projects = await loadSearchProjects(appletClient)
    return searchAcorn(projects, searchFilter, {
      limit: Number.MAX_SAFE_INTEGER,
      maxMatchesPerHit: 0,
    }).map((hit) => hit.wal)
  },
}
