import { describe, expect, it } from 'vitest'
import type { ShaderBuildMeta, ShaderCompilationError } from './types'
import { mapCompilationMessages, parseShaderDiagnostics } from './shader-diagnostics'

describe('shader-diagnostics', () => {
    it('maps missing semicolon errors back to declaration line when parser reports next line', () => {
        const shaderBuildMeta = new Map<string, ShaderBuildMeta>([
            ['image', {
                channelId:       'image',
                channelName:     'Image',
                prefixLineCount: 22,
            }],
        ])
        const getMarkerSeverity = () => 8
        const compilationError: ShaderCompilationError = {
            pass:     'image',
            cause:    '[WGSL error] Shader compilation failed for pass image',
            messages: [
                {
                    message: 'expected ;',
                    type:    'error',
                    lineNum: 25,
                    linePos: 1,
                    offset:  0,
                    length:  1,
                },
                {
                    message: 'expected ;',
                    type:    'error',
                    lineNum: 26,
                    linePos: 1,
                    offset:  0,
                    length:  1,
                },
            ],
        }

        const mapped = mapCompilationMessages(compilationError, shaderBuildMeta, getMarkerSeverity)
        expect(mapped).toHaveLength(2)
        expect(mapped[0].userLine).toBe(2)
        expect(mapped[1].userLine).toBe(3)

        const parsed = parseShaderDiagnostics(
            `[WGSL error] Shader compilation failed for pass image (25:1): expected ;
[WGSL error] Shader compilation failed for pass image (26:1): expected ;`,
            shaderBuildMeta,
            getMarkerSeverity,
        )
        expect(parsed).toHaveLength(2)
        expect(parsed[0].userLine).toBe(2)
        expect(parsed[1].userLine).toBe(3)
    })
})
