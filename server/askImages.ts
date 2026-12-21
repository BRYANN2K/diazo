import sharp from 'sharp'
import type Anthropic from '@anthropic-ai/sdk'
import type { AskContext } from '../shared/askContext.ts'
import type { Frame } from '../shared/types.ts'
import { extractAssetIds, getAsset, isStandaloneImage } from './assets.ts'
import { store } from './store.ts'
import { frameImageBlocks } from './tools/frameImages.ts'
import { modelContent } from './tools/registry.ts'

/** The images attached to an ask or an answer, as the first message of a run
 *  carries them to a model that sees images (docs/runs.md, What an ask carries). */

/** the long edge of an image as the model gets it, in pixels */
const IMAGE_EDGE_PX = 1_568

type InputBlock = Anthropic.TextBlockParam | Anthropic.ImageBlockParam

/** The image an attached frame holds, small enough for every provider; a
 *  frame that is not one plain image is rendered as the canvas shows it. */
async function imageOf(frame: Frame): Promise<InputBlock[]> {
  const [assetId] = isStandaloneImage(frame.html) ? extractAssetIds(frame.html) : []
  const asset = assetId ? await getAsset(assetId) : null
  if (!asset) return modelContent(await frameImageBlocks(frame))
  const jpeg = await sharp(asset.buf, { animated: false })
    .rotate()
    .resize({ width: IMAGE_EDGE_PX, height: IMAGE_EDGE_PX, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 85 })
    .toBuffer()
  return [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } }]
}

/** The images attached to these asks and answers, each under its name, for a
 *  model that sees images. One that cannot be read says so: the agent can
 *  still look at its frame. */
export async function contextImages(contexts: readonly (AskContext | undefined)[]): Promise<InputBlock[]> {
  const attached = new Map(contexts.flatMap((context) => context?.attachments ?? []).map((image) => [image.id, image]))
  const blocks = await Promise.all(
    [...attached.values()].map(async ({ id, name }): Promise<InputBlock[]> => {
      const frame = store.getFrame(id)
      if (!frame) return []
      const label = `Attached reference image "${frame.name || name}" (frame ${id}):`
      try {
        return [{ type: 'text', text: label }, ...(await imageOf(frame))]
      } catch (err) {
        console.warn(`[resident] could not read the attached image ${id}`, err)
        return [{ type: 'text', text: `${label} it could not be read here, call screenshot_frame on it.` }]
      }
    }),
  )
  return blocks.flat()
}
