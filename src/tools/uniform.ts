export type UniformType = 'f32' | 'vec2f' | 'vec3f' | 'vec4f'

export interface BuiltinUniformDefinition {
    label: string
    type:  UniformType
}

export type BuiltinUniformName = keyof typeof BUILTIN_UNIFORMS

export interface UniformValue {
    name:     BuiltinUniformName
    type:     UniformType
    builtin?: boolean
}

export interface UniformLayout {
    name:    BuiltinUniformName
    type:    UniformType
    offset:  number
    size:    number
    builtin: boolean
}

export interface UniformLayoutResult {
    layout:          UniformLayout[]
    totalByteSize:   number
    totalFloatCount: number
}

export interface UniformChangeDetail extends UniformLayoutResult {
    uniforms:    UniformValue[]
    uniformCode: string
}

export const BUILTIN_UNIFORMS = {
    time: {
        label: 'Time',
        type:  'f32',
    },
    frame: {
        label: 'Frame Delta',
        type:  'f32',
    },
    resolution: {
        label: 'Resolution',
        type:  'vec2f',
    },
    mouse: {
        label: 'Mouse',
        type:  'vec3f',
    },
    mouse_last: {
        label: 'Mouse Last',
        type:  'vec3f',
    },
    keyboard: {
        label: 'Keyboard',
        type:  'vec4f',
    },
} as const satisfies Record<string, BuiltinUniformDefinition>

const ALIGNMENT: Record<UniformType, number> = {
    f32:   4,
    vec2f: 8,
    vec3f: 16,
    vec4f: 16,
}

const SIZE: Record<UniformType, number> = {
    f32:   4,
    vec2f: 8,
    vec3f: 12,
    vec4f: 16,
}

export function createUniformValues(names: Iterable<BuiltinUniformName>): UniformValue[] {
    return [...names].map(name => ({
        name,
        type:    BUILTIN_UNIFORMS[name].type,
        builtin: true,
    }))
}

export function calculateUniformLayout(uniforms: UniformValue[]): UniformLayoutResult {
    const layout: UniformLayout[] = []
    let currentOffset = 0

    for (const uniform of uniforms) {
        const alignment = ALIGNMENT[uniform.type]
        const padding = (alignment - currentOffset % alignment) % alignment
        currentOffset += padding

        layout.push({
            name:    uniform.name,
            type:    uniform.type,
            offset:  currentOffset,
            size:    SIZE[uniform.type],
            builtin: uniform.builtin ?? false,
        })

        currentOffset += SIZE[uniform.type]
    }

    const totalByteSize = alignTo(currentOffset, 16)

    return {
        layout,
        totalByteSize,
        totalFloatCount: totalByteSize / 4,
    }
}

export function createUniformCode(uniforms: UniformValue[]): string {
    if (uniforms.length === 0) {
        return ''
    }

    const fields = uniforms
        .map(uniform => `    ${uniform.name}: ${uniform.type},`)
        .join('\n')

    return `struct Uniforms {
${fields}
}
@group(0) @binding(0) var<uniform> uniforms: Uniforms;
`
}

export function getUniformFloatOffset(layout: UniformLayout[], name: BuiltinUniformName): number | null {
    const item = layout.find(uniform => uniform.name === name)

    return item ? item.offset / 4 : null
}

function alignTo(value: number, alignment: number): number {
    return value + (alignment - value % alignment) % alignment
}
