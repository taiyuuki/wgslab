@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let prevA = textureSample(channel0, channelSampler, uv).rgb;
    let shiftedUv = fract(uv + vec2<f32>(0.0015, -0.0010));
    let smear = textureSample(channel0, channelSampler, shiftedUv).rgb;
    let wave = vec3<f32>(
        0.5 + 0.5 * sin(uv.x * 20.0 + uniforms.time * 0.8),
        0.5 + 0.5 * sin(uv.y * 24.0 - uniforms.time * 1.0),
        0.5 + 0.5 * sin((uv.x - uv.y) * 16.0 + uniforms.time * 0.6),
    );
    let mixed = mix(prevA, smear, 0.6);
    let color = max(mixed * 0.98, wave * 0.28);

    return vec4<f32>(clamp(color, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
