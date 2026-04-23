import type { BindingResource, Uniforms, WGSLRenderer } from 'wgsl-renderer'
import { createWGSLRenderer } from 'wgsl-renderer'
import app_template from './app.html?raw'
import app_css from './app.css?inline'
import { monaco } from './editor/editor-env'
import { BUILTIN_UNIFORMS, type BuiltinUniformName, type UniformChangeDetail, type UniformLayout, calculateUniformLayout, createUniformCode, createUniformValues, getUniformFloatOffset } from './tools/uniform'
import type { ConfirmDialog } from './components/confirm-dialog/confirm-dialog'
import './components/confirm-dialog/confirm-dialog'
import type { UniformSet } from './components/uniforms/uniform'
import './components/uniforms/uniform'

const PROJECT_STORAGE_KEY = 'wgslab.project.v1'
const PROJECT_SCHEMA_VERSION = 1
const DEFAULT_UNIFORM_NAMES = ['time', 'mouse', 'keyboard'] as const satisfies BuiltinUniformName[]
const DEFAULT_UNIFORMS = createUniformValues(DEFAULT_UNIFORM_NAMES)
const DEFAULT_UNIFORM_LAYOUT = calculateUniformLayout(DEFAULT_UNIFORMS)
const DEFAULT_UNIFORM_CODE = createUniformCode(DEFAULT_UNIFORMS)

const SHADER_PREFIX = `struct VSOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@location(0) p: vec3<f32>) -> VSOut {
    var o: VSOut;
    o.pos = vec4<f32>(p, 1.0);
    o.uv = p.xy * 0.5 + vec2<f32>(0.5, 0.5);
    o.uv.y = 1.0 - o.uv.y;
    return o;
}`

type ShaderChannelInput = { channelId: string }
type ShaderChannelInputSlot = ShaderChannelInput | null
type OptionalBindingResource = BindingResource | undefined

type ShaderChannel = {
    id:     string
    name:   string
    code:   string
    inputs: ShaderChannelInputSlot[]
}

interface ProjectStateV1 {
    version:         1
    activeChannelId: string
    uniforms:        BuiltinUniformName[]
    channels:        ShaderChannel[]
}

export class App extends HTMLElement {
    private editor:               monaco.editor.IStandaloneCodeEditor | null = null
    private canvas:               HTMLCanvasElement | null = null
    private compileButton:        HTMLButtonElement | null = null
    private uniformSet:           UniformSet | null = null
    private channelTabs:          HTMLElement | null = null
    private channelInputs:        HTMLElement | null = null
    private errorPanel:           HTMLElement | null = null
    private errorMessageEl:       HTMLElement | null = null
    private inputPicker:          HTMLElement | null = null
    private inputPickerTitle:     HTMLElement | null = null
    private inputPickerOptions:   HTMLElement | null = null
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
    private selectedUniformNames: BuiltinUniformName[] = [...DEFAULT_UNIFORM_NAMES]
    private activeChannelId = 'image'
    private channels: ShaderChannel[] = [
        {
            id:     'buffer-a',
            name:   'Buffer A',
            code:   this.getDefaultBufferShader(),
            inputs: [],
        },
        {
            id:     'image',
            name:   'Image',
            code:   this.getDefaultImageShader(),
            inputs: [{ channelId: 'buffer-a' }],
        },
    ]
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
        this.uniformSet?.removeEventListener('uniformchange', this.handleUniformChange)
        this.channelTabs?.removeEventListener('click', this.handleChannelTabClick)
        this.channelInputs?.removeEventListener('click', this.handleChannelInputClick)
        this.inputPicker?.removeEventListener('click', this.handleInputPickerClick)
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
        this.uniformSet = this.querySelector<UniformSet>('uniform-set')
        this.channelTabs = this.querySelector('#channel-tabs')
        this.channelInputs = this.querySelector('#channel-inputs')
        this.errorPanel = this.querySelector('#error-panel')
        this.errorMessageEl = this.querySelector('#error-message')
        this.inputPicker = this.querySelector('#input-picker')
        this.inputPickerTitle = this.querySelector('#input-picker-title')
        this.inputPickerOptions = this.querySelector('#input-picker-options')
        this.confirmDialog = this.querySelector('#confirm-dialog')
        this.compileButton?.addEventListener('click', this.handleCompileClick)
        this.uniformSet?.addEventListener('uniformchange', this.handleUniformChange)
        this.channelTabs?.addEventListener('click', this.handleChannelTabClick)
        this.channelInputs?.addEventListener('click', this.handleChannelInputClick)
        this.inputPicker?.addEventListener('click', this.handleInputPickerClick)
        this.uniformSet?.setCheckedUniforms(this.selectedUniformNames)
        this.renderChannelControls()
    }

    private async initGPU() {
        this.canvas = this.querySelector('#gpu-canvas')

        if (this.canvas) {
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

        const clearButton = target.closest<HTMLButtonElement>('[data-clear-input]')

        if (clearButton) {
            this.setActiveChannelInput(null)

            return
        }

        const sourceButton = target.closest<HTMLButtonElement>('[data-source-channel-id]')

        if (sourceButton?.dataset.sourceChannelId) {
            this.setActiveChannelInput(sourceButton.dataset.sourceChannelId)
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
            this.renderErrorMessage()
            this.recreateUniforms()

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
                this.renderErrorMessage()
                this.renderer.loopRender(t => {
                    
                    if (this.unifroms) {
                        this.applyUniformValues(t)
                    }
                })
            }
            catch(err) {
                const errorMessage = err instanceof Error ? err.message : String(err)
                this.errorMessage = errorMessage
                this.renderErrorMessage()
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
            const inputChannel = input ? this.channels.find(channel => channel.id === input.channelId) : null
            const slot = document.createElement('div')
            slot.className = `channel-input-slot${inputChannel ? '' : ' empty'}`
            slot.dataset.inputIndex = String(index)

            const indexLabel = document.createElement('span')
            indexLabel.className = 'channel-input-index'
            indexLabel.textContent = `Channel ${index}`

            const name = document.createElement('div')
            name.className = 'channel-input-name'
            name.textContent = inputChannel?.name ?? 'Empty'

            const kind = document.createElement('div')
            kind.className = 'channel-input-kind'
            kind.textContent = inputChannel ? 'Render texture' : 'No input'

            slot.append(indexLabel, name, kind)

            return slot
        })

        this.channelInputs.replaceChildren(...slots)
    }

    private getShaderCode(channel: ShaderChannel) {
        const uniformCode = this.channelUsesUniforms(channel) ? this.uniformCode : ''
        this.shaderCode = [
            SHADER_PREFIX,
            uniformCode,
            this.getChannelInputCode(channel),
            channel.code,
        ].filter(Boolean).join('\n')

        return this.shaderCode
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
            if (input) {
                resources[index + 1] = this.renderer!.getPassTexture(input.channelId)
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
            code:   this.getDefaultNewChannelShader(),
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
            return count + item.inputs.filter(input => input?.channelId === channelId).length
        }, 0)
        const confirmed = await this.confirmDeleteChannel(channel.name, referenceCount)

        if (!confirmed) {
            return
        }

        this.saveActiveChannelCode()
        this.channels.splice(channelIndex, 1)
        this.channels.forEach(channel => {
            channel.inputs = channel.inputs.map(input => input?.channelId === channelId ? null : input)
        })

        if (this.activeChannelId === channelId) {
            const nextChannel = this.channels[channelIndex] ?? this.channels[channelIndex - 1] ?? this.channels[0]
            this.activeChannelId = nextChannel?.id ?? 'image'
            this.editor?.setValue(nextChannel?.code ?? '')
        }

        this.renderChannelControls()
        this.persistProjectState()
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

    private renderInputPicker() {
        if (!this.inputPickerTitle || !this.inputPickerOptions || this.editingInputIndex === null) {
            return
        }

        const activeChannel = this.getActiveChannel()
        const selectedInput = activeChannel?.inputs[this.editingInputIndex] ?? null
        const selectableChannels = this.channels.filter(channel => channel.id !== this.activeChannelId && channel.id !== 'image')

        this.inputPickerTitle.textContent = `Channel ${this.editingInputIndex}`

        const emptyButton = this.createInputSourceButton({
            active: !selectedInput,
            kind:   'No input',
            name:   'Empty',
        })
        emptyButton.dataset.clearInput = 'true'
        emptyButton.classList.add('empty-source')

        const channelButtons = selectableChannels.map(channel => {
            const button = this.createInputSourceButton({
                active: selectedInput?.channelId === channel.id,
                kind:   'Render texture',
                name:   channel.name,
            })
            button.dataset.sourceChannelId = channel.id

            return button
        })

        this.inputPickerOptions.replaceChildren(emptyButton, ...channelButtons)
    }

    private createInputSourceButton(options: { active: boolean, kind: string, name: string }) {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = `input-source-card${options.active ? ' active' : ''}`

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

        activeChannel.inputs[this.editingInputIndex] = channelId ? { channelId } : null
        this.renderChannelInputs()
        this.closeInputPicker()
        this.persistProjectState()
    }

    private loadProjectState() {
        const state = this.readProjectState()

        if (!state) {
            return
        }

        this.channels = state.channels
        this.activeChannelId = state.activeChannelId
        this.applyUniformNames(state.uniforms)
    }

    private readProjectState(): ProjectStateV1 | null {
        try {
            const rawState = localStorage.getItem(PROJECT_STORAGE_KEY)

            if (!rawState) {
                return null
            }

            return this.normalizeProjectState(JSON.parse(rawState))
        }
        catch(err) {
            console.warn('Failed to load saved WGSLab project.', err)

            return null
        }
    }

    private persistProjectState() {
        this.saveActiveChannelCode()

        const state: ProjectStateV1 = {
            version:         PROJECT_SCHEMA_VERSION,
            activeChannelId: this.activeChannelId,
            uniforms:        this.selectedUniformNames,
            channels:        this.channels.map(channel => ({
                id:     channel.id,
                name:   channel.name,
                code:   channel.code,
                inputs: [...channel.inputs],
            })),
        }

        try {
            localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(state))
        }
        catch(err) {
            console.warn('Failed to save WGSLab project.', err)
        }
    }

    private normalizeProjectState(value: unknown): ProjectStateV1 | null {
        if (!this.isRecord(value) || value.version !== PROJECT_SCHEMA_VERSION || !Array.isArray(value.channels)) {
            return null
        }

        const channels = value.channels
            .map(channel => this.normalizeChannel(channel))
            .filter(channel => channel !== null)

        if (channels.length === 0) {
            return null
        }

        if (!channels.some(channel => channel.id === 'image')) {
            channels.push({
                id:     'image',
                name:   'Image',
                code:   this.getDefaultImageShader(),
                inputs: [],
            })
        }

        const channelIds = new Set(channels.map(channel => channel.id))
        channels.forEach(channel => {
            channel.inputs = this.normalizeInputs(channel.inputs, channelIds, channel.id)
        })

        const activeChannelId = typeof value.activeChannelId === 'string' && channelIds.has(value.activeChannelId)
            ? value.activeChannelId
            : 'image'
        const uniforms = Array.isArray(value.uniforms)
            ? value.uniforms.filter(name => this.isBuiltinUniformName(name))
            : [...DEFAULT_UNIFORM_NAMES]

        return {
            version: PROJECT_SCHEMA_VERSION,
            activeChannelId,
            uniforms,
            channels,
        }
    }

    private normalizeChannel(value: unknown): ShaderChannel | null {
        if (!this.isRecord(value)
            || typeof value.id !== 'string'
            || typeof value.name !== 'string'
            || typeof value.code !== 'string') {
            return null
        }

        return {
            id:     value.id,
            name:   value.name,
            code:   value.code,
            inputs: Array.isArray(value.inputs) ? value.inputs : [],
        }
    }

    private normalizeInputs(inputs: ShaderChannelInputSlot[], channelIds: Set<string>, ownerId: string): ShaderChannelInputSlot[] {
        return Array.from({ length: 4 }, (_, index) => {
            const input = inputs[index]

            if (!this.isRecord(input)
                || typeof input.channelId !== 'string'
                || input.channelId === ownerId
                || input.channelId === 'image'
                || !channelIds.has(input.channelId)) {
                return null
            }

            return { channelId: input.channelId }
        })
    }

    private applyUniformNames(names: BuiltinUniformName[]) {
        this.selectedUniformNames = names
        const uniforms = createUniformValues(names)
        const layout = calculateUniformLayout(uniforms)
        this.uniformCode = createUniformCode(uniforms)
        this.uniformLayout = layout.layout
        this.uniformLength = layout.totalFloatCount
    }

    private isRecord(value: unknown): value is Record<string, unknown> {
        return Boolean(value) && typeof value === 'object'
    }

    private isBuiltinUniformName(value: unknown): value is BuiltinUniformName {
        return typeof value === 'string' && value in BUILTIN_UNIFORMS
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

    private getDefaultBufferShader(): string {
        return `
@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let mouse = uniforms.mouse.xy;
    let click = uniforms.mouse.z;
    let color = vec3<f32>(0.5 + 0.5 * cos(uniforms.time + uv.xyx + vec3<f32>(0.0, 2.0, 4.0)));
    let cursor = smoothstep(0.035, 0.0, distance(uv, mouse));

    return vec4<f32>(mix(color, vec3f(1.0, 0.9, 0.2), cursor * max(click, 0.25)), 1.0);
}
`
    }

    private getDefaultImageShader(): string {
        return `
@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let source = textureSample(channel0, channelSampler, uv);
    let vignette = smoothstep(0.85, 0.2, distance(uv, vec2f(0.5)));

    return vec4<f32>(source.rgb * vignette, 1.0);
}
`
    }

    private getDefaultNewChannelShader(): string {
        return `
@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let grid = step(0.48, abs(fract(uv.x * 12.0) - 0.5)) * step(0.48, abs(fract(uv.y * 12.0) - 0.5));
    let color = mix(vec3f(0.08, 0.1, 0.12), vec3f(0.2, 0.45, 0.75), grid);

    return vec4f(color, 1.0);
}
`
    }
}

customElements.define('wgsl-app', App)
