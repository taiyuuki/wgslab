@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let source = textureSample(channel0, channelSampler, uv).rgb;
    let vignette = smoothstep(0.95, 0.25, distance(uv, vec2<f32>(0.5, 0.5)));
    let color = pow(source * vignette * 1.6, vec3<f32>(0.8));

    return vec4<f32>(color, 1.0);
}
