import type { WGSLRenderer } from 'wgsl-renderer'
import { createWGSLRenderer } from 'wgsl-renderer'
import app_template from './app.html?raw'
import app_css from './app.css?inline'
import { monaco } from './editor/editor-env'
import './components/uniforms/uniform'

const DEFAULT_UNIFORM_CODE = `struct Uniforms {
    time: f32,
}
@group(0) @binding(0) var<uniform> uniforms: Uniforms;
`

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

export class App extends HTMLElement {
    private editor:   monaco.editor.IStandaloneCodeEditor | null = null
    private canvas:   HTMLCanvasElement | null = null
    private renderer: WGSLRenderer | null = null

    constructor() {
        super()
        this.innerHTML = `
        <style>
        ${app_css}
        </style>
        ${app_template}
        `
    }

    connectedCallback() {
        this.initEditor()
        this.initGPU()
    }

    private initEditor() {
        const container = this.querySelector('#editor-pane') as HTMLElement
        this.editor = monaco.editor.create(container, {
            value:                this.getDefaultShader(),
            language:             'wgsl',
            theme:                'vs-dark',
            automaticLayout:      true,

            // Work around flaky key handling / IME issues with the native EditContext path.
            editContext:          false,
            minimap:              { enabled: false },
            fontSize:             14,
            lineNumbers:          'on',
        })

        this.editor.onDidChangeModelContent(async() => {
            this.renderer?.reset()
            const uniforms = this.renderer!.createUniforms(1)

            this.renderer?.addPass({
                name:       'pass',
                shaderCode: SHADER_PREFIX + DEFAULT_UNIFORM_CODE + (this.editor?.getValue() ?? ''),
                resources:  [uniforms.getBuffer()],
            })
            try {
                await this.renderer?.validateShaders()
                this.renderer?.loopRender(t => {
                    uniforms.values[0] = t / 1000
                    uniforms.apply()
                })
            }
            catch {
                console.warn('shader error')
            }
        })
    }

    private async initGPU() {
        this.canvas = document.querySelector('#gpu-canvas')
        if (this.canvas) {
            this.renderer = await createWGSLRenderer(this.canvas)
            const unifroms = this.renderer.createUniforms(1)
            this.renderer?.addPass({
                name:       'my-pass',
                shaderCode: SHADER_PREFIX + DEFAULT_UNIFORM_CODE + this.getDefaultShader(),
                resources:  [unifroms?.getBuffer()],
            })
            try {
                await this.renderer?.validateShaders()
                this.renderer?.loopRender(t => {
                    unifroms.values[0] = t / 1000
                    unifroms.apply()
                })
            }
            catch {
                console.warn('shader error')
            }
        }

    }

    private getDefaultShader(): string {
        return `
@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let color = vec3<f32>(0.5 + 0.5 * cos(uniforms.time + uv.xyx + vec3<f32>(0.0, 2.0, 4.0)));

    return vec4<f32>(color, 1.0);
}
`
    }
}

customElements.define('wgsl-app', App)
