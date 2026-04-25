import { BUILTIN_UNIFORMS, type BuiltinUniformName } from '../tools/uniform'
import { BUILTIN_TEXTURES, DEFAULT_IMAGE_SHADER, DEFAULT_UNIFORM_NAMES, PROJECT_SCHEMA_VERSION, PROJECT_STORAGE_KEY } from './constants'
import type { ChannelInputTiming, ProjectStateV1, ShaderChannel, ShaderChannelInputSlot, TextureSource } from './types'

export function loadProjectState(): ProjectStateV1 | null {
    try {
        const rawState = localStorage.getItem(PROJECT_STORAGE_KEY)

        if (!rawState) {
            return null
        }

        return normalizeProjectState(JSON.parse(rawState))
    }
    catch(err) {
        console.warn('Failed to load saved WGSLab project.', err)

        return null
    }
}

export function parseProjectState(value: unknown): ProjectStateV1 | null {
    return normalizeProjectState(value)
}

export function persistProjectState(state: ProjectStateV1) {
    try {
        localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(state))
    }
    catch(err) {
        console.warn('Failed to save WGSLab project.', err)
    }
}

export function clearProjectState() {
    try {
        localStorage.removeItem(PROJECT_STORAGE_KEY)
    }
    catch(err) {
        console.warn('Failed to clear saved WGSLab project.', err)
    }
}

function normalizeProjectState(value: unknown): ProjectStateV1 | null {
    if (!isRecord(value) || value.version !== PROJECT_SCHEMA_VERSION || !Array.isArray(value.channels)) {
        return null
    }

    const channels = value.channels
        .map(channel => normalizeChannel(channel))
        .filter(channel => channel !== null)

    if (channels.length === 0) {
        return null
    }

    if (!channels.some(channel => channel.id === 'image')) {
        channels.push({
            id:     'image',
            name:   'Image',
            code:   DEFAULT_IMAGE_SHADER,
            inputs: [],
        })
    }

    const channelIds = new Set(channels.map(channel => channel.id))
    const textures = Array.isArray(value.textures)
        ? value.textures.map(texture => normalizeTextureSource(texture)).filter(texture => texture !== null)
        : []
    const textureIds = new Set([...BUILTIN_TEXTURES.map(texture => texture.id), ...textures.map(texture => texture.id)])

    channels.forEach(channel => {
        channel.inputs = normalizeInputs(channel.inputs, channelIds, textureIds, channel.id)
    })

    const activeChannelId = typeof value.activeChannelId === 'string' && channelIds.has(value.activeChannelId)
        ? value.activeChannelId
        : 'image'
    const uniforms = Array.isArray(value.uniforms)
        ? value.uniforms.filter(name => isBuiltinUniformName(name))
        : [...DEFAULT_UNIFORM_NAMES]

    return {
        version: PROJECT_SCHEMA_VERSION,
        activeChannelId,
        uniforms,
        channels,
        textures,
    }
}

function normalizeChannel(value: unknown): ShaderChannel | null {
    if (!isRecord(value)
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

function normalizeInputs(inputs: ShaderChannelInputSlot[], channelIds: Set<string>, textureIds: Set<string>, ownerId: string): ShaderChannelInputSlot[] {
    return Array.from({ length: 4 }, (_, index) => {
        const input = inputs[index]

        if (!isRecord(input)) {
            return null
        }

        if ((input.type === 'channel' || !('type' in input))
            && typeof input.channelId === 'string'
            && input.channelId !== ownerId
            && input.channelId !== 'image'
            && channelIds.has(input.channelId)) {
            return {
                type:      'channel',
                channelId: input.channelId,
                timing:    getChannelInputTiming(input.timing),
            }
        }

        if (input.type === 'texture'
            && typeof input.textureId === 'string'
            && textureIds.has(input.textureId)) {
            return {
                type:      'texture',
                textureId: input.textureId,
            }
        }

        return null
    })
}

function normalizeTextureSource(value: unknown): TextureSource | null {
    if (!isRecord(value)
        || typeof value.id !== 'string'
        || !value.id.startsWith('upload:')
        || typeof value.name !== 'string'
        || typeof value.url !== 'string'
        || !value.url.startsWith('data:image/')) {
        return null
    }

    return {
        id:     value.id,
        name:   value.name,
        url:    value.url,
        width:  typeof value.width === 'number' ? value.width : undefined,
        height: typeof value.height === 'number' ? value.height : undefined,
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object'
}

function isBuiltinUniformName(value: unknown): value is BuiltinUniformName {
    return typeof value === 'string' && value in BUILTIN_UNIFORMS
}

function getChannelInputTiming(value: unknown): ChannelInputTiming {
    return value === 'previous' ? 'previous' : 'current'
}
