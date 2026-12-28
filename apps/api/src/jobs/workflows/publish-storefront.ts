import { shopDomainOf, shopHost } from '#core/shopHosts'
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers'
import type postgres from 'postgres'
import { parseConfig } from '#core/config'
import { fetchCommitBundle, githubFor, storeRepos } from '#integrations/github/index'
import { resizePhoto } from '#integrations/images/resizePhoto'
import { httpEdgeProbe, type EdgeProbe } from '#integrations/http/edgeProbe'
import { localEdgeProbe } from '#integrations/local/edgeProbe'
import { anthropicProvider, localAiProvider } from '#integrations/ai/index'
import { designModel, repairBrief } from '#saas/ai-designer/index'
import { lookupLiveHost, pushToRepo, refreshWorkflow, runPublish, sameWorkflow, type PublishParams, type RemovedImage, type RepoFile, type RepoImage } from '#saas/storefronts/index'
import { studioForJob } from '#saas/studio/index'
import type { StudioSessionObject } from '#jobs/durable/studio'
import { shopCatalogueRecorder } from '#apis/shop/record'

export interface PublishStorefrontEnv extends Record<string, unknown> {
  ASSETS?: R2Bucket | undefined
  STOREFRONT_SITES?: R2Bucket | undefined
  STOREFRONT_ASSETS?: R2Bucket | undefined
  STOREFRONT_DRAFTS?: R2Bucket | undefined
  STUDIO_SESSION?: DurableObjectNamespace | undefined
}

// A step's own retries before the run fails and the live build stays (SAAS §9.1).
const stepConfig = { retries: { limit: 3, delay: '10 seconds', backoff: 'exponential' }, timeout: '5 minutes' } as const
// The post-deploy checks stop starting calls after checksLimitMs, and a call ends within about 32 s (edgeProbe.ts).
const checksConfig = { retries: { limit: 1, delay: '10 seconds', backoff: 'constant' }, timeout: '10 minutes' } as const

type Connect = (hyperdrive: { connectionString: string }) => postgres.Sql

/** A publish run of either Workflow: index.ts, which alone opens connections, passes `connect`. */
export const runPublishWorkflow = async (env: PublishStorefrontEnv, connect: Connect, event: Readonly<WorkflowEvent<PublishParams>>, step: WorkflowStep): Promise<string> => {
  const config = parseConfig(env)
  const { STOREFRONT_SITES: sites, STOREFRONT_ASSETS: assets, STOREFRONT_DRAFTS: drafts } = env
  const shopDomain = shopDomainOf(config)
  const github = await githubFor(config)
  // The deliverer starts a run only where all of these exist, so this is a deploy that lost one since.
  if (!config.HYPERDRIVE || !sites || !assets || !drafts || !github || !shopDomain) throw new Error('publish-storefront: unconfigured')
  const repos = storeRepos(github.session(), config.GITHUB_STORE_ORG)
  const api = `https://${config.HOOKS_HOST}`
  const sql = connect(config.HYPERDRIVE)
  // The repair is the platform's cost (SAAS §9.1): the plan's key stands in for it until #275, as in the Store API.
  const provider = config.AI_LOCAL === '1' ? localAiProvider() : config.AI_PROVIDER_KEY ? anthropicProvider(config.AI_PROVIDER_KEY) : null
  const studio = env.STUDIO_SESSION as DurableObjectNamespace<StudioSessionObject> | undefined
  // With GITHUB_LOCAL no store host resolves, so the checks read the build as the edge would (docs/setup/local.md §6.1).
  const probe: EdgeProbe =
    config.GITHUB_LOCAL === '1'
      ? localEdgeProbe({
          sites,
          assets,
          assetHost: shopHost(shopDomain, 'sf-assets'),
          liveBuild: async (host) => {
            const found = await lookupLiveHost(sql, host, { localhost: true, shopDomain })
            return found.kind === 'store' && found.buildId ? { storeId: found.storeId, buildId: found.buildId } : null
          },
        })
      : httpEdgeProbe()
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
  // The asset host on the shop domain (LIVE-SHOP §2).
  const assetOrigin = `https://${shopHost(shopDomain, 'sf-assets')}`
  try {
    const deps = {
      sql,
      sites,
      assets,
      drafts,
      assetOrigin,
      shopDomain,
      mapsFrameOrigin: api,
      dispatch: (repo: string, buildId: string) => repos.dispatchBuild(repo, { build_id: buildId, api }),
      // The stand-in's repos aren't on github.com, so a push there has nothing to fetch and a build no run to ask about.
      ...(config.GITHUB_LOCAL === '1' ? {} : { fetchSource: (repo: string, commit: string) => fetchCommitBundle(config.GITHUB_STORE_ORG, repo, commit), runEnded: repos.runEnded }),
      workflowIntact: async (repo: string, known: string) => {
        const main = await repos.head(repo)
        return main !== null && sameWorkflow(repos, repo, known, main)
      },
      refreshWorkflow: (storeId: string) => refreshWorkflow({ sql, repos, sites, now: () => new Date() }, storeId),
      catalogue: shopCatalogueRecorder(sql, shopDomain, () => new Date(), env.ASSETS ? { library: env.ASSETS, published: assets, origin: assetOrigin } : null),
      now: () => new Date(),
      probe,
      assetHost: shopHost(shopDomain, 'sf-assets'),
      wait,
      push: (input: { storeId: string; buildId: string; version: number; files: RepoFile[]; media: RepoImage[]; mediaRemoved: RemovedImage[] }) =>
        pushToRepo({ sql, repos, now: () => new Date() }, { storeId: input.storeId, key: `publish:${input.buildId}`, reason: { kind: 'publish', version: input.version, buildId: input.buildId }, files: input.files, media: input.media, mediaRemoved: input.mediaRemoved }),
      photoSizes: { published: assets, resize: resizePhoto },
      ...(env.ASSETS ? { repoMedia: { read: repos.themeMedia, files: env.ASSETS } } : {}),
      ...(studio && provider ? { repair: (storeId: string, failing: string[], key: string) => studioForJob(studio, storeId).repair(storeId, { failing, key }, designModel(provider, repairBrief)) } : {}),
    }
    return await runPublish(deps, event.payload, {
      do: (name, work, long) => step.do(name, long ? checksConfig : stepConfig, work),
      waitFor: async (name, type, timeoutMinutes) => {
        await step.waitForEvent(name, { type, timeout: `${timeoutMinutes} minutes` })
      },
    })
  } finally {
    await sql.end()
  }
}

/** One run per publish, started by the `storefront.publish` deliverer. */
export const publishStorefrontWorkflow = (connect: Connect) =>
  class PublishStorefront extends WorkflowEntrypoint<PublishStorefrontEnv, PublishParams> {
    override run(event: Readonly<WorkflowEvent<PublishParams>>, step: WorkflowStep): Promise<string> {
      return runPublishWorkflow(this.env, connect, event, step)
    }
  }
