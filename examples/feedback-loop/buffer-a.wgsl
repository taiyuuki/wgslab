@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let prev = textureSample(channel0, channelSampler, uv).rgb;
    let seed = vec3<f32>(
        0.5 + 0.5 * sin(uniforms.time * 0.90 + uv.x * 9.0),
        0.5 + 0.5 * sin(uniforms.time * 1.10 + uv.y * 8.0),
        0.5 + 0.5 * sin(uniforms.time * 0.70 + (uv.x + uv.y) * 6.0),
    );
    let pulse = 0.08 * vec3<f32>(
        sin(uniforms.time + uv.x * 40.0),
        cos(uniforms.time * 1.2 + uv.y * 35.0),
        sin(uniforms.time * 0.7 + uv.x * 30.0 + uv.y * 20.0),
    );
    let injected = clamp(seed * 0.45 + pulse * 0.35, vec3<f32>(0.0), vec3<f32>(1.0));
    let color = max(prev * 0.985, injected);

    return vec4<f32>(clamp(color, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
