const Spped: f32 = 2.0;
const Decay: f32 = 0.5;
const StableDelta: f32 = 1.0 / 60.0;

fn sample_force(a: vec4<f32>, b: vec4<f32>, c: vec4<f32>) -> vec4<f32> {
    return max(a, max(b, c));
}

fn saturate(x: f32) -> f32 {
    return clamp(x, 0.0, 1.0);
}

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let sim_texel = 1.0 / uniforms.resolution;
    let dt = StableDelta;
    let ripple_offset = sim_texel * 100.0 * Spped * dt;

    let inside_ripple = ripple_offset * 1.61;
    let outside_ripple = ripple_offset;

    // 边界反射检测（REFLECTION 选项）
    var reflect_up = 0.0;
    var reflect_down = 0.0;
    var reflect_left = 0.0;
    var reflect_right = 0.0;

    // if uniforms.use_reflection > 0.5 {
    reflect_up = step(1.0 - sim_texel.y, uv.y);
    reflect_down = step(uv.y, sim_texel.y);
    reflect_left = step(1.0 - sim_texel.x, uv.x);
    reflect_right = step(uv.x, sim_texel.x);
    // }

    let uc = textureSample(channel1, channelSampler, uv + vec2<f32>(0.0, -inside_ripple.y));
    let u00 = textureSample(channel1, channelSampler, uv + vec2<f32>(-outside_ripple.x, -outside_ripple.y));
    let u10 = textureSample(channel1, channelSampler, uv + vec2<f32>(outside_ripple.x, -outside_ripple.y));

    let dc = textureSample(channel1, channelSampler, uv + vec2<f32>(0.0, inside_ripple.y));
    let d01 = textureSample(channel1, channelSampler, uv + vec2<f32>(-outside_ripple.x, outside_ripple.y));
    let d11 = textureSample(channel1, channelSampler, uv + vec2<f32>(outside_ripple.x, outside_ripple.y));

    let lc = textureSample(channel1, channelSampler, uv + vec2<f32>(-inside_ripple.x, 0.0));
    let l00 = textureSample(channel1, channelSampler, uv + vec2<f32>(-outside_ripple.x, -outside_ripple.y));
    let l01 = textureSample(channel1, channelSampler, uv + vec2<f32>(-outside_ripple.x, outside_ripple.y));

    let rc = textureSample(channel1, channelSampler, uv + vec2<f32>(inside_ripple.x, 0.0));
    let r10 = textureSample(channel1, channelSampler, uv + vec2<f32>(outside_ripple.x, -outside_ripple.y));
    let r11 = textureSample(channel1, channelSampler, uv + vec2<f32>(outside_ripple.x, outside_ripple.y));

    let up = sample_force(uc, u00, u10);
    let down = sample_force(dc, d01, d11);
    let left = sample_force(lc, l00, l01);
    let right = sample_force(rc, r10, r11);

    let component_scale = 1.0 / 3.0;
    // let decay = 1.5;
    // let drop = max(1.001 / 255.0, decay / 255.0 * (uniforms.frame_time / 0.02) * uniforms.ripple_decay);

    var force = vec4(up.x + down.x + left.x,
        up.z + left.y + right.y,
        up.y + down.z + right.z,
        down.w + left.w + right.w) * component_scale;

    // 应用边界反射（REFLECTION 选项）
    // if uniforms.use_reflection > 0.5 {
        let force_copy = force;
        let reflection_scale = 1.0;

        force.y = mix(force.y, force_copy.w * reflection_scale, reflect_down);
        force.w = mix(force.w, force_copy.y * reflection_scale, reflect_up);
        force.x = mix(force.x, force_copy.z * reflection_scale, reflect_right);
        force.z = mix(force.z, force_copy.x * reflection_scale, reflect_left);
    // }

    var damping = 1.0 - (Decay * dt);
    force *= max(0.95, damping);

    // if uniforms.use_mask > 0.5 {
    //     let mask_value = textureSample(mask_texture, samp, uv).r;

    //     if mask_value < 0.01 {
    //         force = vec4<f32>(0.0, 0.0, 0.0, 0.0);
    //     } else if mask_value < 1.0 {
    //         let mask_factor = pow(mask_value, 0.1);
    //         force *= mask_factor;
    //     }
    // }

    return force;
}
