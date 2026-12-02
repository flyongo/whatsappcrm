import { describe, expect, it } from 'vitest'
import { matchInstagramQuickflow } from './fallback'
import { DEFAULT_INSTAGRAM_QUICKFLOWS } from '@/lib/settings/workspace-settings'

describe('Instagram Quickflows matcher', () => {
  it('matches Price Please & Story replies when enabled', () => {
    const cfg = {
      ...DEFAULT_INSTAGRAM_QUICKFLOWS,
      enabled: true,
      price_please_enabled: true,
      story_reply_enabled: true,
    }
    expect(matchInstagramQuickflow(cfg, 'Hey PP please!', 'comment')?.matchedType).toBe('price_please')
    expect(matchInstagramQuickflow(cfg, 'Love this', 'story_reply')?.matchedType).toBe('story_reply')
  })
})
