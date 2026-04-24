import { DEFAULT_BUFFER_SHADER, DEFAULT_IMAGE_SHADER } from '../constants'
import type { ChannelInputTiming, ShaderChannel, ShaderChannelInputSlot } from '../types'

export function createDefaultChannels(): ShaderChannel[] {
    return [
        {
            id:     'buffer-a',
            name:   'Buffer A',
            code:   DEFAULT_BUFFER_SHADER,
            inputs: [],
        },
        {
            id:     'image',
            name:   'Image',
            code:   DEFAULT_IMAGE_SHADER,
            inputs: [{ type: 'channel', channelId: 'buffer-a', timing: 'current' }],
        },
    ]
}

export function getNextChannelName(channels: ShaderChannel[]) {
    const usedNames = new Set(channels.map(channel => channel.name))

    for (let i = 0; i < 26; i++) {
        const name = `Buffer ${String.fromCharCode(65 + i)}`

        if (!usedNames.has(name)) {
            return name
        }
    }

    return `Channel ${channels.length + 1}`
}

export function createChannelId(name: string, channels: ShaderChannel[]) {
    const baseId = name.toLowerCase().replace(/\s+/g, '-')
    let id = baseId
    let index = 2

    while (channels.some(channel => channel.id === id)) {
        id = `${baseId}-${index}`
        index++
    }

    return id
}

export function insertChannelBeforeImage(channels: ShaderChannel[], channel: ShaderChannel): ShaderChannel[] {
    const imageIndex = channels.findIndex(item => item.id === 'image')

    if (imageIndex === -1) {
        return [...channels, channel]
    }

    const nextChannels = [...channels]
    nextChannels.splice(imageIndex, 0, channel)

    return nextChannels
}

export function countChannelReferences(channels: ShaderChannel[], channelId: string) {
    return channels.reduce((count, item) => {
        return count + item.inputs.filter(input => input?.type === 'channel' && input.channelId === channelId).length
    }, 0)
}

export function removeChannelAndClearReferences(channels: ShaderChannel[], channelId: string) {
    const channelIndex = channels.findIndex(channel => channel.id === channelId)

    if (channelIndex === -1) {
        return null
    }

    const removedChannel = channels[channelIndex]
    const remaining = channels.filter(channel => channel.id !== channelId)
    const nextChannels = remaining.map(channel => ({
        ...channel,
        inputs: channel.inputs.map(input => input?.type === 'channel' && input.channelId === channelId ? null : input),
    }))

    return {
        channelIndex,
        removedChannel,
        channels: nextChannels,
    }
}

export function getNextActiveChannelAfterDelete(channels: ShaderChannel[], removedIndex: number, fallbackId = 'image') {
    const nextChannel = channels[removedIndex] ?? channels[removedIndex - 1] ?? channels[0]

    return nextChannel?.id ?? fallbackId
}

export function setChannelInput(
    channels: ShaderChannel[],
    activeChannelId: string,
    inputIndex: number,
    channelId: string | null,
    timing: ChannelInputTiming,
) {
    if (inputIndex < 0 || inputIndex > 3) {
        return null
    }

    const activeChannel = channels.find(channel => channel.id === activeChannelId)

    if (!activeChannel) {
        return null
    }

    const nextInputs = [...activeChannel.inputs]
    nextInputs[inputIndex] = channelId
        ? { type: 'channel', channelId, timing }
        : null

    return channels.map(channel => channel.id === activeChannelId
        ? { ...channel, inputs: nextInputs }
        : channel)
}

export function setTextureInput(
    channels: ShaderChannel[],
    activeChannelId: string,
    inputIndex: number,
    textureId: string,
) {
    if (inputIndex < 0 || inputIndex > 3) {
        return null
    }

    const activeChannel = channels.find(channel => channel.id === activeChannelId)

    if (!activeChannel) {
        return null
    }

    const nextInputs = [...activeChannel.inputs]
    nextInputs[inputIndex] = { type: 'texture', textureId }

    return channels.map(channel => channel.id === activeChannelId
        ? { ...channel, inputs: nextInputs as ShaderChannelInputSlot[] }
        : channel)
}

export function withImageLast(channelIds: string[]) {
    const imageId = 'image'
    const ordered = channelIds.filter(id => id !== imageId)

    if (channelIds.includes(imageId)) {
        ordered.push(imageId)
    }

    return ordered
}

export function formatCycle(cycle: string[], channels: ShaderChannel[]) {
    const idToName = new Map(channels.map(channel => [channel.id, channel.name]))

    return cycle.map(id => idToName.get(id) ?? id).join(' -> ')
}
