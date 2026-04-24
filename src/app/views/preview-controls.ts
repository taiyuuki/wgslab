interface RenderPreviewControlsParams {
    previewPlayToggle:       HTMLButtonElement | null
    previewRecordToggle:     HTMLButtonElement | null
    previewMuteToggle:       HTMLButtonElement | null
    previewFullscreenToggle: HTMLButtonElement | null
    paused:                  boolean
    isRecording:             boolean
    isMuted:                 boolean
    isFullscreen:            boolean
}

interface RenderPreviewStatsParams {
    previewResolution: HTMLElement | null
    previewFps:        HTMLElement | null
    previewTime:       HTMLElement | null
    canvasWidth:       number
    canvasHeight:      number
    fps:               number
    timeMs:            number
}

export function renderPreviewControls(params: RenderPreviewControlsParams) {
    const {
        previewPlayToggle,
        previewRecordToggle,
        previewMuteToggle,
        previewFullscreenToggle,
        paused,
        isRecording,
        isMuted,
        isFullscreen,
    } = params

    if (previewPlayToggle) {
        previewPlayToggle.textContent = paused ? '▶' : '⏸'
        previewPlayToggle.classList.toggle('active', paused)
        previewPlayToggle.setAttribute('aria-label', paused ? 'Play' : 'Pause')
    }

    if (previewRecordToggle) {
        previewRecordToggle.classList.toggle('recording', isRecording)
        previewRecordToggle.setAttribute('aria-label', isRecording ? 'Stop recording' : 'Start recording')
        previewRecordToggle.textContent = isRecording ? '⏹' : '⏺'
    }

    if (previewMuteToggle) {
        previewMuteToggle.classList.toggle('active', isMuted)
        previewMuteToggle.textContent = isMuted ? '🔇' : '🔈'
        previewMuteToggle.setAttribute('aria-label', isMuted ? 'Unmute' : 'Mute')
    }

    if (previewFullscreenToggle) {
        previewFullscreenToggle.classList.toggle('active', isFullscreen)
        previewFullscreenToggle.textContent = isFullscreen ? '⤡' : '⤢'
        previewFullscreenToggle.setAttribute('aria-label', isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen')
    }
}

export function renderPreviewStats(params: RenderPreviewStatsParams) {
    const {
        previewResolution,
        previewFps,
        previewTime,
        canvasWidth,
        canvasHeight,
        fps,
        timeMs,
    } = params
    const resolution = `${canvasWidth} x ${canvasHeight}`

    if (previewResolution) {
        previewResolution.textContent = resolution
    }

    if (previewFps) {
        previewFps.textContent = fps.toFixed(1)
    }

    if (previewTime) {
        previewTime.textContent = `${(timeMs / 1000).toFixed(2)}s`
    }
}
