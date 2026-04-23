import type { BindingResource, Uniforms, WGSLRenderer } from 'wgsl-renderer'
import { createWGSLRenderer } from 'wgsl-renderer'
import app_template from './app.html?raw'
import app_css from './app.css?inline'
import { monaco } from './editor/editor-env'
import { type BuiltinUniformName, type UniformChangeDetail, type UniformLayout, calculateUniformLayout, createUniformCode, createUniformValues, getUniformFloatOffset } from './tools/uniform'
import type { ConfirmDialog } from './components/confirm-dialog/confirm-dialog'
import './components/confirm-dialog/confirm-dialog'
import type { UniformSet } from './components/uniforms/uniform'
import './components/uniforms/uniform'
import { BUILTIN_TEXTURES, DEFAULT_BUFFER_SHADER, DEFAULT_IMAGE_SHADER, DEFAULT_NEW_CHANNEL_SHADER, DEFAULT_UNIFORM_CODE, DEFAULT_UNIFORM_LAYOUT, DEFAULT_UNIFORM_NAMES, PROJECT_SCHEMA_VERSION, SHADER_PREFIX } from './app/constants'
import { clearProjectState as clearSavedProjectState, loadProjectState as loadSavedProjectState, persistProjectState as persistSavedProjectState } from './app/project-state'
import { isShaderCompilationError, mapCompilationMessages, parseShaderDiagnostics } from './app/shader-diagnostics'
import type { InputPickerTab, LoadedTexture, OptionalBindingResource, ProjectStateV1, ShaderBuildMeta, ShaderChannel, ShaderDiagnostic, TextureSource } from './app/types'

export class App extends HTMLElement {
    private editor:               monaco.editor.IStandaloneCodeEditor | null = null
    private canvas:               HTMLCanvasElement | null = null
    private compileButton:        HTMLButtonElement | null = null
    private newProjectButton:     HTMLButtonElement | null = null
    private fullShaderButton:     HTMLButtonElement | null = null
    private uniformSet:           UniformSet | null = null
    private channelTabs:          HTMLElement | null = null
    private channelInputs:        HTMLElement | null = null
    private errorPanel:           HTMLElement | null = null
    private errorMessageEl:       HTMLElement | null = null
    private inputPicker:          HTMLElement | null = null
    private inputPickerTitle:     HTMLElement | null = null
    private inputPickerOptions:   HTMLElement | null = null
    private fullShaderViewer:     HTMLElement | null = null
    private fullShaderTitle:      HTMLElement | null = null
    private fullShaderCode:       HTMLElement | null = null
    private textureUploadInput:   HTMLInputElement | null = null
    private confirmDialog:        ConfirmDialog | null = null
    private renderer:             WGSLRenderer | null = null
    private shaderCode = ''
    private uniformCode = DEFAULT_UNIFORM_CODE
    private uniformLayout = DEFAULT_UNIFORM_LAYOUT.layout
    private activeUniformLayout = DEFAULT_UNIFORM_LAYOUT.layout
    private uniformLength = DEFAULT_UNIFORM_LAYOUT.totalFloatCount
    private frameCount = 0
    private shaderResource:       BindingResource[] = []
    private unifroms:             Uniforms | null = null
    private sampler:              GPUSampler | null = null
    private errorMessage:         string | null = null
    private editingInputIndex:    number | null = null
    private activeInputPickerTab: InputPickerTab = 'channels'
    private selectedUniformNames: BuiltinUniformName[] = [...DEFAULT_UNIFORM_NAMES]
    private uploadedTextures:     TextureSource[] = []
    private loadedTextures = new Map<string, LoadedTexture>()
    private shaderBuildMeta = new Map<string, ShaderBuildMeta>()
    private shaderDiagnostics = new Map<string, ShaderDiagnostic[]>()
    private activeChannelId = 'image'
    private channels:             ShaderChannel[] = this.createDefaultChannels()
    private mouse = { x: 0, y: 0, down: 0 }
    private pressedKeys = new Set<string>()
    private keyboard = { keyCode: 0, down: 0, modifiers: 0 }

    constructor() {
        super()
        this.innerHTML = `
        <style>
        ${app_css}
        </style>
        ${app_template}
        `
        this.loadProjectState()
    }

    connectedCallback() {
        this.initEditor()
        this.initControls()
        this.initGPU()
    }

    disconnectedCallback() {
        this.compileButton?.removeEventListener('click', this.handleCompileClick)
        this.newProjectButton?.removeEventListener('click', this.handleNewProjectClick)
        this.fullShaderButton?.removeEventListener('click', this.handleFullShaderClick)
        this.uniformSet?.removeEventListener('uniformchange', this.handleUniformChange)
        this.channelTabs?.removeEventListener('click', this.handleChannelTabClick)
        this.channelInputs?.removeEventListener('click', this.handleChannelInputClick)
        this.inputPicker?.removeEventListener('click', this.handleInputPickerClick)
        this.fullShaderViewer?.removeEventListener('click', this.handleFullShaderViewerClick)
        this.textureUploadInput?.removeEventListener('change', this.handleTextureUploadChange)
        this.canvas?.removeEventListener('pointermove', this.handlePointerMove)
        this.canvas?.removeEventListener('pointerdown', this.handlePointerDown)
        window.removeEventListener('pointerup', this.handlePointerUp)
        window.removeEventListener('keydown', this.handleKeyDown)
        window.removeEventListener('keyup', this.handleKeyUp)
        window.removeEventListener('beforeunload', this.handleBeforeUnload)
        this.persistProjectState()
    }

    private initEditor() {
        const container = this.querySelector('#editor-pane') as HTMLElement
        this.editor = monaco.editor.create(container, {
            value:                this.getActiveChannel()?.code ?? '',
            language:             'wgsl',
            theme:                'vs-dark',
            automaticLayout:      true,
            editContext:          false,
            minimap:              { enabled: false },
            fontSize:             14,
            lineNumbers:          'on',
        })

        // this.editor.onDidChangeModelContent(async() => {
        //     this.reRender()
        // })
        this.editor.onDidChangeModelContent(() => {
            this.saveActiveChannelCode()
            this.persistProjectState()
        })
    }

    private initControls() {
        this.compileButton = this.querySelector('#compile-button')
        this.newProjectButton = this.querySelector('#new-project-button')
        this.fullShaderButton = this.querySelector('#full-shader-button')
        this.uniformSet = this.querySelector<UniformSet>('uniform-set')
        this.channelTabs = this.querySelector('#channel-tabs')
        this.channelInputs = this.querySelector('#channel-inputs')
        this.errorPanel = this.querySelector('#error-panel')
        this.errorMessageEl = this.querySelector('#error-message')
        this.inputPicker = this.querySelector('#input-picker')
        this.inputPickerTitle = this.querySelector('#input-picker-title')
        this.inputPickerOptions = this.querySelector('#input-picker-options')
        this.fullShaderViewer = this.querySelector('#full-shader-viewer')
        this.fullShaderTitle = this.querySelector('#full-shader-title')
        this.fullShaderCode = this.querySelector('#full-shader-code')
        this.textureUploadInput = this.querySelector('#texture-upload-input')
        this.confirmDialog = this.querySelector('#confirm-dialog')
        this.compileButton?.addEventListener('click', this.handleCompileClick)
        this.newProjectButton?.addEventListener('click', this.handleNewProjectClick)
        this.fullShaderButton?.addEventListener('click', this.handleFullShaderClick)
        this.uniformSet?.addEventListener('uniformchange', this.handleUniformChange)
        this.channelTabs?.addEventListener('click', this.handleChannelTabClick)
        this.channelInputs?.addEventListener('click', this.handleChannelInputClick)
        this.inputPicker?.addEventListener('click', this.handleInputPickerClick)
        this.fullShaderViewer?.addEventListener('click', this.handleFullShaderViewerClick)
        this.textureUploadInput?.addEventListener('change', this.handleTextureUploadChange)
        this.uniformSet?.setCheckedUniforms(this.selectedUniformNames)
        this.renderChannelControls()
    }

    private async initGPU() {
        this.canvas = this.querySelector('#gpu-canvas')
        
        if (this.canvas) {
            this.canvas.width = 1000
            this.canvas.height = 1000
            this.renderer = await createWGSLRenderer(this.canvas)
            this.sampler = this.renderer.createSampler()
            this.initInputListeners()
            this.recreateUniforms()
            this.reRender()
        }
    }

    private initInputListeners() {
        this.canvas?.addEventListener('pointermove', this.handlePointerMove)
        this.canvas?.addEventListener('pointerdown', this.handlePointerDown)
        window.addEventListener('pointerup', this.handlePointerUp)
        window.addEventListener('keydown', this.handleKeyDown)
        window.addEventListener('keyup', this.handleKeyUp)
        window.addEventListener('beforeunload', this.handleBeforeUnload)
    }

    private readonly handleCompileClick = () => {
        this.compileShader()
    }

    private readonly handleNewProjectClick = () => {
        void this.confirmResetProject()
    }

    private readonly handleFullShaderClick = () => {
        this.openFullShaderViewer()
    }

    private readonly handleFullShaderViewerClick = (event: Event) => {
        const target = event.target as HTMLElement

        if (target.closest('[data-close-full-shader]')) {
            this.closeFullShaderViewer()
        }
    }

    private readonly handleBeforeUnload = () => {
        this.persistProjectState()
    }

    private readonly handleChannelTabClick = (event: Event) => {
        const target = event.target as HTMLElement

        if (target.closest('[data-add-channel]')) {
            this.addChannel()

            return
        }

        const deleteButton = target.closest<HTMLButtonElement>('[data-delete-channel-id]')

        if (deleteButton?.dataset.deleteChannelId) {
            void this.deleteChannel(deleteButton.dataset.deleteChannelId)

            return
        }

        const tab = target.closest<HTMLButtonElement>('[data-channel-id]')
        const channelId = tab?.dataset.channelId

        if (!channelId || channelId === this.activeChannelId) {
            return
        }

        this.saveActiveChannelCode()
        this.activeChannelId = channelId
        this.editor?.setValue(this.getActiveChannel()?.code ?? '')
        this.renderChannelControls()
        this.renderEditorDiagnostics()
        this.persistProjectState()
    }

    private readonly handleUniformChange = (event: Event) => {
        const customEvent = event as CustomEvent<UniformChangeDetail>
        this.selectedUniformNames = customEvent.detail.uniforms.map(uniform => uniform.name)
        this.uniformCode = customEvent.detail.uniformCode
        this.uniformLayout = customEvent.detail.layout
        this.uniformLength = customEvent.detail.totalFloatCount
        this.persistProjectState()
    }

    private readonly handleChannelInputClick = (event: Event) => {
        const target = event.target as HTMLElement
        const slot = target.closest<HTMLElement>('[data-input-index]')
        const inputIndex = Number(slot?.dataset.inputIndex)

        if (!Number.isInteger(inputIndex)) {
            return
        }

        this.openInputPicker(inputIndex)
    }

    private readonly handleInputPickerClick = (event: Event) => {
        const target = event.target as HTMLElement

        if (target.closest('[data-close-input-picker]')) {
            this.closeInputPicker()

            return
        }

        const tabButton = target.closest<HTMLButtonElement>('[data-input-picker-tab]')

        if (tabButton?.dataset.inputPickerTab) {
            this.activeInputPickerTab = tabButton.dataset.inputPickerTab as InputPickerTab
            this.renderInputPicker()

            return
        }

        if (target.closest('[data-upload-texture]')) {
            this.textureUploadInput?.click()

            return
        }

        const clearButton = target.closest<HTMLButtonElement>('[data-clear-input]')

        if (clearButton) {
            this.setActiveChannelInput(null)

            return
        }

        const sourceButton = target.closest<HTMLButtonElement>('[data-source-channel-id]')

        if (sourceButton?.dataset.sourceChannelId) {
            this.setActiveChannelInput(sourceButton.dataset.sourceChannelId)
        }

        const textureButton = target.closest<HTMLButtonElement>('[data-source-texture-id]')

        if (textureButton?.dataset.sourceTextureId) {
            this.setActiveTextureInput(textureButton.dataset.sourceTextureId)
        }
    }

    private readonly handleTextureUploadChange = async(event: Event) => {
        const input = event.target as HTMLInputElement
        const file = input.files?.[0]

        input.value = ''

        if (!file) {
            return
        }

        try {
            const texture = await this.createUploadedTexture(file)
            this.uploadedTextures = [
                texture,
                ...this.uploadedTextures.filter(item => item.id !== texture.id),
            ]
            this.setActiveTextureInput(texture.id)
            this.persistProjectState()
        }
        catch(err) {
            this.errorMessage = err instanceof Error ? err.message : String(err)
            this.renderErrorMessage()
        }
    }

    private async compileShader() {
        this.saveActiveChannelCode()
        await this.reRender()
    }

    async reRender() {
        if (this.renderer) {
            this.renderer.reset()
            this.errorMessage = null
            this.shaderBuildMeta.clear()
            this.shaderDiagnostics.clear()
            this.renderErrorMessage()
            this.renderEditorDiagnostics()
            this.recreateUniforms()
            await this.loadInputTextures()

            this.channels.forEach(channel => {
                this.renderer!.addPass({
                    name:           channel.id,
                    shaderCode:     this.getShaderCode(channel),
                    resources:      this.getChannelResources(channel),
                    renderToCanvas: channel.id === 'image',
                })
            })

            try {
                await this.renderer.validateShaders()
                this.errorMessage = null
                this.shaderDiagnostics.clear()
                this.renderErrorMessage()
                this.renderEditorDiagnostics()
                this.renderer.loopRender(t => {
                    
                    if (this.unifroms) {
                        this.applyUniformValues(t)
                    }
                })
            }
            catch(e) {
                this.errorMessage = this.mapRenderError(e)
                this.renderErrorMessage()
                this.renderEditorDiagnostics()
                console.error(this.errorMessage)
            }
        }
    }

    private recreateUniforms() {
        if (!this.renderer || this.uniformLength === 0) {
            this.unifroms = null
            this.shaderResource = []
            this.activeUniformLayout = this.uniformLayout

            return
        }

        this.unifroms = this.renderer.createUniforms(this.uniformLength)
        this.shaderResource = [this.unifroms.getBuffer()]
        this.activeUniformLayout = this.uniformLayout
    }

    private getActiveChannel() {
        return this.channels.find(channel => channel.id === this.activeChannelId) ?? null
    }

    private saveActiveChannelCode() {
        const activeChannel = this.getActiveChannel()

        if (!activeChannel || !this.editor) {
            return
        }

        activeChannel.code = this.editor.getValue()
    }

    private renderChannelControls() {
        this.renderChannelTabs()
        this.renderChannelInputs()
    }

    private renderChannelTabs() {
        if (!this.channelTabs) {
            return
        }

        const addButton = document.createElement('button')
        addButton.type = 'button'
        addButton.className = 'add-channel-button'
        addButton.dataset.addChannel = 'true'
        addButton.textContent = '+'
        addButton.setAttribute('aria-label', 'Add channel')

        const tabs = this.channels.map(channel => {
            const button = document.createElement('button')
            button.type = 'button'
            button.className = `channel-tab${channel.id === this.activeChannelId ? ' active' : ''}`
            button.dataset.channelId = channel.id
            button.setAttribute('role', 'tab')
            button.setAttribute('aria-selected', String(channel.id === this.activeChannelId))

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

        this.channelTabs.replaceChildren(addButton, ...tabs)
    }

    private renderChannelInputs() {
        if (!this.channelInputs) {
            return
        }

        const activeChannel = this.getActiveChannel()
        const slots = Array.from({ length: 4 }, (_, index) => {
            const input = activeChannel?.inputs[index] ?? null
            const inputChannel = input?.type === 'channel' ? this.channels.find(channel => channel.id === input.channelId) : null
            const inputTexture = input?.type === 'texture' ? this.getTextureSource(input.textureId) : null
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
            kind.textContent = inputChannel ? 'Render texture' : inputTexture ? this.getTextureKind(inputTexture) : 'No input'

            slot.append(indexLabel, name, kind)

            return slot
        })

        this.channelInputs.replaceChildren(...slots)
    }

    private getShaderCode(channel: ShaderChannel) {
        this.shaderCode = this.buildFullShaderCode(channel)
        this.shaderBuildMeta.set(channel.id, {
            channelId:       channel.id,
            channelName:     channel.name,
            prefixLineCount: this.getInjectedLineCount(channel),
        })

        return this.shaderCode
    }

    private buildFullShaderCode(channel: ShaderChannel) {
        const uniformCode = this.channelUsesUniforms(channel) ? this.uniformCode : ''

        return [
            SHADER_PREFIX,
            uniformCode,
            this.getChannelInputCode(channel),
            channel.code,
        ].filter(Boolean).join('\n')
    }

    private getInjectedLineCount(channel: ShaderChannel) {
        const uniformCode = this.channelUsesUniforms(channel) ? this.uniformCode : ''
        const injectedCode = [
            SHADER_PREFIX,
            uniformCode,
            this.getChannelInputCode(channel),
        ].filter(Boolean).join('\n')

        return injectedCode ? this.countLines(injectedCode) : 0
    }

    private getChannelResources(channel: ShaderChannel): BindingResource[] {
        if (!this.renderer) {
            return this.shaderResource
        }

        const resources: OptionalBindingResource[] = []

        if (this.channelUsesUniforms(channel)) {
            resources[0] = this.shaderResource[0]
        }
        else {
            resources[0] = void 0
        }

        channel.inputs.slice(0, 4).forEach((input, index) => {
            const i = index + 1
            switch (input?.type) {
                case 'channel':
                    resources[i] = this.renderer!.getPassTexture(input.channelId)
                    break
                case 'texture':
                    const texture = this.loadedTextures.get(input.textureId)
        
                    if (texture) {
                        resources[i] = texture.view
                    }
                    break
                default:
                    resources[i] = void 0
                    break
            }
        })

        if (channel.inputs.some(Boolean) && this.sampler) {
            resources[5] = this.sampler
        }

        return resources as BindingResource[]
    }

    private getChannelInputCode(channel: ShaderChannel) {
        const textureBindings = channel.inputs.slice(0, 4)
            .map((input, index) => input
                ? `@group(0) @binding(${index + 1}) var channel${index}: texture_2d<f32>;`
                : '')
            .filter(Boolean)

        if (textureBindings.length === 0) {
            return ''
        }

        return `${textureBindings.join('\n')}
@group(0) @binding(5) var channelSampler: sampler;
`
    }

    private channelUsesUniforms(channel: ShaderChannel) {
        return /\buniforms\b/.test(this.stripWgslComments(channel.code))
    }

    private stripWgslComments(code: string) {
        return code
            .replace(/\/\*[\S\s]*?\*\//g, '')
            .replace(/\/\/.*$/gm, '')
    }

    private addChannel() {
        this.saveActiveChannelCode()

        const channelName = this.getNextChannelName()
        const channel: ShaderChannel = {
            id:     this.createChannelId(channelName),
            name:   channelName,
            code:   DEFAULT_NEW_CHANNEL_SHADER,
            inputs: [],
        }
        const imageIndex = this.channels.findIndex(item => item.id === 'image')

        if (imageIndex === -1) {
            this.channels.push(channel)
        }
        else {
            this.channels.splice(imageIndex, 0, channel)
        }

        this.activeChannelId = channel.id
        this.editor?.setValue(channel.code)
        this.renderChannelControls()
        this.persistProjectState()
    }

    private async deleteChannel(channelId: string) {
        if (channelId === 'image') {
            return
        }

        const channelIndex = this.channels.findIndex(channel => channel.id === channelId)

        if (channelIndex === -1) {
            return
        }

        const channel = this.channels[channelIndex]
        const referenceCount = this.channels.reduce((count, item) => {
            return count + item.inputs.filter(input => input?.type === 'channel' && input.channelId === channelId).length
        }, 0)
        const confirmed = await this.confirmDeleteChannel(channel.name, referenceCount)

        if (!confirmed) {
            return
        }

        this.saveActiveChannelCode()
        this.channels.splice(channelIndex, 1)
        this.shaderDiagnostics.delete(channelId)
        this.shaderBuildMeta.delete(channelId)
        this.channels.forEach(channel => {
            channel.inputs = channel.inputs.map(input => input?.type === 'channel' && input.channelId === channelId ? null : input)
        })

        if (this.activeChannelId === channelId) {
            const nextChannel = this.channels[channelIndex] ?? this.channels[channelIndex - 1] ?? this.channels[0]
            this.activeChannelId = nextChannel?.id ?? 'image'
            this.editor?.setValue(nextChannel?.code ?? '')
        }

        this.renderChannelControls()
        this.renderEditorDiagnostics()
        this.persistProjectState()
    }

    private async confirmResetProject() {
        const confirmed = await this.confirmDialog?.confirm({
            title:       'Create a new project?',
            message:     'This will reset all channels, inputs, uploaded textures, uniforms, and shader code. This action cannot be undone.',
            confirmText: 'Reset Project',
            cancelText:  'Cancel',
        })

        if (!confirmed) {
            return
        }

        this.resetProject()
    }

    private resetProject() {
        this.channels = this.createDefaultChannels()
        this.activeChannelId = 'image'
        this.selectedUniformNames = [...DEFAULT_UNIFORM_NAMES]
        this.applyUniformNames(this.selectedUniformNames)
        this.uploadedTextures = []
        this.loadedTextures.clear()
        this.shaderBuildMeta.clear()
        this.shaderDiagnostics.clear()
        this.errorMessage = null
        this.editingInputIndex = null
        this.activeInputPickerTab = 'channels'
        this.closeInputPicker()
        this.renderErrorMessage()
        this.editor?.setValue(this.getActiveChannel()?.code ?? '')
        this.uniformSet?.setCheckedUniforms(this.selectedUniformNames)
        this.renderChannelControls()
        this.renderEditorDiagnostics()
        clearSavedProjectState()
        this.reRender()
    }

    private createDefaultChannels(): ShaderChannel[] {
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
                inputs: [{ type: 'channel', channelId: 'buffer-a' }],
            },
        ]
    }

    private confirmDeleteChannel(channelName: string, referenceCount: number) {
        const referenceMessage = referenceCount > 0
            ? ` It is used by ${referenceCount} input slot${referenceCount === 1 ? '' : 's'}, and those slots will be cleared.`
            : ''

        return this.confirmDialog?.confirm({
            title:       `Delete ${channelName}?`,
            message:     `This will permanently remove the channel and its shader code.${referenceMessage}`,
            confirmText: 'Delete',
            cancelText:  'Cancel',
        }) ?? Promise.resolve(false)
    }

    private openInputPicker(inputIndex: number) {
        this.saveActiveChannelCode()
        this.editingInputIndex = inputIndex
        this.renderInputPicker()
        this.inputPicker?.classList.remove('hidden')
    }

    private closeInputPicker() {
        this.editingInputIndex = null
        this.inputPicker?.classList.add('hidden')
    }

    private openFullShaderViewer() {
        this.saveActiveChannelCode()

        const channel = this.getActiveChannel()

        if (!channel || !this.fullShaderViewer || !this.fullShaderTitle || !this.fullShaderCode) {
            return
        }

        this.fullShaderTitle.textContent = `${channel.name} Full WGSL`
        this.fullShaderCode.textContent = this.buildFullShaderCode(channel)
        this.fullShaderViewer.classList.remove('hidden')
    }

    private closeFullShaderViewer() {
        this.fullShaderViewer?.classList.add('hidden')
    }

    private renderInputPicker() {
        if (!this.inputPickerTitle || !this.inputPickerOptions || this.editingInputIndex === null) {
            return
        }

        const activeChannel = this.getActiveChannel()
        const selectedInput = activeChannel?.inputs[this.editingInputIndex] ?? null

        this.inputPickerTitle.textContent = `Channel ${this.editingInputIndex}`
        this.renderInputPickerTabs()

        const emptyButton = this.createInputSourceButton({
            active: !selectedInput,
            kind:   'No input',
            name:   'Empty',
        })
        emptyButton.dataset.clearInput = 'true'
        emptyButton.classList.add('empty-source')

        if (this.activeInputPickerTab === 'textures') {
            const uploadButton = this.createInputSourceButton({
                active: false,
                kind:   'Local image',
                name:   'Upload Texture',
            })
            uploadButton.dataset.uploadTexture = 'true'
            uploadButton.classList.add('upload-source')

            const textureButtons = this.getTextureSources().map(texture => {
                const button = this.createInputSourceButton({
                    active:     selectedInput?.type === 'texture' && selectedInput.textureId === texture.id,
                    kind:       this.getTextureKind(texture),
                    name:       texture.name,
                    previewUrl: texture.url,
                })
                button.dataset.sourceTextureId = texture.id

                return button
            })

            this.inputPickerOptions.replaceChildren(emptyButton, uploadButton, ...textureButtons)

            return
        }

        const selectableChannels = this.channels.filter(channel => channel.id !== this.activeChannelId && channel.id !== 'image')
        const channelButtons = selectableChannels.map(channel => {
            const button = this.createInputSourceButton({
                active: selectedInput?.type === 'channel' && selectedInput.channelId === channel.id,
                kind:   'Render texture',
                name:   channel.name,
            })
            button.dataset.sourceChannelId = channel.id

            return button
        })

        this.inputPickerOptions.replaceChildren(emptyButton, ...channelButtons)
    }

    private renderInputPickerTabs() {
        this.inputPicker?.querySelectorAll<HTMLButtonElement>('[data-input-picker-tab]').forEach(button => {
            button.classList.toggle('active', button.dataset.inputPickerTab === this.activeInputPickerTab)
        })
    }

    private createInputSourceButton(options: { active: boolean, kind: string, name: string, previewUrl?: string }) {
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

    private setActiveChannelInput(channelId: string | null) {
        if (this.editingInputIndex === null) {
            return
        }

        const activeChannel = this.getActiveChannel()

        if (!activeChannel) {
            return
        }

        activeChannel.inputs[this.editingInputIndex] = channelId ? { type: 'channel', channelId } : null
        this.renderChannelInputs()
        this.closeInputPicker()
        this.persistProjectState()
    }

    private setActiveTextureInput(textureId: string) {
        if (this.editingInputIndex === null) {
            return
        }

        const activeChannel = this.getActiveChannel()

        if (!activeChannel || !this.getTextureSource(textureId)) {
            return
        }

        activeChannel.inputs[this.editingInputIndex] = { type: 'texture', textureId }
        this.renderChannelInputs()
        this.closeInputPicker()
        this.persistProjectState()
    }

    private getTextureSources() {
        return [...BUILTIN_TEXTURES, ...this.uploadedTextures]
    }

    private getTextureSource(textureId: string) {
        return this.getTextureSources().find(texture => texture.id === textureId) ?? null
    }

    private getTextureKind(texture: TextureSource) {
        const size = texture.width && texture.height ? ` ${texture.width}x${texture.height}` : ''

        return `${texture.id.startsWith('builtin:') ? 'Built-in texture' : 'Uploaded texture'}${size}`
    }

    private async loadInputTextures() {
        if (!this.renderer) {
            return
        }

        const textureIds = new Set<string>()
        this.channels.forEach(channel => {
            channel.inputs.forEach(input => {
                if (input?.type === 'texture') {
                    textureIds.add(input.textureId)
                }
            })
        })

        await Promise.all([...textureIds].map(textureId => this.loadTexture(textureId)))
    }

    private async loadTexture(textureId: string) {
        if (!this.renderer || this.loadedTextures.has(textureId)) {
            return
        }

        const source = this.getTextureSource(textureId)

        if (!source) {
            return
        }

        const texture = await this.renderer.loadImageTexture(source.url)
        const hydratedSource = {
            ...source,
            width:  texture.width,
            height: texture.height,
        }

        this.hydrateTextureSource(hydratedSource)
        this.loadedTextures.set(textureId, {
            source: hydratedSource,
            view:   texture.texture.createView(),
        })
    }

    private hydrateTextureSource(source: TextureSource) {
        if (source.id.startsWith('builtin:')) {
            return
        }

        this.uploadedTextures = this.uploadedTextures.map(texture => texture.id === source.id ? source : texture)
    }

    private async createUploadedTexture(file: File): Promise<TextureSource> {
        const url = await this.readFileAsDataUrl(file)
        const dimensions = await this.getImageDimensions(url)

        return {
            id:     `upload:${crypto.randomUUID()}`,
            name:   file.name,
            url,
            ...dimensions,
        }
    }

    private readFileAsDataUrl(file: File) {
        return new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.addEventListener('load', () => {
                if (typeof reader.result === 'string') {
                    resolve(reader.result)
                }
                else {
                    reject(new Error('Failed to read image file.'))
                }
            })
            reader.addEventListener('error', () => reject(reader.error ?? new Error('Failed to read image file.')))
            reader.readAsDataURL(file)
        })
    }

    private getImageDimensions(url: string) {
        return new Promise<{ width: number, height: number }>((resolve, reject) => {
            const image = new Image()
            image.addEventListener('load', () => resolve({
                width:  image.naturalWidth,
                height: image.naturalHeight,
            }))
            image.addEventListener('error', () => reject(new Error('Failed to load image dimensions.')))
            image.src = url
        })
    }

    private loadProjectState() {
        const state = loadSavedProjectState()

        if (!state) {
            return
        }

        this.channels = state.channels
        this.activeChannelId = state.activeChannelId
        this.uploadedTextures = state.textures ?? []
        this.applyUniformNames(state.uniforms)
    }

    private persistProjectState() {
        this.saveActiveChannelCode()

        const state: ProjectStateV1 = {
            version:         PROJECT_SCHEMA_VERSION,
            activeChannelId: this.activeChannelId,
            uniforms:        this.selectedUniformNames,
            textures:        this.uploadedTextures,
            channels:        this.channels.map(channel => ({
                id:     channel.id,
                name:   channel.name,
                code:   channel.code,
                inputs: [...channel.inputs],
            })),
        }

        persistSavedProjectState(state)
    }

    private applyUniformNames(names: BuiltinUniformName[]) {
        this.selectedUniformNames = names
        const uniforms = createUniformValues(names)
        const layout = calculateUniformLayout(uniforms)
        this.uniformCode = createUniformCode(uniforms)
        this.uniformLayout = layout.layout
        this.uniformLength = layout.totalFloatCount
    }

    private getNextChannelName() {
        const usedNames = new Set(this.channels.map(channel => channel.name))

        for (let i = 0; i < 26; i++) {
            const name = `Buffer ${String.fromCharCode(65 + i)}`

            if (!usedNames.has(name)) {
                return name
            }
        }

        return `Channel ${this.channels.length + 1}`
    }

    private createChannelId(name: string) {
        const baseId = name.toLowerCase().replace(/\s+/g, '-')
        let id = baseId
        let index = 2

        while (this.channels.some(channel => channel.id === id)) {
            id = `${baseId}-${index}`
            index++
        }

        return id
    }

    private renderErrorMessage() {
        if (!this.errorPanel || !this.errorMessageEl) {
            return
        }

        this.errorPanel.classList.toggle('hidden', !this.errorMessage)
        this.errorMessageEl.textContent = this.errorMessage ?? ''
    }

    private mapRenderError(error: unknown) {
        this.shaderDiagnostics.clear()

        if (isShaderCompilationError(error)) {
            const diagnostics = mapCompilationMessages(error, this.shaderBuildMeta, this.getMarkerSeverity)

            if (diagnostics.length > 0) {
                return this.applyShaderDiagnostics(diagnostics)
            }

            return error.cause
        }

        const rawMessage = error instanceof Error ? error.message : String(error)
        const diagnostics = parseShaderDiagnostics(rawMessage, this.shaderBuildMeta, this.getMarkerSeverity)

        if (diagnostics.length === 0) {
            return rawMessage
        }

        return this.applyShaderDiagnostics(diagnostics)
    }

    private applyShaderDiagnostics(diagnostics: ShaderDiagnostic[]) {
        diagnostics.forEach(diagnostic => {
            const channelDiagnostics = this.shaderDiagnostics.get(diagnostic.channelId) ?? []
            channelDiagnostics.push(diagnostic)
            this.shaderDiagnostics.set(diagnostic.channelId, channelDiagnostics)
        })

        return diagnostics.map(diagnostic => {
            const location = diagnostic.userLine === null
                ? `${diagnostic.channelName}: generated code ${diagnostic.compiledLine}:${diagnostic.compiledColumn}`
                : `${diagnostic.channelName}: line ${diagnostic.userLine}:${diagnostic.userColumn}`

            return `${location} - ${diagnostic.message}`
        }).join('\n')
    }

    private renderEditorDiagnostics() {
        const model = this.editor?.getModel()

        if (!model) {
            return
        }

        const markers = (this.shaderDiagnostics.get(this.activeChannelId) ?? [])
            .filter(diagnostic => diagnostic.userLine !== null)
            .map(diagnostic => {
                const lineNumber = Math.min(Math.max(diagnostic.userLine!, 1), model.getLineCount())
                const lineLength = model.getLineMaxColumn(lineNumber)
                const startColumn = Math.min(Math.max(diagnostic.userColumn, 1), lineLength)

                return {
                    severity:          diagnostic.severity,
                    message:           diagnostic.message,
                    startLineNumber:   lineNumber,
                    startColumn,
                    endLineNumber:     lineNumber,
                    endColumn:         Math.max(startColumn + 1, lineLength),
                    source:            'WGSLab',
                }
            })

        monaco.editor.setModelMarkers(model, 'wgslab', markers)
    }

    private getMarkerSeverity(severityText: string) {
        if (severityText === 'warning') {
            return monaco.MarkerSeverity.Warning
        }

        if (severityText === 'info') {
            return monaco.MarkerSeverity.Info
        }

        return monaco.MarkerSeverity.Error
    }

    private countLines(code: string) {
        return code.split(/\r\n|\r|\n/).length
    }

    private readonly handlePointerMove = (event: PointerEvent) => {
        this.updateMousePosition(event)
    }

    private readonly handlePointerDown = (event: PointerEvent) => {
        this.mouse.down = 1
        this.updateMousePosition(event)
        this.canvas?.setPointerCapture(event.pointerId)
    }

    private readonly handlePointerUp = (event: PointerEvent) => {
        this.mouse.down = 0
        this.updateMousePosition(event)
    }

    private readonly handleKeyDown = (event: KeyboardEvent) => {
        this.pressedKeys.add(event.code)
        this.updateKeyboardState(event, 1)
    }

    private readonly handleKeyUp = (event: KeyboardEvent) => {
        this.pressedKeys.delete(event.code)
        this.updateKeyboardState(event, 0)
    }

    private updateMousePosition(event: PointerEvent) {
        if (!this.canvas) {
            return
        }

        const rect = this.canvas.getBoundingClientRect()

        // const scaleX = this.canvas.width / rect.width
        // const scaleY = this.canvas.height / rect.height
        
        this.mouse.x = (event.clientX - rect.left) / rect.width
        this.mouse.y = 1 - (rect.bottom - event.clientY) / rect.height
    }

    private updateKeyboardState(event: KeyboardEvent, down: number) {
        this.keyboard.keyCode = event.keyCode
        this.keyboard.down = down
        this.keyboard.modifiers = this.getModifierMask(event)
    }

    private getModifierMask(event: KeyboardEvent) {
        return Number(event.shiftKey)
            | Number(event.ctrlKey) << 1
            | Number(event.altKey) << 2
            | Number(event.metaKey) << 3
    }

    private applyUniformValues(t: number) {
        if (!this.unifroms) {
            return
        }

        this.setUniformValue('time', [t / 1000])
        this.setUniformValue('frame', [this.frameCount])
        this.setUniformValue('resolution', [this.canvas?.width ?? 0, this.canvas?.height ?? 0])
        this.setUniformValue('mouse', [this.mouse.x, this.mouse.y, this.mouse.down])
        this.setUniformValue('keyboard', [
            this.keyboard.keyCode,
            this.keyboard.down,
            this.pressedKeys.size,
            this.keyboard.modifiers,
        ])
        this.unifroms.apply()
    }

    private setUniformValue(name: UniformLayout['name'], values: number[]) {
        const offset = getUniformFloatOffset(this.activeUniformLayout, name)

        if (!this.unifroms || offset === null) {
            return
        }

        values.forEach((value, index) => {
            this.unifroms!.values[offset + index] = value
        })
    }

}

customElements.define('wgsl-app', App)
