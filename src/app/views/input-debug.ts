import type { ChannelShaderRequirements, ShaderChannel, ShaderChannelInputSlot, TextureSource } from '../types'

interface InputDebugPanelParams {
    root:                        HTMLElement
    activeChannel:               ShaderChannel | null
    channels:                    ShaderChannel[]
    compiledChannelRequirements: Map<string, ChannelShaderRequirements>
    passOrderIds:                string[]
    inputDebugCollapsed:         boolean
    liveMetricsEnabled:          boolean
    canvasWidth:                 number
    canvasHeight:                number
    getChannelName:              (channelId: string) => string
    getTextureSource:            (textureId: string) => TextureSource | null | undefined
    getInputResolution:          (input: ShaderChannelInputSlot, canvasWidth: number, canvasHeight: number) => { width: number, height: number }
    describeChannelInputs:       (channel: ShaderChannel, canvasWidth: number, canvasHeight: number) => string
}

interface RefreshLiveMetricsParams {
    root:                 HTMLElement | null
    inputDebugCollapsed:  boolean
    liveMetricsEnabled:   boolean
    nowMs:                number
    lastRefreshMs:        number
    passOrderIds:         string[]
    passBindUpdateCostMs: Map<string, number>
    frameCount:           number
    lastFrameCpuSubmitMs: number
    force?:               boolean
}

export function renderInputDebugPanel(params: InputDebugPanelParams) {
    const {
        root,
        activeChannel,
        channels,
        compiledChannelRequirements,
        passOrderIds,
        inputDebugCollapsed,
        liveMetricsEnabled,
        canvasWidth,
        canvasHeight,
        getChannelName,
        getTextureSource,
        getInputResolution,
        describeChannelInputs,
    } = params

    if (!activeChannel) {
        root.classList.add('empty')
        root.replaceChildren()

        return
    }

    const requirements = compiledChannelRequirements.get(activeChannel.id)
    const header = document.createElement('button')
    header.type = 'button'
    header.className = 'input-debug-header'
    header.dataset.inputDebugToggle = 'true'
    const titleWrap = document.createElement('span')
    titleWrap.className = 'input-debug-title-wrap'
    const title = document.createElement('span')
    title.className = 'input-debug-title'
    title.textContent = `Input Debug · ${activeChannel.name}`
    const chip = document.createElement('span')
    chip.className = 'input-debug-chip'
    chip.textContent = requirements ? 'Compiled' : 'Not compiled'
    titleWrap.append(title, chip)
    const toggleIcon = document.createElement('span')
    toggleIcon.className = `input-debug-toggle-icon${inputDebugCollapsed ? ' collapsed' : ''}`
    toggleIcon.textContent = '▾'
    header.append(titleWrap, toggleIcon)

    const body = document.createElement('div')
    body.className = `input-debug-body${inputDebugCollapsed ? ' collapsed' : ''}`
    const subtitle = document.createElement('div')
    subtitle.className = 'input-debug-subtitle'
    subtitle.textContent = requirements
        ? `Compiled snapshot · iChannelTime: ${requirements.usesIChannelTime ? 'on' : 'off'}, iChannelResolution: ${requirements.usesIChannelResolution ? 'on' : 'off'}`
        : 'Not compiled yet. Click Compile to refresh runtime bindings.'

    const grid = document.createElement('div')
    grid.className = 'input-debug-grid'

    for (let i = 0; i < 4; i++) {
        const input = activeChannel.inputs[i] ?? null
        const card = document.createElement('div')
        card.className = 'input-debug-card'
        card.dataset.inputDebugIndex = String(i)
        const heading = document.createElement('strong')
        heading.textContent = `Binding ${i + 1} · Channel ${i}`
        const source = document.createElement('span')
        const size = document.createElement('span')
        const resolution = getInputResolution(input, canvasWidth, canvasHeight)

        if (!input) {
            source.textContent = 'Source: empty'
        }
        else if (input.type === 'channel') {
            const sourceChannel = channels.find(item => item.id === input.channelId)
            source.textContent = `Source: ${sourceChannel?.name ?? input.channelId} (${input.timing})`
        }
        else {
            const texture = getTextureSource(input.textureId)
            source.textContent = `Source: ${texture?.name ?? input.textureId} (texture)`
        }

        size.textContent = `Resolution: ${resolution.width} x ${resolution.height}`
        card.append(heading, source, size)
        grid.append(card)
    }

    body.append(subtitle, grid)
    body.append(createFrameGraphSection(
        passOrderIds,
        channels,
        compiledChannelRequirements,
        canvasWidth,
        canvasHeight,
        getChannelName,
        describeChannelInputs,
    ))
    body.append(createLiveMetricsSection(passOrderIds, liveMetricsEnabled, getChannelName))
    root.classList.remove('empty')
    root.replaceChildren(header, body)
}

export function refreshLiveMetricsDom(params: RefreshLiveMetricsParams) {
    const {
        root,
        inputDebugCollapsed,
        liveMetricsEnabled,
        nowMs,
        force = false,
        lastRefreshMs,
        passOrderIds,
        passBindUpdateCostMs,
        frameCount,
        lastFrameCpuSubmitMs,
    } = params

    if (!root || inputDebugCollapsed || !liveMetricsEnabled) {
        return lastRefreshMs
    }

    if (!force && nowMs - lastRefreshMs < 250) {
        return lastRefreshMs
    }

    const liveMetricsRoot = root.querySelector<HTMLElement>('[data-live-metrics-root]')

    if (!liveMetricsRoot) {
        return lastRefreshMs
    }

    const summary = liveMetricsRoot.querySelector<HTMLElement>('[data-live-metrics-summary]')

    if (summary) {
        const bindTotal = passOrderIds.reduce((total, channelId) => total + (passBindUpdateCostMs.get(channelId) ?? 0), 0)
        summary.textContent = `Frame #${frameCount} · submit ${lastFrameCpuSubmitMs.toFixed(3)} ms · bind total ${bindTotal.toFixed(3)} ms`
    }

    passOrderIds.forEach(channelId => {
        const cell = liveMetricsRoot.querySelector<HTMLElement>(`[data-live-pass-bind-ms="${channelId}"]`)

        if (!cell) {
            return
        }

        const bindMs = passBindUpdateCostMs.get(channelId) ?? 0
        cell.textContent = `bind ${bindMs.toFixed(3)} ms`
    })

    return nowMs
}

function createFrameGraphSection(
    passOrderIds: string[],
    channels: ShaderChannel[],
    compiledChannelRequirements: Map<string, ChannelShaderRequirements>,
    canvasWidth: number,
    canvasHeight: number,
    getChannelName: (channelId: string) => string,
    describeChannelInputs: (channel: ShaderChannel, canvasWidth: number, canvasHeight: number) => string,
) {
    const section = document.createElement('section')
    section.className = 'input-debug-section'
    const heading = document.createElement('div')
    heading.className = 'input-debug-section-title'
    heading.textContent = 'Frame Graph'
    const content = document.createElement('div')
    content.className = 'input-debug-section-content'

    if (passOrderIds.length === 0) {
        content.textContent = 'No compiled pass graph yet.'
        section.append(heading, content)

        return section
    }

    const flow = document.createElement('div')
    flow.className = 'frame-graph-flow'
    flow.textContent = passOrderIds.map(channelId => getChannelName(channelId)).join(' → ')
    const list = document.createElement('div')
    list.className = 'frame-graph-list'

    passOrderIds.forEach(channelId => {
        const channel = channels.find(item => item.id === channelId)

        if (!channel) {
            return
        }

        const row = document.createElement('div')
        row.className = 'frame-pass-row'
        const name = document.createElement('strong')
        name.textContent = channel.name
        const uniforms = compiledChannelRequirements.get(channel.id)
        const tags = document.createElement('span')
        tags.textContent = uniforms
            ? `U:${uniforms.usesUniforms ? 'on' : 'off'} · t:${uniforms.usesIChannelTime ? 'on' : 'off'} · res:${uniforms.usesIChannelResolution ? 'on' : 'off'}`
            : 'Not compiled'
        const resolution = document.createElement('span')
        resolution.textContent = `Output: ${canvasWidth} x ${canvasHeight}`
        const inputs = document.createElement('span')
        inputs.textContent = describeChannelInputs(channel, canvasWidth, canvasHeight)
        row.append(name, tags, resolution, inputs)
        list.append(row)
    })

    content.append(flow, list)
    section.append(heading, content)

    return section
}

function createLiveMetricsSection(
    passOrderIds: string[],
    liveMetricsEnabled: boolean,
    getChannelName: (channelId: string) => string,
) {
    const section = document.createElement('section')
    section.className = 'input-debug-section'
    section.dataset.liveMetricsRoot = 'true'
    const headingRow = document.createElement('div')
    headingRow.className = 'live-metrics-header'
    const heading = document.createElement('div')
    heading.className = 'input-debug-section-title'
    heading.textContent = 'Live Metrics'
    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.className = `input-debug-chip input-debug-chip-button${liveMetricsEnabled ? ' active' : ''}`
    toggle.dataset.liveMetricsToggle = 'true'
    toggle.textContent = liveMetricsEnabled ? 'On' : 'Off'
    headingRow.append(heading, toggle)
    const content = document.createElement('div')
    content.className = 'input-debug-section-content'
    const summary = document.createElement('div')
    summary.className = 'live-metrics-summary'
    summary.dataset.liveMetricsSummary = 'true'

    if (!liveMetricsEnabled) {
        summary.textContent = 'Disabled. Enable to sample frame CPU submit and per-pass bind update costs.'
        content.append(summary)
        section.append(headingRow, content)

        return section
    }

    content.append(summary)

    const list = document.createElement('div')
    list.className = 'live-metrics-list'
    passOrderIds.forEach(channelId => {
        const row = document.createElement('div')
        row.className = 'live-metrics-row'
        const passName = document.createElement('span')
        passName.textContent = getChannelName(channelId)
        const passMetric = document.createElement('span')
        passMetric.dataset.livePassBindMs = channelId
        passMetric.textContent = 'bind 0.000 ms'
        row.append(passName, passMetric)
        list.append(row)
    })
    content.append(list)
    section.append(headingRow, content)

    return section
}
