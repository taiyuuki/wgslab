# WGSLab

[English](./README.md) | 中文

[Live Playground](https://wgslab.netlify.app/)

WGSLab 是一个基于 WebGPU 的 WGSL Shader 游乐场，提供多通道（Buffer / Image）编辑、实时预览、输入调试和项目分享能力。你可以把它当作一个轻量的 Shadertoy 风格本地开发环境。

## 功能特性

- 实时编辑与编译 WGSL（Monaco 编辑器）
- 多通道渲染管线（`Buffer A/B/...` + `Image`）
- 每个通道支持 4 个输入槽，支持以下输入源：
  - 其他通道（`Current Frame` / `Previous Frame`）
  - 内置纹理
  - 上传纹理
- 内置常用 Uniform（如 `time`、`resolution`、`mouse`）并可按需启用
- 错误面板和编译诊断映射
- 预览控制：播放/暂停、重置时间、静音、全屏、录屏
- 项目持久化（`localStorage`）、导入/导出（JSON）、分享链接压缩

## 环境要求

- Node.js 18+
- pnpm 10+
- 支持 WebGPU 的现代浏览器（建议最新版 Chrome / Edge）

## 核心依赖

- [wgsl-renderer](https://github.com/taiyuuki/wgsl-renderer)

- [Monaco Editor](https://github.com/microsoft/monaco-editor)

## 快速开始

```bash
pnpm install
pnpm dev
```

开发服务器默认运行在 `https://localhost:10010`。

首次使用可能需要信任本地 HTTPS 证书；若浏览器拒绝访问，请先在浏览器中确认继续访问本地站点。

## 常用命令

```bash
pnpm dev      # 本地开发
pnpm build    # TypeScript 检查 + Vite 打包
pnpm preview  # 预览生产构建
pnpm test     # 运行单元测试（Vitest）
pnpm lint     # ESLint 自动修复
```

## 使用说明

1. 在左侧编辑器编写当前通道 WGSL。
2. 点击 `Compile` 触发编译和渲染。
3. 在通道输入区给 `Channel 0-3` 绑定来源（通道或纹理）。
4. 使用 `Full WGSL` 查看最终拼接后的着色器代码。
5. 通过 `Export` 导出项目，`Import` 导回，`Share` 生成分享链接。

## 项目文件格式（导入/导出）

导入导出使用 JSON，核心字段如下：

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

## 示例

`examples/` 目录提供了多组可参考的 shader：

- `examples/cursor-ripple`
- `examples/feedback-loop`
- `examples/raindrop-glass`
- `examples/star-nest`

其中 `examples/feedback-loop/README.md` 演示了 `Current Frame / Previous Frame` 的典型接线方式。

## 目录结构

```text
src/
  app.ts                    # 主应用组件与渲染流程
  app.html                  # 主界面模板
  app.css                   # 主界面样式
  app/                      # 核心模块（状态、渲染、诊断、控制器等）
  components/               # Web Components（uniform、confirm-dialog）
  editor/                   # Monaco + WGSL 语言配置
  tools/                    # 工具函数（uniform 布局等）
examples/                   # 示例 shader
public/textures/            # 内置纹理资源
```

## 部署

仓库已包含 `netlify.toml`，默认构建命令为：

```bash
pnpm build
```

发布目录：`dist/`。

## License

ISC
