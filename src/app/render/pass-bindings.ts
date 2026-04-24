import type { BindingResource, WGSLRenderer } from 'wgsl-renderer'
import type { ShaderChannel } from '../types'

interface UpdatePassBindingsParams {
    renderer:             WGSLRenderer
    channels:             ShaderChannel[]
    passOrderIds:         string[]
    liveMetricsEnabled:   boolean
    passBindUpdateCostMs: Map<string, number>
    getChannelResources:  (channel: ShaderChannel) => BindingResource[]
}

export function updatePassBindings(params: UpdatePassBindingsParams) {
    const {
        renderer,
        channels,
        passOrderIds,
        liveMetricsEnabled,
        passBindUpdateCostMs,
        getChannelResources,
    } = params

    passOrderIds.forEach(channelId => {
        const channel = channels.find(item => item.id === channelId)
        const pass = renderer.getPassByName(channelId)

        if (!channel || !pass) {
            return
        }

        if (!liveMetricsEnabled) {
            pass.passResources = getChannelResources(channel)

            return
        }

        const start = performance.now()
        pass.passResources = getChannelResources(channel)
        passBindUpdateCostMs.set(channelId, performance.now() - start)
    })
}
