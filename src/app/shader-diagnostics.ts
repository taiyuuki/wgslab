import type { ShaderBuildMeta, ShaderCompilationError, ShaderDiagnostic } from './types'

export function mapCompilationMessages(error: ShaderCompilationError, shaderBuildMeta: Map<string, ShaderBuildMeta>, getMarkerSeverity: (severityText: string) => number): ShaderDiagnostic[] {
    const channelId = error.pass || getPassNameFromCompilationCause(error.cause)

    if (!channelId) {
        return []
    }

    const meta = shaderBuildMeta.get(channelId)

    return error.messages.map(message => {
        const compiledLine = message.lineNum
        const compiledColumn = message.linePos
        const userLine = meta && compiledLine > meta.prefixLineCount
            ? compiledLine - meta.prefixLineCount
            : null

        return {
            channelId,
            channelName:     meta?.channelName ?? channelId,
            compiledLine,
            compiledColumn,
            userLine,
            userColumn:      compiledColumn,
            severity:        getMarkerSeverity(message.type),
            message:         message.message.trim(),
        }
    })
}

export function parseShaderDiagnostics(rawMessage: string, shaderBuildMeta: Map<string, ShaderBuildMeta>, getMarkerSeverity: (severityText: string) => number): ShaderDiagnostic[] {
    const diagnostics: ShaderDiagnostic[] = []
    const pattern = /^\[WGSL (\w+)] Shader compilation failed for pass (\S+) \((\d+):(\d+)\): (.*)$/gm

    for (const match of rawMessage.matchAll(pattern)) {
        const [, severityText, channelId, lineText, columnText, message] = match
        const meta = shaderBuildMeta.get(channelId)
        const compiledLine = Number(lineText)
        const compiledColumn = Number(columnText)
        const userLine = meta && compiledLine > meta.prefixLineCount
            ? compiledLine - meta.prefixLineCount
            : null

        diagnostics.push({
            channelId,
            channelName:     meta?.channelName ?? channelId,
            compiledLine,
            compiledColumn,
            userLine,
            userColumn:      compiledColumn,
            severity:        getMarkerSeverity(severityText),
            message:         message.trim(),
        })
    }

    return diagnostics
}

export function isShaderCompilationError(error: unknown): error is ShaderCompilationError {
    return isRecord(error)
        && typeof error.cause === 'string'
        && typeof error.pass === 'string'
        && Array.isArray(error.messages)
        && error.messages.every(message => isGpuCompilationMessageLike(message))
}

function getPassNameFromCompilationCause(cause: string) {
    return /^\[WGSL \w+] Shader compilation failed for pass (\S+) /m.exec(cause)?.[1] ?? null
}

function isGpuCompilationMessageLike(message: unknown): message is GPUCompilationMessage {
    return isRecord(message)
        && typeof message.message === 'string'
        && typeof message.lineNum === 'number'
        && typeof message.linePos === 'number'
        && typeof message.type === 'string'
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object'
}
