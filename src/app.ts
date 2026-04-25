import type { BindingResource, Uniforms, WGSLRenderer } from 'wgsl-renderer'
import { createWGSLRenderer } from 'wgsl-renderer'
import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string'
import app_template from './app.html?raw'
import app_css from './app.css?inline'
import { monaco } from './editor/editor-env'
import { type BuiltinUniformName, type UniformChangeDetail, type UniformLayout, getUniformFloatOffset } from './tools/uniform'
import type { ConfirmDialog } from './components/confirm-dialog/confirm-dialog'
import './components/confirm-dialog/confirm-dialog'
import type { UniformSet } from './components/uniforms/uniform'
import './components/uniforms/uniform'
import { BUILTIN_TEXTURES, DEFAULT_NEW_CHANNEL_SHADER, DEFAULT_UNIFORM_CODE, DEFAULT_UNIFORM_LAYOUT, DEFAULT_UNIFORM_NAMES, PROJECT_SCHEMA_VERSION, SHADER_PREFIX } from './app/constants'
import { buildChannelSchedule } from './app/channel-graph'
import { PlaybackClock } from './app/controllers/clock'
import { RenderLoopController } from './app/controllers/render-loop'
import { FrameStatsTracker } from './app/controllers/stats'
import { clearProjectState as clearSavedProjectState, loadProjectState as loadSavedProjectState, parseProjectState, persistProjectState as persistSavedProjectState } from './app/project-state'
import { isShaderCompilationError, mapCompilationMessages, parseShaderDiagnostics } from './app/shader-diagnostics'
import type { ChannelInputTiming, ChannelShaderRequirements, InputPickerTab, LoadedTexture, OptionalBindingResource, ProjectStateV1, ShaderBuildMeta, ShaderChannel, ShaderChannelInputSlot, ShaderDiagnostic, TextureSource } from './app/types'
import { renderChannelInputs as renderChannelInputsView, renderChannelTabs as renderChannelTabsView } from './app/views/channel-controls'
import { refreshLiveMetricsDom as refreshLiveMetricsDomView, renderInputDebugPanel } from './app/views/input-debug'
import { applyInputPickerTiming, renderInputPicker as renderInputPickerView } from './app/views/input-picker'
import { renderPreviewControls as renderPreviewControlsView, renderPreviewStats as renderPreviewStatsView } from './app/views/preview-controls'
import { updatePassBindings } from './app/render/pass-bindings'
import {
    countChannelReferences,
    createChannelId,
    createDefaultChannels,
    formatCycle as formatCycleText,
    getNextActiveChannelAfterDelete,
    getNextChannelName,
    insertChannelBeforeImage,
    withImageLast as placeImageLast,
    removeChannelAndClearReferences,
    setChannelInput,
    setTextureInput,
} from './app/services/project-mutations'
import { createLoadedProjectStateSnapshot, createProjectStateSnapshot, createUniformSelectionConfig } from './app/services/project-persistence'

const TEXTURE_USAGE_TEXTURE_BINDING_COPY_DST = 0x04 | 0x02
const TEXTURE_USAGE_TEXTURE_BINDING_RENDER_ATTACHMENT = 0x04 | 0x10
interface ShadertoyChannelUniforms {
    time:       Uniforms
    resolution: Uniforms
}
const HISTORY_BLIT_SHADER = `struct VSOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VSOut {
    var p = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: VSOut;
    out.pos = vec4<f32>(p[index], 0.0, 1.0);
    out.uv = p[index] * 0.5 + vec2<f32>(0.5, 0.5);
    out.uv.y = 1.0 - out.uv.y;

    return out;
}

@group(0) @binding(0) var sourceTexture: texture_2d<f32>;
@group(0) @binding(1) var sourceSampler: sampler;

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
    return textureSample(sourceTexture, sourceSampler, in.uv);
}`
const SHADERTOY_CHANNEL_TIME_UNIFORM_CODE = '@group(0) @binding(6) var<uniform> iChannelTime: vec4f;\n'
const SHADERTOY_CHANNEL_RESOLUTION_UNIFORM_CODE = '@group(0) @binding(7) var<uniform> iChannelResolution: array<vec4f, 4>;\n'
const SHARE_LINK_MAX_LENGTH = 7000

export class App extends HTMLElement {
    private editor:                  monaco.editor.IStandaloneCodeEditor | null = null
    private canvas:                  HTMLCanvasElement | null = null
    private compileButton:           HTMLButtonElement | null = null
    private newProjectButton:        HTMLButtonElement | null = null
    private importProjectButton:     HTMLButtonElement | null = null
    private exportProjectButton:     HTMLButtonElement | null = null
    private shareProjectButton:      HTMLButtonElement | null = null
    private projectImportInput:      HTMLInputElement | null = null
    private fullShaderButton:        HTMLButtonElement | null = null
    private uniformSet:              UniformSet | null = null
    private channelTabs:             HTMLElement | null = null
    private channelInputs:           HTMLElement | null = null
    private inputDebugEl:            HTMLElement | null = null
    private errorPanel:              HTMLElement | null = null
    private errorMessageEl:          HTMLElement | null = null
    private inputPicker:             HTMLElement | null = null
    private inputPickerMode:         HTMLElement | null = null
    private inputPickerTitle:        HTMLElement | null = null
    private inputPickerOptions:      HTMLElement | null = null
    private fullShaderViewer:        HTMLElement | null = null
    private fullShaderTitle:         HTMLElement | null = null
    private fullShaderCode:          HTMLElement | null = null
    private previewPlayToggle:       HTMLButtonElement | null = null
    private previewResetTime:        HTMLButtonElement | null = null
    private previewRecordToggle:     HTMLButtonElement | null = null
    private previewMuteToggle:       HTMLButtonElement | null = null
    private previewFullscreenToggle: HTMLButtonElement | null = null
    private previewTime:             HTMLElement | null = null
    private previewFps:              HTMLElement | null = null
    private previewResolution:       HTMLElement | null = null
    private previewPane:             HTMLElement | null = null
    private previewStageViewport:    HTMLElement | null = null
    private playerBar:               HTMLElement | null = null
    private textureUploadInput:      HTMLInputElement | null = null
    private confirmDialog:           ConfirmDialog | null = null
    private renderer:                WGSLRenderer | null = null
    private shaderCode = ''
    private uniformCode = DEFAULT_UNIFORM_CODE
    private uniformLayout = DEFAULT_UNIFORM_LAYOUT.layout
    private activeUniformLayout = DEFAULT_UNIFORM_LAYOUT.layout
    private uniformLength = DEFAULT_UNIFORM_LAYOUT.totalFloatCount
    private frameCount = 0
    private renderLoop = new RenderLoopController()
    private clock = new PlaybackClock(0)
    private frameStats = new FrameStatsTracker()
    private resizeObserver:          ResizeObserver | null = null
    private isMuted = false
    private mediaRecorder:           MediaRecorder | null = null
    private recordedChunks:          BlobPart[] = []
    private hidePlayerBarTimer:      number | null = null
    private shareFeedbackTimer:      number | null = null
    private fullscreenBarHidden = false
    private liveMetricsEnabled = false
    private lastLiveMetricsRefreshMs = 0
    private lastFrameCpuSubmitMs = 0
    private passBindUpdateCostMs = new Map<string, number>()
    private shaderResource:          BindingResource[] = []
    private unifroms:                Uniforms | null = null
    private shadertoyUniforms = new Map<string, ShadertoyChannelUniforms>()
    private sampler:                 GPUSampler | null = null
    private errorMessage:            string | null = null
    private editingInputIndex:       number | null = null
    private inputDebugCollapsed = true
    private editingInputTiming:      ChannelInputTiming = 'current'
    private activeInputPickerTab:    InputPickerTab = 'channels'
    private selectedUniformNames:    BuiltinUniformName[] = [...DEFAULT_UNIFORM_NAMES]
    private uploadedTextures:        TextureSource[] = []
    private loadedTextures = new Map<string, LoadedTexture>()
    private passOrderIds:            string[] = []
    private historyTextures = new Map<string, GPUTexture>()
    private historyViews = new Map<string, GPUTextureView>()
    private pendingHistoryDestroy:   GPUTexture[] = []
    private historyBlitPipeline:     GPURenderPipeline | null = null
    private historyBlitSampler:      GPUSampler | null = null
    private shaderBuildMeta = new Map<string, ShaderBuildMeta>()
    private compiledChannelRequirements = new Map<string, ChannelShaderRequirements>()
    private shaderDiagnostics = new Map<string, ShaderDiagnostic[]>()
    private activeChannelId = 'image'
    private channels:                ShaderChannel[] = createDefaultChannels()
    private mouse = { x: 0, y: 0, down: 0 }
    private mouseLast = { x: 0, y: 0, down: 0 }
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
        this.stopRenderLoop()
        const device = this.renderer?.getDevice()
        this.compileButton?.removeEventListener('click', this.handleCompileClick)
        this.newProjectButton?.removeEventListener('click', this.handleNewProjectClick)
        this.importProjectButton?.removeEventListener('click', this.handleImportProjectClick)
        this.exportProjectButton?.removeEventListener('click', this.handleExportProjectClick)
        this.shareProjectButton?.removeEventListener('click', this.handleShareProjectClick)
        this.fullShaderButton?.removeEventListener('click', this.handleFullShaderClick)
        this.previewPlayToggle?.removeEventListener('click', this.handlePreviewPlayToggleClick)
        this.previewResetTime?.removeEventListener('click', this.handlePreviewResetTimeClick)
        this.previewRecordToggle?.removeEventListener('click', this.handlePreviewRecordToggleClick)
        this.previewMuteToggle?.removeEventListener('click', this.handlePreviewMuteToggleClick)
        this.previewFullscreenToggle?.removeEventListener('click', this.handlePreviewFullscreenToggleClick)
        this.previewPane?.removeEventListener('pointermove', this.handlePreviewPanePointerActivity)
        this.previewPane?.removeEventListener('pointerdown', this.handlePreviewPanePointerActivity)
        this.playerBar?.removeEventListener('mouseenter', this.handlePlayerBarMouseEnter)
        this.playerBar?.removeEventListener('mouseleave', this.handlePlayerBarMouseLeave)
        this.uniformSet?.removeEventListener('uniformchange', this.handleUniformChange)
        this.channelTabs?.removeEventListener('click', this.handleChannelTabClick)
        this.channelInputs?.removeEventListener('click', this.handleChannelInputClick)
        this.inputDebugEl?.removeEventListener('click', this.handleInputDebugClick)
        this.errorPanel?.removeEventListener('click', this.handleErrorPanelClick)
        this.inputPicker?.removeEventListener('click', this.handleInputPickerClick)
        this.fullShaderViewer?.removeEventListener('click', this.handleFullShaderViewerClick)
        this.textureUploadInput?.removeEventListener('change', this.handleTextureUploadChange)
        this.projectImportInput?.removeEventListener('change', this.handleProjectImportChange)
        this.canvas?.removeEventListener('pointermove', this.handlePointerMove)
        this.canvas?.removeEventListener('pointerdown', this.handlePointerDown)
        window.removeEventListener('pointerup', this.handlePointerUp)
        window.removeEventListener('keydown', this.handleKeyDown)
        window.removeEventListener('keyup', this.handleKeyUp)
        window.removeEventListener('beforeunload', this.handleBeforeUnload)
        document.removeEventListener('fullscreenchange', this.handleFullscreenChange)
        this.clearHidePlayerBarTimer()
        this.clearShareFeedbackTimer()
        this.resizeObserver?.disconnect()
        this.resizeObserver = null
        this.stopRecording()
        this.destroyHistoryTextures()
        this.flushPendingTextureDestroy(device)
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
        this.importProjectButton = this.querySelector('#import-project-button')
        this.exportProjectButton = this.querySelector('#export-project-button')
        this.shareProjectButton = this.querySelector('#share-project-button')
        this.projectImportInput = this.querySelector('#project-import-input')
        this.fullShaderButton = this.querySelector('#full-shader-button')
        this.uniformSet = this.querySelector<UniformSet>('uniform-set')
        this.channelTabs = this.querySelector('#channel-tabs')
        this.channelInputs = this.querySelector('#channel-inputs')
        this.inputDebugEl = this.querySelector('#input-debug')
        this.errorPanel = this.querySelector('#error-panel')
        this.errorMessageEl = this.querySelector('#error-message')
        this.inputPicker = this.querySelector('#input-picker')
        this.inputPickerMode = this.querySelector('#input-picker-mode')
        this.inputPickerTitle = this.querySelector('#input-picker-title')
        this.inputPickerOptions = this.querySelector('#input-picker-options')
        this.fullShaderViewer = this.querySelector('#full-shader-viewer')
        this.fullShaderTitle = this.querySelector('#full-shader-title')
        this.fullShaderCode = this.querySelector('#full-shader-code')
        this.textureUploadInput = this.querySelector('#texture-upload-input')
        this.previewPlayToggle = this.querySelector('#preview-play-toggle')
        this.previewResetTime = this.querySelector('#preview-reset-time')
        this.previewRecordToggle = this.querySelector('#preview-record-toggle')
        this.previewMuteToggle = this.querySelector('#preview-mute-toggle')
        this.previewFullscreenToggle = this.querySelector('#preview-fullscreen-toggle')
        this.previewTime = this.querySelector('#preview-time')
        this.previewFps = this.querySelector('#preview-fps')
        this.previewResolution = this.querySelector('#preview-resolution')
        this.previewPane = this.querySelector('#preview-pane')
        this.previewStageViewport = this.querySelector('#preview-stage-viewport')
        this.playerBar = this.querySelector('#player-bar')
        this.confirmDialog = this.querySelector('#confirm-dialog')
        this.compileButton?.addEventListener('click', this.handleCompileClick)
        this.newProjectButton?.addEventListener('click', this.handleNewProjectClick)
        this.importProjectButton?.addEventListener('click', this.handleImportProjectClick)
        this.exportProjectButton?.addEventListener('click', this.handleExportProjectClick)
        this.shareProjectButton?.addEventListener('click', this.handleShareProjectClick)
        this.fullShaderButton?.addEventListener('click', this.handleFullShaderClick)
        this.previewPlayToggle?.addEventListener('click', this.handlePreviewPlayToggleClick)
        this.previewResetTime?.addEventListener('click', this.handlePreviewResetTimeClick)
        this.previewRecordToggle?.addEventListener('click', this.handlePreviewRecordToggleClick)
        this.previewMuteToggle?.addEventListener('click', this.handlePreviewMuteToggleClick)
        this.previewFullscreenToggle?.addEventListener('click', this.handlePreviewFullscreenToggleClick)
        this.previewPane?.addEventListener('pointermove', this.handlePreviewPanePointerActivity)
        this.previewPane?.addEventListener('pointerdown', this.handlePreviewPanePointerActivity)
        this.playerBar?.addEventListener('mouseenter', this.handlePlayerBarMouseEnter)
        this.playerBar?.addEventListener('mouseleave', this.handlePlayerBarMouseLeave)
        this.uniformSet?.addEventListener('uniformchange', this.handleUniformChange)
        this.channelTabs?.addEventListener('click', this.handleChannelTabClick)
        this.channelInputs?.addEventListener('click', this.handleChannelInputClick)
        this.inputDebugEl?.addEventListener('click', this.handleInputDebugClick)
        this.errorPanel?.addEventListener('click', this.handleErrorPanelClick)
        this.inputPicker?.addEventListener('click', this.handleInputPickerClick)
        this.fullShaderViewer?.addEventListener('click', this.handleFullShaderViewerClick)
        this.textureUploadInput?.addEventListener('change', this.handleTextureUploadChange)
        this.projectImportInput?.addEventListener('change', this.handleProjectImportChange)
        document.addEventListener('fullscreenchange', this.handleFullscreenChange)
        this.uniformSet?.setCheckedUniforms(this.selectedUniformNames)
        this.renderPreviewControls()
        this.renderPreviewStats(this.clock.getTimeMs(0))
        this.renderChannelControls()
    }

    private async initGPU() {
        this.canvas = this.querySelector('#gpu-canvas')
        
        if (this.canvas) {
            this.renderer = await createWGSLRenderer(this.canvas)
            this.sampler = this.renderer.createSampler()
            this.resetPlaybackClock(performance.now())
            this.layoutCanvas()
            if (this.previewStageViewport) {
                this.resizeObserver = new ResizeObserver(() => this.layoutCanvas())
                this.resizeObserver.observe(this.previewStageViewport)
            }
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

    private readonly handleImportProjectClick = () => {
        this.projectImportInput?.click()
    }

    private readonly handleExportProjectClick = () => {
        this.exportProject()
    }

    private readonly handleShareProjectClick = () => {
        void this.shareProject()
    }

    private readonly handleFullShaderClick = () => {
        this.openFullShaderViewer()
    }

    private readonly handleProjectImportChange = async(event: Event) => {
        const input = event.target as HTMLInputElement
        const file = input.files?.[0]

        input.value = ''

        if (!file) {
            return
        }

        const confirmed = await this.confirmDialog?.confirm({
            title:       'Import project?',
            message:     'This will replace your current project, including channels, textures, and uniforms.',
            confirmText: 'Import',
            cancelText:  'Cancel',
        })

        if (!confirmed) {
            return
        }

        try {
            const text = await file.text()
            const parsed = parseProjectState(JSON.parse(text))

            if (!parsed) {
                throw new Error('Invalid project file.')
            }

            this.applyProjectState(parsed)
        }
        catch(err) {
            this.errorMessage = err instanceof Error ? err.message : String(err)
            this.renderErrorMessage()
        }
    }

    private readonly handlePreviewPlayToggleClick = () => {
        this.clock.setPaused(!this.clock.isPaused(), performance.now())
        this.frameStats.clearFps()
        this.renderPreviewControls()
        this.renderPreviewStats(this.clock.getTimeMs(performance.now()))
    }

    private readonly handlePreviewResetTimeClick = () => {
        this.resetPlaybackClock(performance.now())
        this.renderPreviewControls()
        this.renderPreviewStats(this.clock.getTimeMs(performance.now()))
    }

    private readonly handlePreviewRecordToggleClick = () => {
        if (this.mediaRecorder?.state === 'recording') {
            this.stopRecording()
        }
        else {
            this.startRecording()
        }

        this.renderPreviewControls()
    }

    private readonly handlePreviewMuteToggleClick = () => {
        this.isMuted = !this.isMuted
        this.renderPreviewControls()
    }

    private readonly handlePreviewFullscreenToggleClick = () => {
        void this.toggleFullscreen()
    }

    private readonly handleFullscreenChange = () => {
        this.clearHidePlayerBarTimer()
        this.setFullscreenBarHidden(false)

        if (this.isPreviewFullscreen()) {
            this.scheduleHidePlayerBar()
        }

        this.renderPreviewControls()
        this.layoutCanvas()
    }

    private readonly handlePreviewPanePointerActivity = () => {
        if (!this.isPreviewFullscreen()) {
            return
        }

        this.setFullscreenBarHidden(false)
        this.scheduleHidePlayerBar()
    }

    private readonly handlePlayerBarMouseEnter = () => {
        if (!this.isPreviewFullscreen()) {
            return
        }

        this.clearHidePlayerBarTimer()
        this.setFullscreenBarHidden(false)
    }

    private readonly handlePlayerBarMouseLeave = () => {
        if (!this.isPreviewFullscreen()) {
            return
        }

        this.scheduleHidePlayerBar()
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

        const timingButton = target.closest<HTMLButtonElement>('[data-input-timing]')

        if (timingButton?.dataset.inputTiming === 'current' || timingButton?.dataset.inputTiming === 'previous') {
            this.editingInputTiming = timingButton.dataset.inputTiming
            this.applyEditingInputTiming()
            applyInputPickerTiming(this.inputPickerMode, this.editingInputTiming)

            return
        }

        if (target.closest('[data-upload-texture]')) {
            this.textureUploadInput?.click()

            return
        }

        const deleteTextureButton = target.closest<HTMLElement>('[data-delete-uploaded-texture-id]')

        if (deleteTextureButton?.dataset.deleteUploadedTextureId) {
            event.preventDefault()
            event.stopPropagation()
            void this.deleteUploadedTexture(deleteTextureButton.dataset.deleteUploadedTextureId)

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

    private readonly handleInputDebugClick = (event: Event) => {
        const target = event.target as HTMLElement
        const toggle = target.closest<HTMLElement>('[data-input-debug-toggle]')

        if (toggle) {
            this.inputDebugCollapsed = !this.inputDebugCollapsed
            this.renderInputDebug()

            return
        }

        const liveMetricsToggle = target.closest<HTMLButtonElement>('[data-live-metrics-toggle]')

        if (liveMetricsToggle) {
            this.liveMetricsEnabled = !this.liveMetricsEnabled
            this.lastLiveMetricsRefreshMs = 0

            if (!this.liveMetricsEnabled) {
                this.passBindUpdateCostMs.clear()
                this.lastFrameCpuSubmitMs = 0
            }

            this.renderInputDebug()
            this.refreshLiveMetricsDom(performance.now(), true)

            return
        }

        const card = target.closest<HTMLElement>('[data-input-debug-index]')
        const index = Number(card?.dataset.inputDebugIndex)

        if (Number.isInteger(index)) {
            this.openInputPicker(index)
        }
    }

    private readonly handleErrorPanelClick = (event: Event) => {
        const target = event.target as HTMLElement
        const button = target.closest<HTMLButtonElement>('[data-error-jump]')

        if (!button) {
            return
        }

        const channelId = button.dataset.errorChannelId
        const line = Number(button.dataset.errorLine)
        const column = Number(button.dataset.errorColumn)

        if (!channelId || !Number.isInteger(line) || !Number.isInteger(column)) {
            return
        }

        this.jumpToShaderDiagnostic(channelId, line, column)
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
            const device = this.renderer.getDevice()
            this.stopRenderLoop()
            await this.waitForGpuIdle(device)
            this.destroyHistoryTextures()
            this.flushPendingTextureDestroy(device)
            this.renderer.reset()
            this.errorMessage = null
            this.shaderBuildMeta.clear()
            this.compiledChannelRequirements.clear()
            this.shaderDiagnostics.clear()
            this.passOrderIds = []
            this.shadertoyUniforms.clear()
            this.passBindUpdateCostMs.clear()
            this.lastFrameCpuSubmitMs = 0
            this.lastLiveMetricsRefreshMs = 0
            this.renderErrorMessage()
            this.renderEditorDiagnostics()
            this.recreateUniforms()
            await this.loadInputTextures()

            const schedule = buildChannelSchedule(this.channels)

            if (schedule.cycle) {
                this.errorMessage = `Current input cycle detected: ${this.formatCycle(schedule.cycle)}\nUse Previous mode for feedback loops.`
                this.renderErrorMessage()

                return
            }

            const channelMap = new Map(this.channels.map(channel => [channel.id, channel]))
            this.passOrderIds = this.withImageLast(schedule.order)

            this.passOrderIds.forEach(channelId => {
                const channel = channelMap.get(channelId)

                if (!channel) {
                    return
                }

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
                this.renderInputDebug()
                this.startRenderLoop()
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
        this.renderInputDebug()
    }

    private renderPreviewControls() {
        renderPreviewControlsView({
            previewPlayToggle:       this.previewPlayToggle,
            previewRecordToggle:     this.previewRecordToggle,
            previewMuteToggle:       this.previewMuteToggle,
            previewFullscreenToggle: this.previewFullscreenToggle,
            paused:                  this.clock.isPaused(),
            isRecording:             this.mediaRecorder?.state === 'recording',
            isMuted:                 this.isMuted,
            isFullscreen:            this.isPreviewFullscreen(),
        })
    }

    private renderPreviewStats(timeMs: number) {
        renderPreviewStatsView({
            previewResolution: this.previewResolution,
            previewFps:        this.previewFps,
            previewTime:       this.previewTime,
            canvasWidth:       this.canvas?.width ?? 0,
            canvasHeight:      this.canvas?.height ?? 0,
            fps:               this.frameStats.getFps(),
            timeMs,
        })
    }

    private resetPlaybackClock(nowMs: number) {
        this.clock.reset(nowMs)
        this.frameStats.reset()
        this.frameCount = this.clock.getFrame()
    }

    private layoutCanvas() {
        if (!this.canvas || !this.previewStageViewport) {
            return
        }

        const rect = this.previewStageViewport.getBoundingClientRect()
        const fullscreen = this.isPreviewFullscreen()
        const aspect = 16 / 9
        let width = rect.width
        let height = rect.height

        if (!fullscreen) {
            height = width / aspect

            if (height > rect.height) {
                height = rect.height
                width = height * aspect
            }
        }

        width = Math.max(Math.floor(width), 1)
        height = Math.max(Math.floor(height), 1)

        this.canvas.style.width = `${width}px`
        this.canvas.style.height = `${height}px`
        const dpr = window.devicePixelRatio || 1
        const pixelWidth = Math.max(Math.floor(width * dpr), 1)
        const pixelHeight = Math.max(Math.floor(height * dpr), 1)
        const sizeChanged = this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight

        this.canvas.width = pixelWidth
        this.canvas.height = pixelHeight
        this.renderPreviewStats(this.clock.getTimeMs(performance.now()))

        if (sizeChanged && this.renderer) {
            void this.renderer.resize(pixelWidth, pixelHeight)
        }
    }

    private isPreviewFullscreen() {
        const element = document.fullscreenElement

        return Boolean(element && this.previewPane && this.previewPane.contains(element))
    }

    private async toggleFullscreen() {
        const target = this.previewPane

        if (!target) {
            return
        }

        if (document.fullscreenElement) {
            await document.exitFullscreen()
        }
        else {
            await target.requestFullscreen()
        }
    }

    private clearHidePlayerBarTimer() {
        if (this.hidePlayerBarTimer === null) {
            return
        }

        window.clearTimeout(this.hidePlayerBarTimer)
        this.hidePlayerBarTimer = null
    }

    private clearShareFeedbackTimer() {
        if (this.shareFeedbackTimer === null) {
            return
        }

        window.clearTimeout(this.shareFeedbackTimer)
        this.shareFeedbackTimer = null
    }

    private showShareCopiedFeedback() {
        if (!this.shareProjectButton) {
            return
        }

        this.clearShareFeedbackTimer()
        this.shareProjectButton.textContent = 'Copied!'
        this.shareFeedbackTimer = window.setTimeout(() => {
            if (this.shareProjectButton) {
                this.shareProjectButton.textContent = 'Share'
            }
            this.shareFeedbackTimer = null
        }, 1400)
    }

    private scheduleHidePlayerBar() {
        this.clearHidePlayerBarTimer()
        this.hidePlayerBarTimer = window.setTimeout(() => {
            if (!this.isPreviewFullscreen()) {
                return
            }

            this.setFullscreenBarHidden(true)
        }, 1800)
    }

    private setFullscreenBarHidden(hidden: boolean) {
        this.fullscreenBarHidden = hidden
        this.playerBar?.classList.toggle('autohide', this.fullscreenBarHidden)
    }

    private startRecording() {
        if (!this.canvas || typeof MediaRecorder === 'undefined' || this.mediaRecorder?.state === 'recording') {
            return
        }

        const stream = this.canvas.captureStream(60)
        const mimeType = this.getSupportedRecordingMimeType()
        this.recordedChunks = []
        this.mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
        this.mediaRecorder.addEventListener('dataavailable', event => {
            if (event.data.size > 0) {
                this.recordedChunks.push(event.data)
            }
        })
        this.mediaRecorder.addEventListener('stop', () => {
            this.downloadRecording()
            this.renderPreviewControls()
        })
        this.mediaRecorder.start()
    }

    private stopRecording() {
        if (this.mediaRecorder?.state === 'recording') {
            this.mediaRecorder.stop()
        }
    }

    private downloadRecording() {
        if (this.recordedChunks.length === 0) {
            return
        }

        const blob = new Blob(this.recordedChunks, { type: this.mediaRecorder?.mimeType || 'video/webm' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = `wgslab-${new Date().toISOString()
            .replaceAll(':', '-')}.webm`
        anchor.click()
        URL.revokeObjectURL(url)
        this.recordedChunks = []
        this.mediaRecorder = null
    }

    private getSupportedRecordingMimeType() {
        if (typeof MediaRecorder === 'undefined') {
            return null
        }

        const candidates = [
            'video/webm;codecs=vp9',
            'video/webm;codecs=vp8',
            'video/webm',
        ]

        return candidates.find(mimeType => MediaRecorder.isTypeSupported(mimeType)) ?? null
    }

    private renderChannelTabs() {
        if (!this.channelTabs) {
            return
        }
        renderChannelTabsView(this.channelTabs, this.channels, this.activeChannelId)
    }

    private renderChannelInputs() {
        if (!this.channelInputs) {
            return
        }
        renderChannelInputsView({
            container:        this.channelInputs,
            activeChannel:    this.getActiveChannel(),
            channels:         this.channels,
            getTextureSource: textureId => this.getTextureSource(textureId),
            getTextureKind:   texture => this.getTextureKind(texture),
        })
    }

    private renderInputDebug() {
        if (!this.inputDebugEl) {
            return
        }
        const canvasWidth = this.canvas?.width ?? 0
        const canvasHeight = this.canvas?.height ?? 0
        renderInputDebugPanel({
            root:                        this.inputDebugEl,
            activeChannel:               this.getActiveChannel(),
            channels:                    this.channels,
            compiledChannelRequirements: this.compiledChannelRequirements,
            passOrderIds:                this.passOrderIds,
            inputDebugCollapsed:         this.inputDebugCollapsed,
            liveMetricsEnabled:          this.liveMetricsEnabled,
            canvasWidth,
            canvasHeight,
            getChannelName:              channelId => this.getChannelName(channelId),
            getTextureSource:            textureId => this.getTextureSource(textureId),
            getInputResolution:          (input, width, height) => this.getInputResolution(input, width, height),
            describeChannelInputs:       (channel, width, height) => this.describeChannelInputs(channel, width, height),
        })
        this.refreshLiveMetricsDom(performance.now(), true)
    }

    private refreshLiveMetricsDom(nowMs: number, force = false) {
        this.lastLiveMetricsRefreshMs = refreshLiveMetricsDomView({
            root:                 this.inputDebugEl,
            inputDebugCollapsed:  this.inputDebugCollapsed,
            liveMetricsEnabled:   this.liveMetricsEnabled,
            nowMs,
            force,
            lastRefreshMs:        this.lastLiveMetricsRefreshMs,
            passOrderIds:         this.passOrderIds,
            passBindUpdateCostMs: this.passBindUpdateCostMs,
            frameCount:           this.frameCount,
            lastFrameCpuSubmitMs: this.lastFrameCpuSubmitMs,
        })
    }

    private describeChannelInputs(channel: ShaderChannel, canvasWidth: number, canvasHeight: number) {
        const inputs = channel.inputs.slice(0, 4)
            .map((input, index) => {
                if (!input) {
                    return `i${index}: empty`
                }

                if (input.type === 'channel') {
                    const sourceName = this.getChannelName(input.channelId)
                    const res = this.getInputResolution(input, canvasWidth, canvasHeight)

                    return `i${index}: ${sourceName} (${input.timing}, ${res.width}x${res.height})`
                }

                const texture = this.getTextureSource(input.textureId)
                const res = this.getInputResolution(input, canvasWidth, canvasHeight)

                return `i${index}: ${texture?.name ?? input.textureId} (texture, ${res.width}x${res.height})`
            })

        return inputs.join(' · ')
    }

    private getChannelName(channelId: string) {
        return this.channels.find(channel => channel.id === channelId)?.name ?? channelId
    }

    private getShaderCode(channel: ShaderChannel) {
        const requirements = this.getChannelShaderRequirements(channel)
        this.compiledChannelRequirements.set(channel.id, requirements)
        this.shaderCode = this.buildFullShaderCode(channel, requirements)
        this.shaderBuildMeta.set(channel.id, {
            channelId:       channel.id,
            channelName:     channel.name,
            prefixLineCount: this.getInjectedLineCount(channel, requirements),
        })

        return this.shaderCode
    }

    private buildFullShaderCode(channel: ShaderChannel, requirements = this.getChannelShaderRequirements(channel)) {
        const uniformCode = requirements.usesUniforms ? this.uniformCode : ''
        const shadertoyChannelCode = [
            requirements.usesIChannelTime ? SHADERTOY_CHANNEL_TIME_UNIFORM_CODE : '',
            requirements.usesIChannelResolution ? SHADERTOY_CHANNEL_RESOLUTION_UNIFORM_CODE : '',
        ].filter(Boolean).join('')

        return [
            SHADER_PREFIX,
            uniformCode,
            shadertoyChannelCode,
            this.getChannelInputCode(channel),
            channel.code,
        ].filter(Boolean).join('\n')
    }

    private getInjectedLineCount(channel: ShaderChannel, requirements = this.getChannelShaderRequirements(channel)) {
        const uniformCode = requirements.usesUniforms ? this.uniformCode : ''
        const shadertoyChannelCode = [
            requirements.usesIChannelTime ? SHADERTOY_CHANNEL_TIME_UNIFORM_CODE : '',
            requirements.usesIChannelResolution ? SHADERTOY_CHANNEL_RESOLUTION_UNIFORM_CODE : '',
        ].filter(Boolean).join('')
        const injectedCode = [
            SHADER_PREFIX,
            uniformCode,
            shadertoyChannelCode,
            this.getChannelInputCode(channel),
        ].filter(Boolean).join('\n')

        return injectedCode ? this.countLines(injectedCode) : 0
    }

    private getChannelResources(channel: ShaderChannel): BindingResource[] {
        if (!this.renderer) {
            return this.shaderResource
        }

        const requirements = this.getCompiledChannelRequirements(channel)
        const resources: OptionalBindingResource[] = []

        if (requirements.usesUniforms) {
            resources[0] = this.shaderResource[0]
        }
        else {
            resources[0] = void 0
        }

        channel.inputs.slice(0, 4).forEach((input, index) => {
            const i = index + 1
            resources[i] = this.resolveInputResource(input)
        })

        if (channel.inputs.some(Boolean) && this.sampler) {
            resources[5] = this.sampler
        }

        if (requirements.usesIChannelTime || requirements.usesIChannelResolution) {
            const uniforms = this.getShadertoyUniforms(channel.id)

            if (requirements.usesIChannelTime) {
                resources[6] = uniforms?.time.getBuffer()
            }

            if (requirements.usesIChannelResolution) {
                resources[7] = uniforms?.resolution.getBuffer()
            }
        }

        return resources as BindingResource[]
    }

    private resolveInputResource(input: ShaderChannelInputSlot): OptionalBindingResource {
        if (!this.renderer || !input) {
            return void 0
        }

        if (input.type === 'texture') {
            const texture = this.loadedTextures.get(input.textureId)

            return texture?.view
        }

        if (input.timing === 'previous') {
            return this.historyViews.get(input.channelId) ?? this.getOrCreateHistoryPlaceholder(input.channelId)
        }

        return this.renderer.getPassTexture(input.channelId)
    }

    private getOrCreateHistoryPlaceholder(channelId: string) {
        if (!this.renderer) {
            return void 0
        }

        const existing = this.historyViews.get(channelId)

        if (existing) {
            return existing
        }

        const width = this.canvas?.width ?? 1
        const height = this.canvas?.height ?? 1
        const texture = this.renderer.getDevice().createTexture({
            size:   [Math.max(width, 1), Math.max(height, 1), 1],
            format: 'rgba8unorm',
            usage:  TEXTURE_USAGE_TEXTURE_BINDING_COPY_DST,
        })
        const view = texture.createView()

        this.historyTextures.set(channelId, texture)
        this.historyViews.set(channelId, view)

        return view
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

    private getCompiledChannelRequirements(channel: ShaderChannel) {
        return this.compiledChannelRequirements.get(channel.id) ?? this.getChannelShaderRequirements(channel)
    }

    private getChannelShaderRequirements(channel: ShaderChannel): ChannelShaderRequirements {
        const source = this.stripWgslComments(channel.code)

        return {
            usesUniforms:           /\buniforms\b/.test(source),
            usesIChannelTime:       /\biChannelTime\b/.test(source),
            usesIChannelResolution: /\biChannelResolution\b/.test(source),
        }
    }

    private stripWgslComments(code: string) {
        return code
            .replace(/\/\*[\S\s]*?\*\//g, '')
            .replace(/\/\/.*$/gm, '')
    }

    private addChannel() {
        this.saveActiveChannelCode()

        const channelName = getNextChannelName(this.channels)
        const channel: ShaderChannel = {
            id:     createChannelId(channelName, this.channels),
            name:   channelName,
            code:   DEFAULT_NEW_CHANNEL_SHADER,
            inputs: [],
        }
        this.channels = insertChannelBeforeImage(this.channels, channel)

        this.activeChannelId = channel.id
        this.editor?.setValue(channel.code)
        this.renderChannelControls()
        this.persistProjectState()
    }

    private async deleteChannel(channelId: string) {
        if (channelId === 'image') {
            return
        }

        const removed = removeChannelAndClearReferences(this.channels, channelId)

        if (!removed) {
            return
        }

        const referenceCount = countChannelReferences(this.channels, channelId)
        const confirmed = await this.confirmDeleteChannel(removed.removedChannel.name, referenceCount)

        if (!confirmed) {
            return
        }

        this.saveActiveChannelCode()
        this.channels = removed.channels
        this.shaderDiagnostics.delete(channelId)
        this.shaderBuildMeta.delete(channelId)

        if (this.activeChannelId === channelId) {
            this.activeChannelId = getNextActiveChannelAfterDelete(this.channels, removed.channelIndex, 'image')
            const nextChannel = this.channels.find(channel => channel.id === this.activeChannelId)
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
        this.applyProjectState({
            version:         PROJECT_SCHEMA_VERSION,
            activeChannelId: 'image',
            uniforms:        [...DEFAULT_UNIFORM_NAMES],
            channels:        [{
                id:     'image',
                name:   'Image',
                code:   DEFAULT_NEW_CHANNEL_SHADER,
                inputs: [],
            }],
            textures: [],
        })
        this.clearUrlHash()
        clearSavedProjectState()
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
        const selectedInput = this.getActiveChannel()?.inputs[inputIndex]
        this.editingInputTiming = selectedInput?.type === 'channel' ? selectedInput.timing : 'current'
        this.renderInputPicker()
        this.inputPicker?.classList.remove('hidden')
    }

    private closeInputPicker() {
        this.editingInputIndex = null
        this.editingInputTiming = 'current'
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
        if (!this.inputPickerTitle || !this.inputPickerOptions || !this.inputPickerMode || this.editingInputIndex === null) {
            return
        }
        renderInputPickerView({
            inputPicker:          this.inputPicker,
            inputPickerTitle:     this.inputPickerTitle,
            inputPickerMode:      this.inputPickerMode,
            inputPickerOptions:   this.inputPickerOptions,
            editingInputIndex:    this.editingInputIndex,
            activeInputPickerTab: this.activeInputPickerTab,
            editingInputTiming:   this.editingInputTiming,
            activeChannelId:      this.activeChannelId,
            activeChannel:        this.getActiveChannel(),
            channels:             this.channels,
            textures:             this.getTextureSources(),
            getTextureKind:       texture => this.getTextureKind(texture),
        })
        this.attachUploadedTextureDeleteControls()
    }

    private applyEditingInputTiming() {
        if (this.editingInputIndex === null) {
            return
        }

        const activeChannel = this.getActiveChannel()
        const input = activeChannel?.inputs[this.editingInputIndex]

        if (input?.type !== 'channel') {
            return
        }

        input.timing = this.editingInputTiming
        this.renderChannelInputs()
        this.renderInputDebug()
        this.persistProjectState()
    }

    private setActiveChannelInput(channelId: string | null) {
        if (this.editingInputIndex === null) {
            return
        }

        const nextChannels = setChannelInput(
            this.channels,
            this.activeChannelId,
            this.editingInputIndex,
            channelId,
            this.editingInputTiming,
        )

        if (!nextChannels) {
            return
        }

        this.channels = nextChannels
        this.renderChannelInputs()
        this.renderInputDebug()
        this.closeInputPicker()
        this.persistProjectState()
    }

    private setActiveTextureInput(textureId: string) {
        if (this.editingInputIndex === null) {
            return
        }

        if (!this.getTextureSource(textureId)) {
            return
        }

        const nextChannels = setTextureInput(
            this.channels,
            this.activeChannelId,
            this.editingInputIndex,
            textureId,
        )

        if (!nextChannels) {
            return
        }

        this.channels = nextChannels
        this.renderChannelInputs()
        this.renderInputDebug()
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

    private attachUploadedTextureDeleteControls() {
        if (!this.inputPickerOptions || this.activeInputPickerTab !== 'textures') {
            return
        }

        this.inputPickerOptions.querySelectorAll<HTMLElement>('[data-source-texture-id]').forEach(card => {
            const textureId = card.dataset.sourceTextureId

            if (!textureId?.startsWith('upload:')) {
                return
            }

            if (card.querySelector('[data-delete-uploaded-texture-id]')) {
                return
            }

            const deleteControl = document.createElement('span')
            deleteControl.dataset.deleteUploadedTextureId = textureId
            deleteControl.className = 'input-source-delete-action'
            deleteControl.textContent = 'Delete'
            deleteControl.title = 'Delete uploaded texture'
            deleteControl.style.cursor = 'pointer'
            deleteControl.style.marginTop = '0.4rem'
            deleteControl.style.alignSelf = 'flex-end'
            deleteControl.style.textDecoration = 'underline'
            deleteControl.style.fontSize = '0.75rem'
            card.append(deleteControl)
        })
    }

    private async deleteUploadedTexture(textureId: string) {
        if (!textureId.startsWith('upload:')) {
            return
        }

        const texture = this.uploadedTextures.find(item => item.id === textureId)

        if (!texture) {
            return
        }

        const confirmed = await (this.confirmDialog?.confirm({
            title:       `Delete ${texture.name}?`,
            message:     'This uploaded texture will be removed from the project. Any input slots using it will be cleared.',
            confirmText: 'Delete',
            cancelText:  'Cancel',
        }) ?? Promise.resolve(false))

        if (!confirmed) {
            return
        }

        this.uploadedTextures = this.uploadedTextures.filter(item => item.id !== textureId)
        this.loadedTextures.delete(textureId)
        this.channels = this.channels.map(channel => ({
            ...channel,
            inputs: channel.inputs.map(input => input?.type === 'texture' && input.textureId === textureId ? null : input),
        }))

        this.renderChannelInputs()
        this.renderInputDebug()
        this.renderInputPicker()
        this.persistProjectState()
    }

    private startRenderLoop() {
        if (!this.renderer) {
            return
        }

        this.renderLoop.start((t: number) => {
            if (!this.renderer) {
                return
            }

            const frameState = this.clock.nextFrame(t)

            if (frameState.rendered) {
                this.updatePassBindGroups()

                if (this.unifroms) {
                    this.applyUniformValues(frameState.timeMs, frameState.deltaMs)
                }
                this.applyShadertoyUniformValues(frameState.timeMs)

                const submitStart = performance.now()
                this.renderer.renderFrame()
                this.lastFrameCpuSubmitMs = performance.now() - submitStart
                this.copyPassOutputsToHistory()
                this.frameCount = frameState.frame
                this.frameStats.recordFrame(frameState.deltaMs)
            }
            else {
                this.frameCount = this.clock.getFrame()
                this.frameStats.clearFps()
            }

            this.renderPreviewStats(frameState.timeMs)
            this.refreshLiveMetricsDom(performance.now())
        })
    }

    private stopRenderLoop() {
        this.renderLoop.stop()
    }

    private async waitForGpuIdle(device?: GPUDevice) {
        if (!device) {
            return
        }

        try {
            await device.queue.onSubmittedWorkDone()
        }
        catch {

            // Ignore queue failures and continue reset flow.
        }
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
        this.renderInputDebug()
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

    private updatePassBindGroups() {
        if (!this.renderer) {
            return
        }
        updatePassBindings({
            renderer:             this.renderer,
            channels:             this.channels,
            passOrderIds:         this.passOrderIds,
            liveMetricsEnabled:   this.liveMetricsEnabled,
            passBindUpdateCostMs: this.passBindUpdateCostMs,
            getChannelResources:  channel => this.getChannelResources(channel),
        })
    }

    private getShadertoyUniforms(channelId: string) {
        if (!this.renderer) {
            return null
        }

        const existing = this.shadertoyUniforms.get(channelId)

        if (existing) {
            return existing
        }

        const uniforms: ShadertoyChannelUniforms = {
            time:       this.renderer.createUniforms(4),
            resolution: this.renderer.createUniforms(16),
        }
        this.shadertoyUniforms.set(channelId, uniforms)

        return uniforms
    }

    private applyShadertoyUniformValues(t: number) {
        const time = t / 1000
        const canvasWidth = this.canvas?.width ?? 0
        const canvasHeight = this.canvas?.height ?? 0

        this.channels.forEach(channel => {
            const requirements = this.getCompiledChannelRequirements(channel)

            if (!requirements.usesIChannelTime && !requirements.usesIChannelResolution) {
                return
            }

            const uniforms = this.getShadertoyUniforms(channel.id)

            if (!uniforms) {
                return
            }

            for (let i = 0; i < 4; i++) {
                const input = channel.inputs[i]
                const hasInput = Number(Boolean(input))
                const timeOffset = i
                const resolutionOffset = 4 + i * 4
                const resolution = this.getInputResolution(input, canvasWidth, canvasHeight)

                if (requirements.usesIChannelTime) {
                    uniforms.time.values[timeOffset] = input?.type === 'channel' ? time : 0
                }

                if (requirements.usesIChannelResolution) {
                    uniforms.resolution.values[resolutionOffset] = resolution.width
                    uniforms.resolution.values[resolutionOffset + 1] = resolution.height
                    uniforms.resolution.values[resolutionOffset + 2] = hasInput
                    uniforms.resolution.values[resolutionOffset + 3] = 0
                }
            }

            if (requirements.usesIChannelTime) {
                uniforms.time.apply()
            }

            if (requirements.usesIChannelResolution) {
                uniforms.resolution.apply()
            }
        })
    }

    private getInputResolution(input: ShaderChannelInputSlot, canvasWidth: number, canvasHeight: number) {
        if (!input) {
            return { width: 0, height: 0 }
        }

        if (input.type === 'channel') {
            return { width: canvasWidth, height: canvasHeight }
        }

        const loadedTexture = this.loadedTextures.get(input.textureId)

        if (loadedTexture?.source.width && loadedTexture.source.height) {
            return {
                width:  loadedTexture.source.width,
                height: loadedTexture.source.height,
            }
        }

        const source = this.getTextureSource(input.textureId)

        return {
            width:  source && 'width' in source && typeof source.width === 'number' ? source.width : 0,
            height: source && 'height' in source && typeof source.height === 'number' ? source.height : 0,
        }
    }

    private copyPassOutputsToHistory() {
        if (!this.renderer) {
            return
        }

        const device = this.renderer.getDevice()
        const encoder = device.createCommandEncoder()
        let copied = false

        this.channels.forEach(channel => {
            const sourceTexture = this.renderer!.getPassTextureRaw(channel.id)
            const sourceView = this.renderer!.resolveTextureRef(this.renderer!.getPassTexture(channel.id))
            const pipeline = this.getHistoryBlitPipeline(sourceTexture?.format ?? 'bgra8unorm')

            if (!sourceTexture || !pipeline || !this.historyBlitSampler) {
                return
            }

            const history = this.ensureHistoryTexture(channel.id, sourceTexture)
            const bindGroup = device.createBindGroup({
                layout:  pipeline.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: sourceView },
                    { binding: 1, resource: this.historyBlitSampler },
                ],
            })
            const pass = encoder.beginRenderPass({
                colorAttachments: [{
                    view:       history.createView(),
                    clearValue: { r: 0, g: 0, b: 0, a: 1 },
                    loadOp:     'clear',
                    storeOp:    'store',
                }],
            })

            pass.setPipeline(pipeline)
            pass.setBindGroup(0, bindGroup)
            pass.draw(3, 1, 0, 0)
            pass.end()
            copied = true
        })

        if (copied) {
            device.queue.submit([encoder.finish()])
        }
    }

    private ensureHistoryTexture(channelId: string, source: GPUTexture) {
        const existing = this.historyTextures.get(channelId)

        if (existing
            && existing.width === source.width
            && existing.height === source.height
            && existing.format === source.format) {
            return existing
        }

        if (existing) {
            this.deferTextureDestroy(existing)
        }

        const texture = this.renderer!.getDevice().createTexture({
            size:   [source.width, source.height, 1],
            format: source.format,
            usage:  TEXTURE_USAGE_TEXTURE_BINDING_RENDER_ATTACHMENT,
        })

        this.historyTextures.set(channelId, texture)
        this.historyViews.set(channelId, texture.createView())

        return texture
    }

    private destroyHistoryTextures() {
        this.historyTextures.forEach(texture => this.pendingHistoryDestroy.push(texture))
        this.historyTextures.clear()
        this.historyViews.clear()
    }

    private deferTextureDestroy(texture: GPUTexture) {
        this.pendingHistoryDestroy.push(texture)
    }

    private flushPendingTextureDestroy(device?: GPUDevice) {
        if (this.pendingHistoryDestroy.length === 0) {
            return
        }

        const textures = this.pendingHistoryDestroy.splice(0)

        if (!device) {
            textures.forEach(texture => texture.destroy())

            return
        }

        void device.queue.onSubmittedWorkDone()
            .catch(() => void 0)
            .then(() => {
                textures.forEach(texture => texture.destroy())
            })
    }

    private getHistoryBlitPipeline(format: GPUTextureFormat) {
        if (!this.renderer) {
            return null
        }

        if (!this.historyBlitSampler) {
            this.historyBlitSampler = this.renderer.createSampler({
                magFilter:    'linear',
                minFilter:    'linear',
                addressModeU: 'clamp-to-edge',
                addressModeV: 'clamp-to-edge',
            })
        }

        if (this.historyBlitPipeline) {
            return this.historyBlitPipeline
        }

        const device = this.renderer.getDevice()
        const module = device.createShaderModule({ code: HISTORY_BLIT_SHADER })

        this.historyBlitPipeline = device.createRenderPipeline({
            layout: 'auto',
            vertex: {
                module,
                entryPoint: 'vs_main',
            },
            fragment: {
                module,
                entryPoint: 'fs_main',
                targets:    [{ format }],
            },
            primitive: { topology: 'triangle-list' },
        })

        return this.historyBlitPipeline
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

    private exportProject() {
        const state = this.createProjectState()
        const json = JSON.stringify(state, null, 2)
        const blob = new Blob([json], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = `wgslab-project-${new Date().toISOString()
            .replaceAll(':', '-')}.json`
        anchor.click()
        URL.revokeObjectURL(url)
    }

    private async shareProject() {
        try {
            const state = this.createProjectState()
            const payload = compressToEncodedURIComponent(JSON.stringify(state))

            if (!payload) {
                throw new Error('Failed to compress project for share link.')
            }

            const encodedPayload = encodeURIComponent(`lz:${payload}`)
            const url = `${window.location.origin}${window.location.pathname}${window.location.search}#project=${encodedPayload}`

            if (url.length > SHARE_LINK_MAX_LENGTH) {
                await this.handleShareLinkTooLong(url.length)

                return
            }

            await this.copyText(url)
            this.showShareCopiedFeedback()
        }
        catch(err) {
            this.errorMessage = err instanceof Error ? err.message : String(err)
            this.renderErrorMessage()
        }
    }

    private async handleShareLinkTooLong(actualLength: number) {
        const message = `Share link is too long (${actualLength} chars), which may fail in browsers or chat tools. Export a project JSON file instead?`
        const confirmed = await (this.confirmDialog?.confirm({
            title:       'Share Link Too Long',
            message,
            confirmText: 'Export File',
            cancelText:  'Cancel',
        }) ?? Promise.resolve(true))

        if (confirmed) {
            this.exportProject()
        }
    }

    private createProjectState() {
        this.saveActiveChannelCode()

        return createProjectStateSnapshot({
            activeChannelId:      this.activeChannelId,
            selectedUniformNames: this.selectedUniformNames,
            uploadedTextures:     this.uploadedTextures,
            channels:             this.channels,
        })
    }

    private applyProjectState(state: ProjectStateV1) {
        const snapshot = createLoadedProjectStateSnapshot(state)
        this.channels = snapshot.channels
        this.activeChannelId = snapshot.activeChannelId
        this.uploadedTextures = snapshot.uploadedTextures
        this.applyUniformNames(snapshot.uniforms)
        this.loadedTextures.clear()
        this.destroyHistoryTextures()
        this.shadertoyUniforms.clear()
        this.passBindUpdateCostMs.clear()
        this.lastFrameCpuSubmitMs = 0
        this.lastLiveMetricsRefreshMs = 0
        this.liveMetricsEnabled = false
        this.resetPlaybackClock(performance.now())
        this.clock.setPaused(false, performance.now())
        this.shaderBuildMeta.clear()
        this.shaderDiagnostics.clear()
        this.errorMessage = null
        this.editingInputIndex = null
        this.activeInputPickerTab = 'channels'
        this.closeInputPicker()
        this.renderErrorMessage()
        this.renderPreviewControls()
        this.renderPreviewStats(this.clock.getTimeMs(performance.now()))
        this.editor?.setValue(this.getActiveChannel()?.code ?? '')
        this.uniformSet?.setCheckedUniforms(this.selectedUniformNames)
        this.renderChannelControls()
        this.renderEditorDiagnostics()
        this.persistProjectState()
        void this.reRender()
    }

    private loadSharedProjectState() {
        try {
            const params = new URLSearchParams(window.location.hash.slice(1))
            const payload = params.get('project')

            if (!payload) {
                return null
            }

            const text = payload.startsWith('lz:')
                ? decompressFromEncodedURIComponent(payload.slice(3))
                : decompressFromEncodedURIComponent(payload) ?? this.decodeBase64Url(payload)

            if (!text) {
                return null
            }

            return parseProjectState(JSON.parse(text))
        }
        catch {
            return null
        }
    }

    private decodeBase64Url(value: string) {
        const normalized = value
            .replaceAll('-', '+')
            .replaceAll('_', '/')
        const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - normalized.length % 4)
        const binary = atob(normalized + padding)
        const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0))

        return new TextDecoder().decode(bytes)
    }

    private async copyText(text: string) {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text)

            return
        }

        const textarea = document.createElement('textarea')
        textarea.value = text
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.append(textarea)
        textarea.select()
        const success = document.execCommand('copy')
        textarea.remove()

        if (!success) {
            throw new Error('Failed to copy share link to clipboard.')
        }
    }

    private loadProjectState() {
        const state = this.loadSharedProjectState() ?? loadSavedProjectState()

        if (!state) {
            return
        }

        this.applyProjectState(state)
    }

    private persistProjectState() {
        persistSavedProjectState(this.createProjectState())
    }

    private applyUniformNames(names: BuiltinUniformName[]) {
        const config = createUniformSelectionConfig(names)
        this.selectedUniformNames = config.selectedUniformNames
        this.uniformCode = config.uniformCode
        this.uniformLayout = config.uniformLayout
        this.uniformLength = config.uniformLength
    }

    private withImageLast(channelIds: string[]) {
        return placeImageLast(channelIds)
    }

    private formatCycle(cycle: string[]) {
        return formatCycleText(cycle, this.channels)
    }

    private clearUrlHash() {
        if (!window.location.hash) {
            return
        }

        const cleanUrl = `${window.location.pathname}${window.location.search}`
        window.history.replaceState(null, '', cleanUrl)
    }

    private renderErrorMessage() {
        if (!this.errorPanel || !this.errorMessageEl) {
            return
        }

        this.errorPanel.classList.toggle('hidden', !this.errorMessage)

        if (!this.errorMessage) {
            this.errorMessageEl.replaceChildren()

            return
        }

        const diagnostics = [...this.shaderDiagnostics.values()].flat()

        if (diagnostics.length === 0) {
            this.errorMessageEl.textContent = this.errorMessage

            return
        }

        const items = diagnostics.map(diagnostic => {
            const container = document.createElement('div')
            container.className = 'error-message-item'
            const location = diagnostic.userLine === null
                ? `${diagnostic.channelName}: generated code ${diagnostic.compiledLine}:${diagnostic.compiledColumn}`
                : `${diagnostic.channelName}: line ${diagnostic.userLine}:${diagnostic.userColumn}`
            const detail = document.createElement('span')
            detail.textContent = `${location} - ${diagnostic.message}`

            if (diagnostic.userLine !== null) {
                const jumpButton = document.createElement('button')
                jumpButton.type = 'button'
                jumpButton.dataset.errorJump = 'true'
                jumpButton.dataset.errorChannelId = diagnostic.channelId
                jumpButton.dataset.errorLine = String(diagnostic.userLine)
                jumpButton.dataset.errorColumn = String(diagnostic.userColumn)
                jumpButton.className = 'error-jump-button'
                jumpButton.textContent = 'Go to error'
                container.append(detail, jumpButton)

                return container
            }

            container.append(detail)

            return container
        })

        this.errorMessageEl.replaceChildren(...items)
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

    private jumpToShaderDiagnostic(channelId: string, line: number, column: number) {
        const channel = this.channels.find(item => item.id === channelId)

        if (!channel || !this.editor) {
            return
        }

        if (this.activeChannelId !== channelId) {
            this.saveActiveChannelCode()
            this.activeChannelId = channelId
            this.editor.setValue(channel.code)
            this.renderChannelControls()
            this.renderEditorDiagnostics()
            this.persistProjectState()
        }

        const model = this.editor.getModel()

        if (!model) {
            return
        }

        const lineNumber = Math.min(Math.max(line, 1), model.getLineCount())
        const lineLength = model.getLineMaxColumn(lineNumber)
        const columnNumber = Math.min(Math.max(column, 1), lineLength)

        this.editor.focus()
        this.editor.revealLineInCenter(lineNumber)
        this.editor.setPosition({ lineNumber, column: columnNumber })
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
        
        const nx = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
        const ny = Math.min(1, Math.max(0, 1 - (rect.bottom - event.clientY) / rect.height))
        const width = Math.max(this.canvas.width - 1, 1)
        const height = Math.max(this.canvas.height - 1, 1)

        // Snap input to the render grid so sub-pixel layout changes do not create tiny ripple impulses.
        this.mouse.x = Math.round(nx * width) / width
        this.mouse.y = Math.round(ny * height) / height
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

    private applyUniformValues(t: number, deltaMs: number) {
        if (!this.unifroms) {
            return
        }

        this.setUniformValue('time', [t / 1000])
        this.setUniformValue('frame', [deltaMs / 1000])
        this.setUniformValue('resolution', [this.canvas?.width ?? 0, this.canvas?.height ?? 0])
        this.setUniformValue('mouse_last', [this.mouseLast.x, this.mouseLast.y, this.mouseLast.down])
        this.setUniformValue('mouse', [this.mouse.x, this.mouse.y, this.mouse.down])
        this.setUniformValue('keyboard', [
            this.keyboard.keyCode,
            this.keyboard.down,
            this.pressedKeys.size,
            this.keyboard.modifiers,
        ])
        this.unifroms.apply()
        this.mouseLast.x = this.mouse.x
        this.mouseLast.y = this.mouse.y
        this.mouseLast.down = this.mouse.down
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
