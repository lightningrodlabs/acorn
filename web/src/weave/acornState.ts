import { AppClient, ActionHashB64 } from '@holochain/client'
import { CellIdWrapper } from '../domain/cellId'
import { Outcome, ProjectMeta } from '../types'
import { getProjectCellIdStrings } from '../projectAppIds'
import ProjectsZomeApi from '../api/projectsApi'
import { WireRecord } from '../api/hdkCrud'

export class AcornState {
  private projectCellIds: CellIdWrapper[]
  private projectMetas: Map<string, WireRecord<ProjectMeta>>
  private outcomes: Map<string, WireRecord<Outcome>[]>

  private constructor(
    projectCellIds: CellIdWrapper[],
    projectMetas: Map<string, WireRecord<ProjectMeta>>,
    outcomes: Map<string, WireRecord<Outcome>[]>
  ) {
    this.projectCellIds = projectCellIds
    this.projectMetas = projectMetas
    this.outcomes = outcomes
  }

  static async fromAppClient(appClient: AppClient) {
    const projectCellIds = await getProjectCellIdStrings()
    const projectCellIdWrappers = projectCellIds.map((cellId) =>
      CellIdWrapper.fromCellIdString(cellId)
    )
    const projectsZomeApi = new ProjectsZomeApi(appClient)
    const projectMetasTuple: [
      CellIdWrapper,
      WireRecord<ProjectMeta>
    ][] = await Promise.all(
      projectCellIdWrappers.map(async (cellIdWrapper) => {
        return [
          cellIdWrapper,
          await projectsZomeApi.projectMeta.fetchProjectMeta(
            cellIdWrapper.getCellId()
          ),
        ]
      })
    )
    const projectMetas = new Map<string, WireRecord<ProjectMeta>>()
    for (const [cellIdWrapper, projectMeta] of projectMetasTuple) {
      projectMetas.set(cellIdWrapper.getCellIdString(), projectMeta)
    }
    const allOutcomesTuple: [
      CellIdWrapper,
      WireRecord<Outcome>[]
    ][] = await Promise.all(
      projectCellIdWrappers.map(async (cellIdWrapper) => {
        const outcomes = await projectsZomeApi.outcome.fetch(
          cellIdWrapper.getCellId(),
          {
            All: null,
          }
        )
        return [cellIdWrapper, outcomes]
      })
    )
    const outcomes = new Map<string, WireRecord<Outcome>[]>()
    for (const [cellIdWrapper, outcome] of allOutcomesTuple) {
      outcomes.set(cellIdWrapper.getCellIdString(), outcome)
    }

    return new AcornState(projectCellIdWrappers, projectMetas, outcomes)
  }

  findProjectMetaByActionHashB64(actionHashB64: ActionHashB64) {
    for (const projectMeta of this.projectMetas.values()) {
      if (projectMeta.actionHash === actionHashB64) {
        return projectMeta
      }
    }
    return null
  }
  getProjectIdByActionHashB64(actionHashB64: ActionHashB64): string | null {
    for (const [cellIdString, projectMeta] of this.projectMetas) {
      if (projectMeta.actionHash === actionHashB64) {
        return cellIdString
      }
    }
    throw new Error(`No project found for action hash ${actionHashB64}`)
  }

  getProjectMetaByCellIdString(cellIdString: string) {
    const projectMeta = this.projectMetas.get(cellIdString)
    if (projectMeta) {
      return projectMeta
    }
    return null
  }
  findOutcomeByActionHashB64(
    actionHashB64: ActionHashB64
  ): { cellIdWrapper: CellIdWrapper; outcome: WireRecord<Outcome> } | null {
    for (const [cellIdString, outcomes] of this.outcomes) {
      const outcome = outcomes.find(
        (outcome) => outcome.actionHash === actionHashB64
      )
      if (outcome) {
        return {
          cellIdWrapper: CellIdWrapper.fromCellIdString(cellIdString),
          outcome,
        }
      }
    }
    return null
  }
}
