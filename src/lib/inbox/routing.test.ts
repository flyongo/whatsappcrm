import { describe, expect, it } from 'vitest'
import { selectNextAssignee } from './routing'

describe('chat routing & equal load balancing', () => {
  it('assigns to agent with fewest open chats under equal_load and skips offline/away when online_only', () => {
    const chosen = selectNextAssignee({
      routing: {
        enabled: true,
        strategy: 'equal_load',
        online_only: true,
        reopen_reassign: true,
        custom_rules: [],
      },
      candidates: [
        { user_id: 'u1', availability_status: 'away', open_conversations: 0 },
        { user_id: 'u2', availability_status: 'online', open_conversations: 5 },
        { user_id: 'u3', availability_status: 'online', open_conversations: 2 },
      ],
      context: {},
    })
    expect(chosen).toBe('u3')
  })

  it('honors custom conditional rule before equal_load/round_robin', () => {
    const chosen = selectNextAssignee({
      routing: {
        enabled: true,
        strategy: 'equal_load',
        online_only: false,
        reopen_reassign: true,
        custom_rules: [
          {
            id: 'r1',
            name: 'VIP tag route',
            field: 'tag',
            operator: 'equals',
            value: 'VIP',
            assign_to_user_id: 'u2',
          },
        ],
      },
      candidates: [
        { user_id: 'u1', availability_status: 'online', open_conversations: 0 },
        { user_id: 'u2', availability_status: 'online', open_conversations: 10 },
      ],
      context: { tagNames: ['VIP'] },
    })
    expect(chosen).toBe('u2')
  })
})
