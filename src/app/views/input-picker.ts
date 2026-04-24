import type { InputPickerTab, ShaderChannel, TextureSource } from '../types'

interface RenderInputPickerParams {
    inputPicker:          HTMLElement | null
    inputPickerTitle:     HTMLElement
    inputPickerMode:      HTMLElement
    inputPickerOptions:   HTMLElement
    editingInputIndex:    number
    activeInputPickerTab: InputPickerTab
    editingInputTiming:   'current' | 'previous'
    activeChannelId:      string
    activeChannel:        ShaderChannel | null
    channels:             ShaderChannel[]
    textures:             TextureSource[]
    getTextureKind:       (texture: TextureSource) => string
}

export function renderInputPicker(params: RenderInputPickerParams) {
    const {
        inputPicker,
        inputPickerTitle,
        inputPickerMode,
        inputPickerOptions,
        editingInputIndex,
        activeInputPickerTab,
        editingInputTiming,
        activeChannelId,
        activeChannel,
        channels,
        textures,
        getTextureKind,
    } = params

    const selectedInput = activeChannel?.inputs[editingInputIndex] ?? null
    inputPickerTitle.textContent = `Channel ${editingInputIndex}`
    renderInputPickerTabs(inputPicker, activeInputPickerTab)
    inputPickerMode.classList.toggle('hidden', activeInputPickerTab !== 'channels')
    renderInputPickerTiming(inputPickerMode, editingInputTiming)

    const emptyButton = createInputSourceButton({
        active: !selectedInput,
        kind:   'No input',
        name:   'Empty',
    })
    emptyButton.dataset.clearInput = 'true'
    emptyButton.classList.add('empty-source')

    if (activeInputPickerTab === 'textures') {
        const uploadButton = createInputSourceButton({
            active: false,
            kind:   'Local image',
            name:   'Upload Texture',
        })
        uploadButton.dataset.uploadTexture = 'true'
        uploadButton.classList.add('upload-source')

        const textureButtons = textures.map(texture => {
            const button = createInputSourceButton({
                active:     selectedInput?.type === 'texture' && selectedInput.textureId === texture.id,
                kind:       getTextureKind(texture),
                name:       texture.name,
                previewUrl: texture.url,
            })
            button.dataset.sourceTextureId = texture.id

            return button
        })

        inputPickerOptions.replaceChildren(emptyButton, uploadButton, ...textureButtons)

        return
    }

    const selectableChannels = channels.filter(channel => channel.id !== activeChannelId && channel.id !== 'image')
    const channelButtons = selectableChannels.map(channel => {
        const button = createInputSourceButton({
            active: selectedInput?.type === 'channel' && selectedInput.channelId === channel.id,
            kind:   selectedInput?.type === 'channel' && selectedInput.channelId === channel.id
                ? selectedInput.timing === 'previous' ? 'Render texture / Prev frame' : 'Render texture / Current'
                : 'Render texture',
            name: channel.name,
        })
        button.dataset.sourceChannelId = channel.id

        return button
    })

    inputPickerOptions.replaceChildren(emptyButton, ...channelButtons)
}

export function applyInputPickerTiming(
    inputPickerMode: HTMLElement | null,
    editingInputTiming: 'current' | 'previous',
) {
    renderInputPickerTiming(inputPickerMode, editingInputTiming)
}

function renderInputPickerTiming(inputPickerMode: HTMLElement | null, editingInputTiming: 'current' | 'previous') {
    inputPickerMode?.querySelectorAll<HTMLButtonElement>('[data-input-timing]').forEach(button => {
        button.classList.toggle('active', button.dataset.inputTiming === editingInputTiming)
    })
}

function renderInputPickerTabs(inputPicker: HTMLElement | null, activeInputPickerTab: InputPickerTab) {
    inputPicker?.querySelectorAll<HTMLButtonElement>('[data-input-picker-tab]').forEach(button => {
        button.classList.toggle('active', button.dataset.inputPickerTab === activeInputPickerTab)
    })
}

function createInputSourceButton(options: { active: boolean, kind: string, name: string, previewUrl?: string }) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `input-source-card${options.active ? ' active' : ''}`

    if (options.previewUrl) {
        const preview = document.createElement('div')
        preview.className = 'input-source-preview'

        const image = document.createElement('img')
        image.src = options.previewUrl
        image.alt = ''

        preview.append(image)
        button.append(preview)
    }

    const name = document.createElement('span')
    name.className = 'input-source-name'
    name.textContent = options.name

    const kind = document.createElement('span')
    kind.className = 'input-source-kind'
    kind.textContent = options.kind

    button.append(name, kind)

    return button
}
