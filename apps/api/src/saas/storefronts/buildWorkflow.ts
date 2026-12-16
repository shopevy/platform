import { logEvent } from '#core/log'
import { withSystemScope } from '#db/scoped/index'
import { selectPush, selectRepoHead } from '#db/scoped/storefronts'
import { lockedWorkflowFile } from '#integrations/github/oidc'
import { commitToMain, type PushDeps } from './push'
import { TemplateMissing, templateWorkflow, type SitesBucket } from './templates'

export interface WorkflowRefreshDeps extends PushDeps {
  sites: SitesBucket
}

/**
 * Brings the repo's locked workflow up to the current template's before a build runs it (LIVE-SHOP §3 step 4), and answers
 * the commit the platform now knows on `main`. A `main` that a person's push has moved is left as it is.
 */
export const refreshWorkflow = async (deps: WorkflowRefreshDeps, storeId: string): Promise<string | null> => {
  const store = await withSystemScope(deps.sql, (tx) => selectRepoHead(tx, storeId))
  if (!store) return null
  const { repo, head } = store
  // Named by the commit it replaces, so an update cut short is finished by whichever build comes next.
  const key = `workflow:${head}`
  const unfinished = (await withSystemScope(deps.sql, (tx) => selectPush(tx, storeId, key))) !== null
  if (!unfinished && (await deps.repos.head(repo)) !== head) return head

  let content: string
  try {
    content = await templateWorkflow(deps.sites)
  } catch (error) {
    if (!(error instanceof TemplateMissing)) throw error
    logEvent({ event: 'storefront_workflow_unread', api: 'system', storeId, code: 'template_missing' })
    return head
  }
  const change = { path: lockedWorkflowFile, content }
  if (!unfinished) {
    // The same files make the same tree, so an unchanged id means the file already matches.
    const tree = await deps.repos.treeOf(repo, head)
    if ((await deps.repos.writeTree(repo, tree, [change])) === tree) return head
  }
  const pushed = await commitToMain(deps, storeId, key, 'Update the build workflow', ['ready'], async () => ({ replace: false, changes: [change] }))
  logEvent({ event: 'storefront_workflow_updated', api: 'system', storeId, code: pushed.ok ? 'ok' : pushed.code })
  return pushed.ok ? pushed.commit : head
}
