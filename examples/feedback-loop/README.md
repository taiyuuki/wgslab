# Feedback Loop Example (Current / Previous)

这个示例用于验证你刚加的 `current / previous` 逻辑。

## 1. 创建通道

确保至少有这 3 个通道：

- `Buffer A`
- `Buffer B`
- `Image`

## 2. 设置输入槽

- `Buffer A` 的 `Channel 0`:
  - source: `Buffer B`
  - timing: `Previous Frame`
- `Buffer B` 的 `Channel 0`:
  - source: `Buffer A`
  - timing: `Previous Frame`
- `Image` 的 `Channel 0`:
  - source: `Buffer A`
  - timing: `Current Frame`

## 3. 粘贴着色器代码

- `Buffer A` -> `buffer-a.wgsl`
- `Buffer B` -> `buffer-b.wgsl`
- `Image` -> `image.wgsl`
