export class FrameStatsTracker {
    private frameDurationsMs:    number[] = []
    private readonly maxSamples: number
    private fps = 0

    constructor(maxSamples = 30) {
        this.maxSamples = maxSamples
    }

    recordFrame(deltaMs: number) {
        if (deltaMs <= 0) {
            return
        }

        this.frameDurationsMs.push(deltaMs)

        if (this.frameDurationsMs.length > this.maxSamples) {
            this.frameDurationsMs.shift()
        }

        const total = this.frameDurationsMs.reduce((sum, sample) => sum + sample, 0)
        const average = total / this.frameDurationsMs.length

        this.fps = average > 0 ? 1000 / average : 0
    }

    clearFps() {
        this.fps = 0
    }

    reset() {
        this.frameDurationsMs = []
        this.fps = 0
    }

    getFps() {
        return this.fps
    }
}
