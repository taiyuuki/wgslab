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
        const normalizedMessage = message.message.trim()
        const userLineBase = meta && compiledLine > meta.prefixLineCount
            ? compiledLine - meta.prefixLineCount
            : null
        const userLine = mapUserLine(userLineBase, compiledColumn, normalizedMessage)

        return {
            channelId,
            channelName:     meta?.channelName ?? channelId,
            compiledLine,
            compiledColumn,
            userLine,
            userColumn:      compiledColumn,
            severity:        getMarkerSeverity(message.type),
            message:         normalizedMessage,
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
        const normalizedMessage = message.trim()
        const userLineBase = meta && compiledLine > meta.prefixLineCount
            ? compiledLine - meta.prefixLineCount
            : null
        const userLine = mapUserLine(userLineBase, compiledColumn, normalizedMessage)

        diagnostics.push({
            channelId,
            channelName:     meta?.channelName ?? channelId,
            compiledLine,
            compiledColumn,
            userLine,
            userColumn:      compiledColumn,
            severity:        getMarkerSeverity(severityText),
            message:         normalizedMessage,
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

function mapUserLine(userLineBase: number | null, compiledColumn: number, message: string) {
    if (!userLineBase || userLineBase <= 0) {
        return null
    }

    if (compiledColumn === 1 && /expected\s+'?;'?/u.test(message) && userLineBase > 1) {
        return userLineBase - 1
    }

    return userLineBase
}
