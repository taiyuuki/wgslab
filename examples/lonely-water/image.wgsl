// forked from https://www.shadertoy.com/view/NlKGWK
const AA: i32 = 1; // 设为 2 可开 AA
const STEPS: i32 = 80;
const MDIST: f32 = 35.0;
const PI: f32 = 3.1415926535;

const ITERS_TRACE: i32 = 9;
const ITERS_NORM: i32 = 20;

const HOR_SCALE: f32 = 1.1;
const OCC_SPEED: f32 = 1.4;
const DX_DET: f32 = 0.65;

const FREQ: f32 = 0.6;
const HEIGHT_DIV: f32 = 2.5;
const WEIGHT_SCL: f32 = 0.8;
const FREQ_SCL: f32 = 1.2;
const TIME_SCL: f32 = 1.095;
const WAV_ROT: f32 = 1.21;
const DRAG: f32 = 0.9;
const SCRL_SPEED: f32 = 1.5;

const scrollDir: vec2f = vec2f(1.0, 1.0);
const sunrot: vec2f = vec2f(-0.3, 0.1);
const spec: f32 = 0.13;

fn sat1(a: f32) -> f32 {
    return clamp(a, 0.0, 1.0);
}

fn sat3(a: vec3f) -> vec3f {
    return clamp(a, vec3f(0.0), vec3f(1.0));
}

fn rot2(v: vec2f, a: f32) -> vec2f {
    let c = cos(a);
    let s = sin(a);
    return vec2f(c * v.x - s * v.y, s * v.x + c * v.y);
}

fn wavedx(wavPosIn: vec2f, iters: i32, t: f32) -> vec2f {
    var dx = vec2f(0.0);
    var wavDir = vec2f(1.0, 0.0);
    var wavWeight = 1.0;
    var wavPos = wavPosIn + t * SCRL_SPEED * scrollDir;
    wavPos = wavPos * HOR_SCALE;
    var wavFreq = FREQ;
    var wavTime = OCC_SPEED * t;

    for (var i = 0; i < iters; i = i + 1) {
        wavDir = rot2(wavDir, WAV_ROT);
        let x = dot(wavDir, wavPos) * wavFreq + wavTime;
        var result = exp(sin(x) - 1.0) * cos(x);
        result = result * wavWeight;
        dx = dx + result * wavDir / pow(wavWeight, DX_DET);
        wavFreq = wavFreq * FREQ_SCL;
        wavTime = wavTime * TIME_SCL;
        wavPos = wavPos - wavDir * result * DRAG;
        wavWeight = wavWeight * WEIGHT_SCL;
    }

    let wavSum = -(pow(WEIGHT_SCL, f32(iters)) - 1.0) * HEIGHT_DIV;
    return dx / pow(wavSum, 1.0 - DX_DET);
}

fn wave(wavPosIn: vec2f, iters: i32, t: f32) -> f32 {
    var wav = 0.0;
    var wavDir = vec2f(1.0, 0.0);
    var wavWeight = 1.0;
    var wavPos = wavPosIn + t * SCRL_SPEED * scrollDir;
    wavPos = wavPos * HOR_SCALE;
    var wavFreq = FREQ;
    var wavTime = OCC_SPEED * t;

    for (var i = 0; i < iters; i = i + 1) {
        wavDir = rot2(wavDir, WAV_ROT);
        let x = dot(wavDir, wavPos) * wavFreq + wavTime;
        let w = exp(sin(x) - 1.0) * wavWeight;
        wav = wav + w;
        wavFreq = wavFreq * FREQ_SCL;
        wavTime = wavTime * TIME_SCL;
        wavPos = wavPos - wavDir * w * DRAG * cos(x);
        wavWeight = wavWeight * WEIGHT_SCL;
    }

    let wavSum = -(pow(WEIGHT_SCL, f32(iters)) - 1.0) * HEIGHT_DIV;
    return wav / wavSum;
}

fn norm(p: vec3f) -> vec3f {
    let wav = -wavedx(vec2f(p.x, p.z), ITERS_NORM, uniforms.time);
    return normalize(vec3f(wav.x, 1.0, wav.y));
}

fn map(pIn: vec3f) -> f32 {
    var p = pIn;
    p.y = p.y - wave(vec2f(p.x, p.z), ITERS_TRACE, uniforms.time);
    return p.y;
}

fn pal(t: f32, a: vec3f, b: vec3f, c: vec3f, d: vec3f) -> vec3f {
    return a + b * cos(2.0 * PI * (c * t + d));
}

fn spc(n: f32, bright: f32) -> vec3f {
    return pal(n, vec3f(bright), vec3f(0.5), vec3f(1.0), vec3f(0.0, 0.33, 0.67));
}

fn sky(rdIn: vec3f) -> vec3f {
    let px = 1.5 / min(uniforms.resolution.x, uniforms.resolution.y);
    let rdo = rdIn;
    let rad = 0.075;
    var col = vec3f(0.0);

    var rd = rdIn;

    let yz = rot2(vec2f(rd.y, rd.z), sunrot.y);
    rd.y = yz.x;
    rd.z = yz.y;

    let xz = rot2(vec2f(rd.x, rd.z), sunrot.x);
    rd.x = xz.x;
    rd.z = xz.y;

    let sFade = 2.5 / min(uniforms.resolution.x, uniforms.resolution.y);
    let zFade = rd.z * 0.5 + 0.5;

    let sc = spc(spec - 0.1, 0.6) * 0.85;
    let a = length(vec2f(rd.x, rd.y));
    let sun = vec3f(smoothstep(a - px - sFade, a + px + sFade, rad)) * sc * zFade * 2.0;
    col = col + sun;
    col = col + rad / (rad + pow(a, 1.7)) * sc * zFade;
    col = col + mix(col, spc(spec + 0.1, 0.8), sat1(1.0 - length(col))) * 0.2;

    var e = 0.0;
    var p = rdo;
    var p_xz = rot2(vec2f(p.x, p.z), 0.0);
    p_xz = p_xz * 0.4;
    p.x = p_xz.x;
    p.z = p_xz.y;
    p.x = p.x + uniforms.time * 0.007;

    var s = 200.0;
    loop {
        if (!(s > 10.0)) { break; }
        let p2 = rot2(vec2f(p.x, p.z), s);
        p.x = p2.x;
        p.z = p2.y;
        p = p + vec3f(s);
        e = e + abs(dot(sin(p * s + vec3f(uniforms.time * 0.02)) / s, vec3f(1.65)));
        s = s * 0.8;
    }

    e = e * smoothstep(0.5, 0.4, e - 0.095);
    col = col + e * smoothstep(-0.02, 0.3, rdo.y) * 0.8 * (vec3f(1.0) - sun * 3.75) * mix(sc, vec3f(1.0), 0.4);

    return col;
}

fn render(fragCoord: vec2f) -> vec4f {
    let uv = (fragCoord - 0.5 * uniforms.resolution.xy) / min(uniforms.resolution.y, uniforms.resolution.x);
    var col = vec3f(0.0);
    var ro = vec3f(0.0, 2.25, -3.0) * 1.1;
    let click = uniforms.mouse.z > 0.0;

    if (click) {
        let yz = rot2(vec2f(ro.y, ro.z), 2.0 * min(uniforms.mouse.y - 0.5, 0.15));
        ro.y = yz.x;
        ro.z = yz.y;

        let zx = rot2(vec2f(ro.z, ro.x), -7.0 * (1.0 - uniforms.mouse.x + 0.5));
        ro.z = zx.x;
        ro.x = zx.y;
    }

    let lk = vec3f(0.0, 2.0, 0.0);
    let f = normalize(lk - ro);
    let r = normalize(cross(vec3f(0.0, 1.0, 0.0), f));
    let rd = normalize(f * 0.9 + uv.x * r + uv.y * cross(f, r));

    var dO = 0.0;
    var hit = false;
    var d = 0.0;
    var p = ro;

    let tPln = -(ro.y - 1.86) / rd.y;
    if (tPln > 0.0 || click) {
        if (!click) {
        dO = dO + tPln;
        }

        for (var i = 0; i < STEPS; i = i + 1) {
        p = ro + rd * dO;
        d = map(p);
        dO = dO + d;

        if (abs(d) < 0.005) {
            hit = true;
            break;
        }

        if (dO > MDIST) {
            dO = MDIST;
            break;
        }
        }
    }

    let skyrd = sky(rd);

    if (hit) {
        let n = norm(p);
        var rfl = reflect(rd, n);
        rfl.y = abs(rfl.y);
        let rf = refract(rd, n, 1.0 / 1.33);
        let fres = clamp(pow(1.0 - max(0.0, dot(-n, rd)), 5.0), 0.0, 1.0);

        var sunDir = vec3f(0.0, 0.15, 1.0);
        let sd2 = rot2(vec2f(sunDir.x, sunDir.z), -sunrot.x);
        sunDir.x = sd2.x;
        sunDir.z = sd2.y;

        col = col + sky(rfl) * fres * 0.9;
        let subRefract = pow(max(0.0, dot(rf, sunDir)), 35.0);
        col = col + pow(spc(spec - 0.1, 0.5), vec3f(2.2)) * subRefract * 2.5;

        var rd2 = rd;
        let rd2xz = rot2(vec2f(rd2.x, rd2.z), sunrot.x);
        rd2.x = rd2xz.x;
        rd2.z = rd2xz.y;

        var waterCol = sat3(spc(spec - 0.1, 0.4)) * (0.4 * pow(min(p.y * 0.7 + 0.9, 1.8), 4.0) * length(skyrd) * (rd2.z * 0.15 + 0.85));
        col = col + waterCol * 0.17;
        col = mix(col, skyrd, dO / MDIST);
    } else {
        col = col + skyrd;
    }

    col = sat3(col);
    col = pow(col, vec3f(0.87));
    col = col * (1.0 - 0.8 * pow(length(uv * vec2f(0.8, 1.0)), 2.7));

    return vec4f(col, 1.0);
}

@fragment
fn fs_main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let fragCoord = vec2f(pos.x, uniforms.resolution.y - pos.y);
    if (AA == 1) {
        return render(fragCoord);
    }

    let px = 1.0 / f32(AA);
    var col = vec3f(0.0);

    for (var i = 0; i < AA; i = i + 1) {
        for (var j = 0; j < AA; j = j + 1) {
        let coord = fragCoord + vec2f(px * f32(i), px * f32(j));
        col = col + render(coord).rgb;
        }
    }

    col = col / f32(AA * AA);
    return vec4f(col, 1.0);
}
