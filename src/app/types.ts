import type { BindingResource } from 'wgsl-renderer'
import type { BuiltinUniformName } from '../tools/uniform'

export type InputPickerTab = 'channels' | 'textures'
export type ChannelInputTiming = 'current' | 'previous'

export type ShaderChannelInput
    = | { type: 'channel', channelId: string, timing: ChannelInputTiming }
        | { type: 'texture', textureId: string }

export type ShaderChannelInputSlot = ShaderChannelInput | null

export type OptionalBindingResource = BindingResource | undefined

export interface TextureSource {
    id:      string
    name:    string
    url:     string
    width?:  number
    height?: number
}

export interface LoadedTexture {
    source: TextureSource
    view:   GPUTextureView
}

export interface ShaderChannel {
    id:     string
    name:   string
    code:   string
    inputs: ShaderChannelInputSlot[]
}

export interface ProjectStateV1 {
    version:         1
    activeChannelId: string
    uniforms:        BuiltinUniformName[]
    channels:        ShaderChannel[]
    textures?:       TextureSource[]
}

export interface ShaderBuildMeta {
    channelId:       string
    channelName:     string
    prefixLineCount: number
}

export interface ShaderDiagnostic {
    channelId:      string
    channelName:    string
    compiledLine:   number
    compiledColumn: number
    userLine:       number | null
    userColumn:     number
    severity:       number
    message:        string
}

export interface ShaderCompilationError {
    cause:    string
    messages: GPUCompilationMessage[]
    pass:     string
}

export interface ChannelShaderRequirements {
    usesUniforms:           boolean
    usesIChannelTime:       boolean
    usesIChannelResolution: boolean
}
