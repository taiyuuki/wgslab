const speed: f32 = 0.2;
const scroll_speed: f32 = 0.1;
const angle: f32 = 3.1415926;
const ratio: f32 = 1.0;
const strength: f32 = 0.1;
const scale: f32 = 2.0;


fn rotation2d(v: vec2<f32>, angle: f32) -> vec2<f32> {
    let c = cos(angle);
    let s = sin(angle);
    return vec2<f32>(c * v.x - s * v.y, s * v.x + c * v.y);
}

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {

    let time = uniforms.time;

    let coords_rotated = uv;
    let coords_rotated2 = uv * 1.333;
    let scroll = rotation2d(vec2<f32>(0.0, 1.0), angle) * scroll_speed * scroll_speed * time;
    var tex_coord_ripple = (coords_rotated + time * speed * speed + scroll) * scale;
    var tex_coord_ripple2 = (coords_rotated2 - time * speed * speed * 1.5 + scroll) * scale;

    let ripple_texture_adj = iChannelResolution[1].x / iChannelResolution[1].y;
    tex_coord_ripple.x *= ripple_texture_adj;
    tex_coord_ripple2.x *= ripple_texture_adj;
    tex_coord_ripple.y *= ratio;
    tex_coord_ripple2.y *= ratio;

    var mask = 1.0;
    let n1 = textureSample(channel0, channelSampler, fract(tex_coord_ripple)) * 2.0 - 1.0;
    let n2 = textureSample(channel0, channelSampler, fract(tex_coord_ripple2)) * 2.0 - 1.0;
    let normal = normalize(vec3(n1.xy + n2.xy, n1.z));

    let tex_coord = uv + normal.xy * strength * strength;

    return textureSample(channel1, channelSampler, mix(uv, tex_coord, mask));
}