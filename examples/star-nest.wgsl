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
    mouse: vec3f,
    resolution: vec2f,
}
@group(0) @binding(0) var<uniform> uniforms: Uniforms;

// 分形迭代次数 - 控制分形细节的复杂度
const ITER: i32 = 22;
// 分形形状参数 - 影响分形结构的形态
const PARAM: f32 = 0.53;

// 体积渲染步数 - 光线行进的总步数
const VOL_STEPS: i32 = 18;
// 步长 - 每次光线行进的距离
const STEP_SIZE: f32 = 0.12;

// 缩放因子 - 控制整体场景的缩放级别
const ZOOM: f32 = 0.2;
// 平铺参数 - 控制空间重复的平铺效果
const TILE: f32 = 1.0;

// 亮度系数 - 控制整体效果的亮度
const BRIGHT: f32 = 0.001;
// 暗部参数 - 控制暗部区域的强度
const DARK: f32 = 0.3;
// 衰减因子 - 控制光线在行进过程中的衰减率
const DF: f32 = 0.8;
// 饱和度 - 控制最终颜色的饱和度
const SAT: f32 = 0.85;

const SPEED: vec2f = vec2f(0.02, 0.02);

fn modf_val(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let resolution = uniforms.resolution;
    var o_uv = uv;
    o_uv.y = o_uv.y * (resolution.y / resolution.x);
    let time = uniforms.time;
    let pointer = vec2f(uniforms.mouse.x, 1.0 - uniforms.mouse.y) * resolution * 0.25;
    let pos = SPEED * time;

    o_uv = uv + (pos - vec2<f32>(0.5, 0.5)) * 0.00006;

    let mouseScale: f32 = 0.9; // how far mouse maps to look offset
    let mouseN = vec2<f32>(pointer.x / resolution.x - 0.5, pointer.y / resolution.y - 0.5);
    let look = mouseN * mouseScale;

    var dir = vec3<f32>(o_uv * ZOOM + vec2<f32>(look.x, -look.y) * 0.35, 1.0);

    let posOffset = (pos - vec2<f32>(0.5, 0.5)) * 0.8; // scale and center
    var camFrom = vec3<f32>(1.0 + posOffset.x, 0.5 + posOffset.y, -1.5);
  // apply a small parallax to camera origin based on mouse look (no rotations)
    camFrom.x = camFrom.x + look.x * 0.45;
  // invert vertical parallax: move opposite to look.y
    camFrom.y = camFrom.y - look.y * 0.22;

    var s = 0.1;
    var fade = 1.0;
    var col = vec3<f32>(0.0);
    for (var r: i32 = 0; r < VOL_STEPS; r = r + 1) {
        var pnt = camFrom + s * dir * 0.5;
        pnt = vec3<f32>(abs(TILE - modf_val(pnt.x, TILE * 2.0)), abs(TILE - modf_val(pnt.y, TILE * 2.0)), abs(TILE - modf_val(pnt.z, TILE * 2.0)));
        var pa = 0.0;
        var a = 0.0;
        for (var i: i32 = 0; i < ITER; i = i + 1) {
            let denom = dot(pnt, pnt);
            let sd = max(denom, 1e-6);
            pnt = abs(pnt) / sd - vec3<f32>(PARAM);
            a = a + abs(length(pnt) - pa);
            pa = length(pnt);
        }
        let dm = max(0.0, DARK - a * a * 0.001);
        a = a * a * a;
        if r > 6 { fade = fade * (1.0 - dm); }
        col = col + vec3<f32>(fade);
        col = col + vec3<f32>(s, s * s, pow(s, 4.0)) * a * BRIGHT * fade;
        fade = fade * DF;
        s = s + STEP_SIZE;
    }
    let lenv = length(col);
    col = vec3<f32>(lenv) * (1.0 - SAT) + col * SAT;
    return vec4<f32>(col * 0.01, 1.0);
}