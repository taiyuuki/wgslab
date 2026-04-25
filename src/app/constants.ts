import { type BuiltinUniformName, calculateUniformLayout, createUniformCode, createUniformValues } from '../tools/uniform'
import type { TextureSource } from './types'

export const PROJECT_STORAGE_KEY = 'wgslab.project.v1'
export const PROJECT_SCHEMA_VERSION = 1 as const

export const DEFAULT_UNIFORM_NAMES = ['time', 'frame', 'resolution', 'mouse', 'mouse_last'] as const satisfies BuiltinUniformName[]
export const DEFAULT_UNIFORMS = createUniformValues(DEFAULT_UNIFORM_NAMES)
export const DEFAULT_UNIFORM_LAYOUT = calculateUniformLayout(DEFAULT_UNIFORMS)
export const DEFAULT_UNIFORM_CODE = createUniformCode(DEFAULT_UNIFORMS)

export const BUILTIN_TEXTURES = [
    { id: 'builtin:London', name: 'London', url: '/textures/London.jpg' },
    { id: 'builtin:Abstract1', name: 'Abstract1', url: '/textures/Abstract1.jpg' },
    { id: 'builtin:Abstract2', name: 'Abstract2', url: '/textures/Abstract2.jpg' },
    { id: 'builtin:Abstract3', name: 'Abstract3', url: '/textures/Abstract3.jpg' },
    { id: 'builtin:fur', name: 'Fur', url: '/textures/fur.png' },
    { id: 'builtin:noise', name: 'Noise', url: '/textures/noise.png' },
    { id: 'builtin:perlin-256', name: 'Perlin 256', url: '/textures/perlin_256.png' },
    { id: 'builtin:phase', name: 'Phase', url: '/textures/phase.png' },
    { id: 'builtin:refractnormal', name: 'Refract Normal', url: '/textures/refractnormal.png' },
] as const satisfies TextureSource[]

export const SHADER_PREFIX = `struct VSOut {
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

export const DEFAULT_BUFFER_SHADER = `
@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let mouse = uniforms.mouse.xy;
    let click = uniforms.mouse.z;
    let color = vec3<f32>(0.5 + 0.5 * cos(uniforms.time + uv.xyx + vec3<f32>(0.0, 2.0, 4.0)));
    let cursor = smoothstep(0.035, 0.0, distance(uv, mouse));

    return vec4<f32>(mix(color, vec3f(1.0, 0.9, 0.2), cursor * max(click, 0.25)), 1.0);
}
`

export const DEFAULT_IMAGE_SHADER = `
@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let source = textureSample(channel0, channelSampler, uv);
    let vignette = smoothstep(0.85, 0.2, distance(uv, vec2f(0.5)));

    return vec4<f32>(source.rgb * vignette, 1.0);
}
`

export const DEFAULT_NEW_CHANNEL_SHADER = `
@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let color = vec3<f32>(0.5 + 0.5 * cos(uniforms.time + uv.xyx + vec3<f32>(0.0, 2.0, 4.0)));

    return vec4<f32>(color, 1.0);
}
`
