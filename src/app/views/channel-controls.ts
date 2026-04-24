import type { ShaderChannel, TextureSource } from '../types'

interface RenderChannelInputsParams {
    container:        HTMLElement
    activeChannel:    ShaderChannel | null
    channels:         ShaderChannel[]
    getTextureSource: (textureId: string) => TextureSource | null | undefined
    getTextureKind:   (texture: TextureSource) => string
}

export function renderChannelTabs(container: HTMLElement, channels: ShaderChannel[], activeChannelId: string) {
    const addButton = document.createElement('button')
    addButton.type = 'button'
    addButton.className = 'add-channel-button'
    addButton.dataset.addChannel = 'true'
    addButton.textContent = '+'
    addButton.setAttribute('aria-label', 'Add channel')

    const tabs = channels.map(channel => {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = `channel-tab${channel.id === activeChannelId ? ' active' : ''}`
        button.dataset.channelId = channel.id
        button.setAttribute('role', 'tab')
        button.setAttribute('aria-selected', String(channel.id === activeChannelId))

        const label = document.createElement('span')
        label.className = 'channel-tab-label'
        label.textContent = channel.name
        button.append(label)

        if (channel.id !== 'image') {
            const deleteButton = document.createElement('span')
            deleteButton.className = 'delete-channel-button'
            deleteButton.dataset.deleteChannelId = channel.id
            deleteButton.textContent = '×'
            deleteButton.setAttribute('aria-label', `Delete ${channel.name}`)
            deleteButton.setAttribute('role', 'button')
            button.append(deleteButton)
        }

        return button
    })

    container.replaceChildren(addButton, ...tabs)
}

export function renderChannelInputs(params: RenderChannelInputsParams) {
    const { container, activeChannel, channels, getTextureSource, getTextureKind } = params
    const slots = Array.from({ length: 4 }, (_, index) => {
        const input = activeChannel?.inputs[index] ?? null
        const inputChannel = input?.type === 'channel'
            ? channels.find(channel => channel.id === input.channelId)
            : null
        const inputTexture = input?.type === 'texture' ? getTextureSource(input.textureId) : null
        const slot = document.createElement('div')
        slot.className = `channel-input-slot${inputChannel || inputTexture ? '' : ' empty'}`
        slot.dataset.inputIndex = String(index)

        const indexLabel = document.createElement('span')
        indexLabel.className = 'channel-input-index'
        indexLabel.textContent = `Channel ${index}`

        const name = document.createElement('div')
        name.className = 'channel-input-name'
        name.textContent = inputChannel?.name ?? inputTexture?.name ?? 'Empty'

        const kind = document.createElement('div')
        kind.className = 'channel-input-kind'
        kind.textContent = inputChannel
            ? input?.type === 'channel' && input.timing === 'previous'
                ? 'Render texture / Prev frame'
                : 'Render texture / Current'
            : inputTexture ? getTextureKind(inputTexture) : 'No input'

        slot.append(indexLabel, name, kind)

        return slot
    })

    container.replaceChildren(...slots)
}
