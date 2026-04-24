import type { ShaderChannel } from './types'

export interface ChannelScheduleResult {
    order: string[]
    cycle: string[] | null
}

export function buildChannelSchedule(channels: ShaderChannel[]): ChannelScheduleResult {
    const channelIds = new Set(channels.map(channel => channel.id))
    const adjacency = new Map<string, Set<string>>()
    const indegree = new Map<string, number>()

    channels.forEach(channel => {
        adjacency.set(channel.id, new Set())
        indegree.set(channel.id, 0)
    })

    channels.forEach(channel => {
        channel.inputs.forEach(input => {
            if (input?.type !== 'channel' || input.timing !== 'current' || !channelIds.has(input.channelId)) {
                return
            }

            const edges = adjacency.get(input.channelId)

            if (!edges || edges.has(channel.id)) {
                return
            }

            edges.add(channel.id)
            indegree.set(channel.id, (indegree.get(channel.id) ?? 0) + 1)
        })
    })

    const queue = channels.filter(channel => (indegree.get(channel.id) ?? 0) === 0).map(channel => channel.id)
    const order: string[] = []

    while (queue.length > 0) {
        const id = queue.shift()!
        order.push(id)
        const neighbors = adjacency.get(id)

        if (!neighbors) {
            continue
        }

        neighbors.forEach(neighbor => {
            const next = (indegree.get(neighbor) ?? 0) - 1
            indegree.set(neighbor, next)

            if (next === 0) {
                queue.push(neighbor)
            }
        })
    }

    if (order.length === channels.length) {
        return { order, cycle: null }
    }

    const cycle = findCycle(channels, channelIds)

    return { order: [], cycle }
}

function findCycle(channels: ShaderChannel[], channelIds: Set<string>) {
    const state = new Map<string, 'visiting' | 'done'>()
    const stack: string[] = []
    const cycle: string[] = []

    const visit = (id: string): boolean => {
        state.set(id, 'visiting')
        stack.push(id)
        const channel = channels.find(item => item.id === id)

        if (!channel) {
            stack.pop()
            state.set(id, 'done')

            return false
        }

        for (const input of channel.inputs) {
            if (input?.type !== 'channel' || input.timing !== 'current' || !channelIds.has(input.channelId)) {
                continue
            }

            const nextState = state.get(input.channelId)

            if (nextState === 'visiting') {
                const start = stack.indexOf(input.channelId)
                cycle.push(...stack.slice(start), input.channelId)

                return true
            }

            if (nextState !== 'done' && visit(input.channelId)) {
                return true
            }
        }

        stack.pop()
        state.set(id, 'done')

        return false
    }

    for (const channel of channels) {
        if (state.has(channel.id)) {
            continue
        }

        if (visit(channel.id)) {
            return cycle
        }
    }

    return null
}
