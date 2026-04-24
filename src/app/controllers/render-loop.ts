export class RenderLoopController {
    private animationFrameId: number | null = null

    start(render: (timestampMs: number) => void) {
        this.stop()

        const tick = (timestampMs: number) => {
            render(timestampMs)
            this.animationFrameId = requestAnimationFrame(tick)
        }

        this.animationFrameId = requestAnimationFrame(tick)
    }

    stop() {
        if (this.animationFrameId === null) {
            return
        }

        cancelAnimationFrame(this.animationFrameId)
        this.animationFrameId = null
    }
}
