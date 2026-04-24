import { type BuiltinUniformName, type UniformLayout, calculateUniformLayout, createUniformCode, createUniformValues } from '../../tools/uniform'
import { PROJECT_SCHEMA_VERSION } from '../constants'
import type { ProjectStateV1, ShaderChannel, TextureSource } from '../types'

export interface UniformSelectionConfig {
    selectedUniformNames: BuiltinUniformName[]
    uniformCode:          string
    uniformLayout:        UniformLayout[]
    uniformLength:        number
}

interface CreateProjectStateParams {
    activeChannelId:      string
    selectedUniformNames: BuiltinUniformName[]
    uploadedTextures:     TextureSource[]
    channels:             ShaderChannel[]
}

interface LoadedProjectStateSnapshot {
    channels:         ShaderChannel[]
    activeChannelId:  string
    uploadedTextures: TextureSource[]
    uniforms:         BuiltinUniformName[]
}

export function createUniformSelectionConfig(names: BuiltinUniformName[]): UniformSelectionConfig {
    const selectedUniformNames = [...names]
    const uniforms = createUniformValues(selectedUniformNames)
    const layout = calculateUniformLayout(uniforms)

    return {
        selectedUniformNames,
        uniformCode:   createUniformCode(uniforms),
        uniformLayout: layout.layout,
        uniformLength: layout.totalFloatCount,
    }
}

export function createProjectStateSnapshot(params: CreateProjectStateParams): ProjectStateV1 {
    const { activeChannelId, selectedUniformNames, uploadedTextures, channels } = params

    return {
        version:         PROJECT_SCHEMA_VERSION,
        activeChannelId,
        uniforms:        [...selectedUniformNames],
        textures:        uploadedTextures.map(texture => ({ ...texture })),
        channels:        channels.map(channel => ({
            id:     channel.id,
            name:   channel.name,
            code:   channel.code,
            inputs: [...channel.inputs],
        })),
    }
}

export function createLoadedProjectStateSnapshot(state: ProjectStateV1): LoadedProjectStateSnapshot {
    return {
        channels:         state.channels,
        activeChannelId:  state.activeChannelId,
        uploadedTextures: state.textures ?? [],
        uniforms:         state.uniforms,
    }
}
