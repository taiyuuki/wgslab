import * as monaco from 'monaco-editor'

// Worker 配置保持不变
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'

self.MonacoEnvironment = {
    getWorker(_: any, _label: string) {

        return new editorWorker()
    },
}

// 注册 WGSL 语言
monaco.languages.register({ id: 'wgsl' })

// 设置 Token Provider（语法高亮）
monaco.languages.setMonarchTokensProvider('wgsl', {
    defaultToken: 'invalid',
    tokenPostfix: '.wgsl',

    keywords: [
        'alias', 'break', 'case', 'const', 'const_assert', 'continue', 'continuing',
        'default', 'diagnostic', 'discard', 'else', 'enable', 'false', 'fn', 'for',
        'if', 'let', 'loop', 'override', 'return', 'struct', 'switch', 'true',
        'var', 'while', 'bitcast',
    ],

    typeKeywords: [
        'bool', 'f16', 'f32', 'i32', 'u32', 'void', 'vec2', 'vec3', 'vec4',
        'mat2x2', 'mat2x3', 'mat2x4', 'mat3x2', 'mat3x3', 'mat3x4',
        'mat4x2', 'mat4x3', 'mat4x4', 'vec2f', 'vec3f', 'vec4f', 'mat2x2f',
        'mat2x3f', 'mat2x4f', 'mat3x2f', 'mat3x3f', 'mat3x4f',
        'mat4x2f', 'mat4x3f', 'mat4x4f', 'array', 'atomic', 'ptr',
        'sampler', 'sampler_comparison', 'texture_1d', 'texture_2d',
        'texture_2d_array', 'texture_3d', 'texture_cube', 'texture_cube_array',
        'texture_storage_1d', 'texture_storage_2d', 'texture_storage_2d_array',
        'texture_storage_3d', 'texture_depth_2d', 'texture_depth_2d_array',
        'texture_depth_cube', 'texture_depth_cube_array', 'texture_depth_multisampled_2d',
    ],

    builtins: [
        'abs', 'acos', 'acosh', 'all', 'any', 'arrayLength', 'asin', 'asinh', 'atan',
        'atanh', 'atan2', 'ceil', 'clamp', 'cos', 'cosh', 'countLeadingZeros',
        'countOneBits', 'countTrailingZeros', 'cross', 'degrees', 'determinant',
        'distance', 'dot', 'dpdx', 'dpdxCoarse', 'dpdxFine', 'dpdy', 'dpdyCoarse',
        'dpdyFine', 'exp', 'exp2', 'extractBits', 'faceForward', 'firstLeadingBit',
        'firstTrailingBit', 'floor', 'fma', 'fract', 'frexp', 'fwidth', 'fwidthCoarse',
        'fwidthFine', 'insertBits', 'inverseSqrt', 'ldexp', 'length', 'log', 'log2',
        'max', 'min', 'mix', 'modf', 'normalize', 'pack2x16float', 'pack2x16snorm',
        'pack2x16unorm', 'pack4x8snorm', 'pack4x8unorm', 'pow', 'quantizeToF16',
        'radians', 'reflect', 'refract', 'reverseBits', 'round', 'saturate', 'select',
        'sign', 'sin', 'sinh', 'smoothstep', 'sqrt', 'step', 'storageBarrier',
        'tan', 'tanh', 'transpose', 'trunc', 'unpack2x16float', 'unpack2x16snorm',
        'unpack2x16unorm', 'unpack4x8snorm', 'unpack4x8unorm', 'workgroupBarrier',
        'workgroupUniformLoad', 
        'uniforms', 'channel0', 'channel1', 'channel2', 'channel3', 'channelSampler',
        'iChannelTime', 'iChannelResolution',
    ],

    operators: [
        '=', '>', '<', '!', '~',
        '==', '<=', '>=', '!=', '&&', '||', '->',
        '+', '-', '*', '/', '&', '|', '^', '%', '<<', '>>',
        '+=', '-=', '*=', '/=', '&=', '|=', '^=', '%=', '<<=', '>>=',
    ],

    symbols: /[!%&*+/:<=>?^|~-]+/,

    tokenizer: {
        root: [
            [/@[A-Z_a-z]\w*/, 'annotation'],
            [/[A-Z_a-z]\w*/, {
                cases: {
                    '@typeKeywords': 'keyword.type',
                    '@keywords':     'keyword',
                    '@builtins':     'type.identifier',
                    '@default':      'identifier',
                },
            }],
            { include: '@whitespace' },
            [/[()[\]{}]/, '@brackets'],
            [/@symbols/, { cases: { '@operators': 'operator', '@default': '' } }],
            [/(?:\d+\.\d*|\.\d+)(?:[Ee][+-]?\d+)?[fh]?/, 'number.float'],
            [/\d+[Ee][+-]?\d+[fh]?/, 'number.float'],
            [/0[Xx][\dA-Fa-f]+[iu]?/, 'number.hex'],
            [/\d+[iu]?/, 'number'],
            [/[,.;]/, 'delimiter'],
            [/"([^"\\]|\\.)*$/, 'string.invalid'],
            [/"/, { token: 'string.quote', bracket: '@open', next: '@string' }],
        ],

        string: [
            [/[^"\\]+/, 'string'],
            [/\\./, 'string.escape'],
            [/"/, { token: 'string.quote', bracket: '@close', next: '@pop' }],
        ],

        whitespace: [
            [/[\t\n\r ]+/, 'white'],
            [/\/\*/, 'comment', '@comment'],
            [/\/\/.*$/, 'comment'],
        ],

        comment: [
            [/[^*/]+/, 'comment'],
            [/\*\//, 'comment', '@pop'],
            [/[*/]/, 'comment'],
        ],
    },
})

// 可选：设置语言配置（括号匹配、注释等）
monaco.languages.setLanguageConfiguration('wgsl', {
    comments: {
        lineComment:  '//',
        blockComment: ['/*', '*/'],
    },
    brackets: [
        ['{', '}'],
        ['[', ']'],
        ['(', ')'],
    ],
    autoClosingPairs: [
        { open: '{', close: '}' },
        { open: '[', close: ']' },
        { open: '(', close: ')' },
        { open: '"', close: '"' },
    ],
})

export { monaco }
