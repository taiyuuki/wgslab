import { describe, expect, it } from 'vitest'
import type { ShaderChannel } from '../types'
import {
    createLoadedProjectStateSnapshot,
    createProjectStateSnapshot,
    createUniformSelectionConfig,
} from './project-persistence'

describe('project-persistence', () => {
    it('creates uniform selection config from builtin names', () => {
        const config = createUniformSelectionConfig(['time', 'mouse'])

        expect(config.selectedUniformNames).toEqual(['time', 'mouse'])
        expect(config.uniformCode).toContain('struct Uniforms')
        expect(config.uniformCode).toContain('time: f32')
        expect(config.uniformLayout.length).toBeGreaterThan(0)
        expect(config.uniformLength).toBeGreaterThan(0)
    })

    it('creates project state snapshot as serializable copy', () => {
        const channels: ShaderChannel[] = [
            {
                id:     'buffer-a',
                name:   'Buffer A',
                code:   'code',
                inputs: [{ type: 'texture', textureId: 'builtin:noise' }],
            },
        ]
        const textures = [{ id: 'upload:1', name: 'T', url: 'data:image/png;base64,aaa' }]
        const state = createProjectStateSnapshot({
            activeChannelId:      'buffer-a',
            selectedUniformNames: ['time'],
            uploadedTextures:     textures,
            channels,
        })

        channels[0].name = 'mutated'
        textures[0].name = 'mutated'
        channels[0].inputs[0] = null

        expect(state.activeChannelId).toBe('buffer-a')
        expect(state.uniforms).toEqual(['time'])
        expect(state.channels[0].name).toBe('Buffer A')
        expect(state.channels[0].inputs[0]).toEqual({ type: 'texture', textureId: 'builtin:noise' })
        expect(state.textures?.[0].name).toBe('T')
    })

    it('creates loaded snapshot with texture fallback', () => {
        const snapshot = createLoadedProjectStateSnapshot({
            version:         1,
            activeChannelId: 'image',
            uniforms:        ['time'],
            channels:        [{ id: 'image', name: 'Image', code: '', inputs: [] }],
        })

        expect(snapshot.activeChannelId).toBe('image')
        expect(snapshot.uploadedTextures).toEqual([])
        expect(snapshot.uniforms).toEqual(['time'])
    })
})
