# WGSLab

English | [中文](./README.zh-CN.md)

[Live Playground](https://wgslab.netlify.app/)

WGSLab is a WebGPU-based WGSL shader playground for multi-pass authoring, real-time preview, input debugging, and project sharing. It works as a lightweight local environment with a Shadertoy-like workflow.

## Features

- Real-time WGSL editing and compilation (Monaco editor)
- Multi-pass rendering pipeline (`Buffer A/B/...` + `Image`)
- 4 input slots per pass, with support for:
  - Other channels (`Current Frame` / `Previous Frame`)
  - Built-in textures
  - Uploaded textures
- Built-in uniforms (such as `time`, `resolution`, `mouse`) with selectable layout
- Error panel with shader diagnostic mapping
- Preview controls: play/pause, reset time, mute, fullscreen, recording
- Project persistence (`localStorage`), JSON import/export, compressed share links

## Requirements

- Node.js 18+
- pnpm 10+
- A modern browser with WebGPU support (latest Chrome/Edge recommended)

## Dependencies

- [wgsl-renderer](https://github.com/taiyuuki/wgsl-renderer)

- [Monaco Editor](https://github.com/microsoft/monaco-editor)

## Quick Start

```bash
pnpm install
pnpm dev
```

The dev server runs on `https://localhost:10010` by default.

On first launch, your browser may ask you to trust a local HTTPS certificate.

## Scripts

```bash
pnpm dev      # start local dev server
pnpm build    # type-check + production build
pnpm preview  # preview production build
pnpm test     # run unit tests (Vitest)
pnpm lint     # run ESLint with auto-fix
```

## Workflow

1. Write WGSL code in the editor for the active channel.
2. Click `Compile` to build and render.
3. Assign sources to `Channel 0-3` in the input panel.
4. Use `Full WGSL` to inspect generated full shader code.
5. Use `Export` / `Import` / `Share` for project portability.

## Project JSON Format (Import/Export)

Core fields:

```json
{
  "version": 1,
  "activeChannelId": "image",
  "uniforms": ["time", "frame", "resolution", "mouse", "mouse_last"],
  "textures": [
    {
      "id": "upload:...",
      "name": "my-texture.png",
      "url": "data:image/png;base64,..."
    }
  ],
  "channels": [
    {
      "id": "buffer-a",
      "name": "Buffer A",
      "code": "@fragment ...",
      "inputs": [
        { "type": "channel", "channelId": "buffer-b", "timing": "previous" },
        null,
        null,
        null
      ]
    },
    {
      "id": "image",
      "name": "Image",
      "code": "@fragment ...",
      "inputs": []
    }
  ]
}
```

## Examples

Example shaders are available in `examples/`:

- `examples/cursor-ripple`
- `examples/feedback-loop`
- `examples/raindrop-glass`
- `examples/star-nest`

`examples/feedback-loop/README.md` demonstrates a typical `Current Frame / Previous Frame` feedback setup.

## Project Structure

```text
src/
  app.ts                    # main app component and render flow
  app.html                  # main UI template
  app.css                   # main UI styles
  app/                      # core modules (state, rendering, diagnostics, controllers)
  components/               # web components (uniform, confirm-dialog)
  editor/                   # Monaco + WGSL language setup
  tools/                    # utility helpers (uniform layout, etc.)
examples/                   # shader examples
public/textures/            # built-in textures
```

## Deployment

`netlify.toml` is included in this repository.

Build command:

```bash
pnpm build
```

Publish directory: `dist/`.

## License

ISC
