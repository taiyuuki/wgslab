export interface ClockFrameState {
    timeMs:   number
    frame:    number
    deltaMs:  number
    rendered: boolean
}

export class PlaybackClock {
    private paused = false
    private elapsedBeforePauseMs = 0
    private resumeTimestampMs = 0
    private frame = 0
    private lastRenderTimestampMs: number | null = null

    constructor(nowMs: number) {
        this.resumeTimestampMs = nowMs
    }

    isPaused() {
        return this.paused
    }

    setPaused(paused: boolean, nowMs: number) {
        if (paused === this.paused) {
            return
        }

        if (paused) {
            this.elapsedBeforePauseMs = this.getTimeMs(nowMs)
            this.paused = true
            this.lastRenderTimestampMs = null

            return
        }

        this.resumeTimestampMs = nowMs
        this.paused = false
        this.lastRenderTimestampMs = null
    }

    reset(nowMs: number) {
        this.elapsedBeforePauseMs = 0
        this.resumeTimestampMs = nowMs
        this.frame = 0
        this.lastRenderTimestampMs = null
    }

    getTimeMs(nowMs: number) {
        if (this.paused) {
            return this.elapsedBeforePauseMs
        }

        return this.elapsedBeforePauseMs + Math.max(nowMs - this.resumeTimestampMs, 0)
    }

    getFrame() {
        return this.frame
    }

    nextFrame(nowMs: number): ClockFrameState {
        const timeMs = this.getTimeMs(nowMs)

        if (this.paused) {
            return {
                timeMs,
                frame:    this.frame,
                deltaMs:  0,
                rendered: false,
            }
        }

        const deltaMs = this.lastRenderTimestampMs === null
            ? 0
            : Math.max(nowMs - this.lastRenderTimestampMs, 0)

        this.lastRenderTimestampMs = nowMs
        this.frame += 1

        return {
            timeMs,
            frame:    this.frame,
            deltaMs,
            rendered: true,
        }
    }
}
