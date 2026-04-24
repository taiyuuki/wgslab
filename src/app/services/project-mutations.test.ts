import { describe, expect, it } from 'vitest'
import {
    countChannelReferences,
    createChannelId,
    createDefaultChannels,
    formatCycle,
    getNextActiveChannelAfterDelete,
    getNextChannelName,
    insertChannelBeforeImage,
    removeChannelAndClearReferences,
    setChannelInput,
    setTextureInput,
    withImageLast,
} from './project-mutations'

describe('project-mutations', () => {
    it('creates default channels with image depending on buffer-a', () => {
        const channels = createDefaultChannels()

        expect(channels).toHaveLength(2)
        expect(channels[0].id).toBe('buffer-a')
        expect(channels[1].id).toBe('image')
        expect(channels[1].inputs[0]).toEqual({
            type:      'channel',
            channelId: 'buffer-a',
            timing:    'current',
        })
    })

    it('gets next channel name and unique id', () => {
        const channels = createDefaultChannels()
        channels.push({
            id:     'buffer-b',
            name:   'Buffer B',
            code:   '',
            inputs: [],
        })

        expect(getNextChannelName(channels)).toBe('Buffer C')
        expect(createChannelId('Buffer A', channels)).toBe('buffer-a-2')
    })

    it('inserts new channel before image', () => {
        const channels = createDefaultChannels()
        const next = insertChannelBeforeImage(channels, {
            id:     'buffer-b',
            name:   'Buffer B',
            code:   '',
            inputs: [],
        })

        expect(next.map(channel => channel.id)).toEqual(['buffer-a', 'buffer-b', 'image'])
    })

    it('counts references and removes channel with input cleanup', () => {
        const channels = [
            {
                id:     'buffer-a',
                name:   'Buffer A',
                code:   '',
                inputs: [{ type: 'channel', channelId: 'buffer-b', timing: 'current' } as const],
            },
            {
                id:     'buffer-b',
                name:   'Buffer B',
                code:   '',
                inputs: [{ type: 'channel', channelId: 'buffer-a', timing: 'current' } as const],
            },
            {
                id:     'image',
                name:   'Image',
                code:   '',
                inputs: [{ type: 'channel', channelId: 'buffer-b', timing: 'current' } as const],
            },
        ]

        expect(countChannelReferences(channels, 'buffer-b')).toBe(2)
        const removed = removeChannelAndClearReferences(channels, 'buffer-b')
        expect(removed).not.toBeNull()
        expect(removed!.channels.map(channel => channel.id)).toEqual(['buffer-a', 'image'])
        expect(removed!.channels[0].inputs[0]).toBeNull()
        expect(removed!.channels[1].inputs[0]).toBeNull()
        expect(getNextActiveChannelAfterDelete(removed!.channels, removed!.channelIndex)).toBe('image')
    })

    it('sets channel and texture inputs for active channel', () => {
        const channels = createDefaultChannels()
        const withChannelInput = setChannelInput(channels, 'image', 1, 'buffer-a', 'previous')
        expect(withChannelInput).not.toBeNull()
        expect(withChannelInput![1].inputs[1]).toEqual({
            type:      'channel',
            channelId: 'buffer-a',
            timing:    'previous',
        })

        const withTextureInput = setTextureInput(withChannelInput!, 'image', 2, 'builtin:noise')
        expect(withTextureInput).not.toBeNull()
        expect(withTextureInput![1].inputs[2]).toEqual({
            type:      'texture',
            textureId: 'builtin:noise',
        })
    })

    it('orders image last and formats cycles by channel names', () => {
        expect(withImageLast(['image', 'buffer-b', 'buffer-a'])).toEqual(['buffer-b', 'buffer-a', 'image'])

        const channels = [
            { id: 'buffer-a', name: 'Buffer A', code: '', inputs: [] },
            { id: 'buffer-b', name: 'Buffer B', code: '', inputs: [] },
            { id: 'image', name: 'Image', code: '', inputs: [] },
        ]
        expect(formatCycle(['buffer-a', 'buffer-b', 'buffer-a'], channels)).toBe('Buffer A -> Buffer B -> Buffer A')
    })
})
