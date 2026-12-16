import { logEvent } from '#core/log'
import { withSystemScope } from '#db/scoped/index'
import { selectPush, selectRepoHead } from '#db/scoped/storefronts'
import { partnerOfStore } from '#db/scoped/stores'
import { GitHubRefused } from '#integrations/github/index'
import { lockedWorkflowFile } from '#integrations/github/oidc'
import { activityLog } from '#saas/activity/index'
import { commitToMain, type PushDeps } from './push'
import { TemplateMissing, templateWorkflow, type SitesBucket } from './templates'

export interface WorkflowRefreshDeps extends PushDeps {
  sites: SitesBucket
}

const record = (deps: WorkflowRefreshDeps, storeId: string, before: string, after: string) =>
  withSystemScope(deps.sql, async (tx) =>
    activityLog.record(tx, {
      category: 'system',
      action: 'storefront.workflow_updated',
      result: 'success',
      actorKind: 'job',
      actorId: 'publish-storefront',
      actorLabel: 'Publishing',
      partnerId: await partnerOfStore(tx, storeId),
      storeId,
      target: { type: 'storefront', id: storeId, label: 'storefront' },
      changes: [{ field: 'commit', before, after }],
      reason: 'template_changed',
      api: 'system',
      requestId: null,
      ip: null,
      userAgent: null,
      visibility: 'partner',
    }),
  )

const update = async (deps: WorkflowRefreshDeps, storeId: string, repo: string, head: string): Promise<string> => {
  // Named by the commit it replaces, so an update cut short is finished by whichever build comes next.
  const key = `workflow:${head}`
  const unfinished = (await withSystemScope(deps.sql, (tx) => selectPush(tx, storeId, key))) !== null
  if (!unfinished && (await deps.repos.head(repo)) !== head) return head

  const change = { path: lockedWorkflowFile, content: await templateWorkflow(deps.sites) }
  if (!unfinished) {
    // The same files make the same tree, so an unchanged id means the file already matches.
    const tree = await deps.repos.treeOf(repo, head)
    if ((await deps.repos.writeTree(repo, tree, [change])) === tree) return head
  }
  const pushed = await commitToMain(deps, storeId, key, 'Update the build workflow', ['ready'], async () => ({ replace: false, changes: [change] }))
  logEvent({ event: 'storefront_workflow_updated', api: 'system', storeId, code: pushed.ok ? 'ok' : pushed.code })
  if (!pushed.ok) return head
  await record(deps, storeId, head, pushed.commit)
  return pushed.commit
}

/**
 * Brings the repo's locked workflow up to the current template's before a build runs it (LIVE-SHOP §3 step 4), and answers
 * the commit the platform now knows on `main`. A `main` that a person's push has moved is left as it is.
 */
export const refreshWorkflow = async (deps: WorkflowRefreshDeps, storeId: string): Promise<string | null> => {
  const store = await withSystemScope(deps.sql, (tx) => selectRepoHead(tx, storeId))
  if (!store) return null
  try {
    return await update(deps, storeId, store.repo, store.head)
  } catch (error) {
    // Neither changes on a retry, so the build runs the file that is there; GitHub being down is the step's to retry.
    if (!(error instanceof TemplateMissing || error instanceof GitHubRefused)) throw error
    logEvent({ event: 'storefront_workflow_not_updated', api: 'system', storeId, code: error instanceof TemplateMissing ? 'template_missing' : 'github_refused' })
    return store.head
  }
}
