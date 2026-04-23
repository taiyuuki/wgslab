struct VSOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@location(0) p: vec3<f32>) -> VSOut {
    var o: VSOut;
    o.pos = vec4<f32>(p, 1.0);
    o.uv = p.xy * 0.5 + vec2<f32>(0.5, 0.5);
    o.uv.y = 1.0 - o.uv.y;
    return o;
}
struct Uniforms {
    time: f32,
    resolution: vec2f,
}
@group(0) @binding(0) var<uniform> uniforms: Uniforms;

@group(0) @binding(1) var channel0: texture_2d<f32>;
@group(0) @binding(5) var channelSampler: sampler;


const backgroundBlur: f32 = 0.1;
const rainAmount: f32 = 1.0;

fn s(a: f32, b: f32, t: f32) -> f32 {
    return smoothstep(a, b, t);
}

fn n13(p: f32) -> vec3<f32> {
    var p3 = fract(vec3<f32>(p) * vec3<f32>(0.1031, 0.11369, 0.13787));
    p3 = p3 + vec3<f32>(dot(p3, p3.yzx + vec3<f32>(19.19)));
    return fract(vec3<f32>(
        (p3.x + p3.y) * p3.z,
        (p3.x + p3.z) * p3.y,
        (p3.y + p3.z) * p3.x,
    ));
}

fn n(t: f32) -> f32 {
    return fract(sin(t * 12345.564) * 7658.76);
}

fn saw(b: f32, t: f32) -> f32 {
    return s(0.0, b, t) * s(1.0, b, t);
}

fn dropLayer2(uv_in: vec2<f32>, t: f32) -> vec2<f32> {
    let uv_base = uv_in;
    var uv = uv_in;

    uv.y = uv.y + t * 0.75;
    let a = vec2<f32>(6.0, 1.0);
    let grid = a * 2.0;
    var id = floor(uv * grid);

    let col_shift = n(id.x);
    uv.y = uv.y + col_shift;

    id = floor(uv * grid);
    let noise = n13(id.x * 35.2 + id.y * 2376.1);
    let st = fract(uv * grid) - vec2<f32>(0.5, 0.0);

    var x = noise.x - 0.5;

    var y = uv_base.y * 20.0;
    let wiggle = sin(y + sin(y));
    x = x + wiggle * (0.5 - abs(x)) * (noise.z - 0.5);
    x = x * 0.7;

    let ti = fract(t + noise.z);
    y = (saw(0.85, ti) - 0.5) * 0.9 + 0.5;
    let p = vec2<f32>(x, y);

    let d = length((st - p) * a.yx);
    let main_drop = s(0.4, 0.0, d);

    let r = sqrt(s(1.0, y, st.y));
    let cd = abs(st.x - x);
    var trail = s(0.23 * r, 0.15 * r * r, cd);
    let trail_front = s(-0.02, 0.02, st.y - y);
    trail = trail * trail_front * r * r;

    y = uv_base.y;
    let trail2 = s(0.2 * r, 0.0, cd);
    var droplets = max(0.0, sin(y * (1.0 - y) * 120.0) - st.y) * trail2 * trail_front * noise.z;
    y = fract(y * 10.0) + (st.y - 0.5);
    let dd = length(st - vec2<f32>(x, y));
    droplets = s(0.3, 0.0, dd);

    let mask = main_drop + droplets * r * trail_front;
    return vec2<f32>(mask, trail);
}

fn staticDrops(uv_in: vec2<f32>, t: f32) -> f32 {
    var uv = uv_in * 40.0;
    let id = floor(uv);
    uv = fract(uv) - 0.5;

    let noise = n13(id.x * 107.45 + id.y * 3543.654);
    let p = (noise.xy - vec2<f32>(0.5, 0.5)) * 0.7;
    let d = length(uv - p);

    let fade = saw(0.025, fract(t + noise.z));
    return s(0.3, 0.0, d) * fract(noise.z * 10.0) * fade;
}

fn drops(uv: vec2<f32>, t: f32, l0: f32, l1: f32, l2: f32) -> vec2<f32> {
    let s0 = staticDrops(uv, t) * l0;
    let m1 = dropLayer2(uv, t) * l1;
    let m2 = dropLayer2(uv * 1.85, t) * l2;

    var c = s0 + m1.x + m2.x;
    c = s(0.3, 1.0, c);

    return vec2<f32>(c, max(m1.y * l0, m2.y * l1));
}

fn sampleBackground(uv: vec2<f32>) -> vec3<f32> {
    let sample_uv = clamp(uv, vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 1.0));
    return textureSample(channel0, channelSampler, sample_uv).rgb;
}

fn frostedGlass(texture_uv: vec2<f32>, normal: vec2<f32>, blur: f32) -> vec3<f32> {
    let base = clamp(texture_uv + normal, vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 1.0));
    let px = blur / uniforms.resolution;

    var col = vec3<f32>(0.0);
    col = col + sampleBackground(base) * 0.20;
    col = col + sampleBackground(base + vec2<f32>(px.x, 0.0)) * 0.13;
    col = col + sampleBackground(base - vec2<f32>(px.x, 0.0)) * 0.13;
    col = col + sampleBackground(base + vec2<f32>(0.0, px.y)) * 0.13;
    col = col + sampleBackground(base - vec2<f32>(0.0, px.y)) * 0.13;
    col = col + sampleBackground(base + px) * 0.07;
    col = col + sampleBackground(base - px) * 0.07;
    col = col + sampleBackground(base + vec2<f32>(px.x, -px.y)) * 0.07;
    col = col + sampleBackground(base + vec2<f32>(-px.x, px.y)) * 0.07;
    return col;
}

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let flipped_uv = vec2<f32>(uv.x, 1.0 - uv.y);
    let frag_coord = flipped_uv * uniforms.resolution;
    let rain_uv = (frag_coord - uniforms.resolution * 0.5) / uniforms.resolution.y;

    let rain_amount = clamp(rainAmount, 0.0, 1.0);

    let t = uniforms.time * 0.2;
    let static_drops = s(-0.5, 1.0, rain_amount) * 2.0;
    let layer1 = s(0.25, 0.75, rain_amount);
    let layer2 = s(0.0, 0.5, rain_amount);

    let c = drops(rain_uv, t, static_drops, layer1, layer2);

    let e = vec2<f32>(0.001, 0.0);
    let cx = drops(rain_uv + e, t, static_drops, layer1, layer2).x;
    let cy = drops(rain_uv + e.yx, t, static_drops, layer1, layer2).x;
    let normal = vec2<f32>(cx - c.x, cy - c.x);

    let min_blur = 2.5;
    let max_blur = mix(4.0, 7.0, rain_amount);
    let focus = mix(max_blur - c.y, min_blur, s(0.08, 0.22, c.x));

    let texture_normal = vec2<f32>(normal.x, -normal.y) * 1.2;
    let blur = max(0.0, focus * backgroundBlur);
    var col = frostedGlass(uv, texture_normal, blur);

    let fog = smoothstep(min_blur, max_blur, focus);
    col = mix(col, vec3<f32>(0.72, 0.74, 0.78), fog * 0.18);
    col = col + vec3<f32>(0.04, 0.05, 0.06) * c.y;
    col = col + vec3<f32>(0.10, 0.11, 0.12) * c.x * 0.12;

    let vignette_uv = flipped_uv - vec2<f32>(0.5, 0.5);
    let vignette = 1.0 - dot(vignette_uv, vignette_uv) * 0.9;
    col = col * vignette;

    return vec4<f32>(col, 1.0);
}