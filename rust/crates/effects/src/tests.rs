use super::*;
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Params {
    strength: f32,
    exposure: f32,
    temperature: f32,
    tint: f32,
    contrast: f32,
    saturation: f32,
    shadow_tint: [f32; 3],
    highlight_tint: [f32; 3],
    shoulder: f32,
}

#[derive(Deserialize)]
struct Sample {
    #[serde(rename = "in")]
    input: [f32; 3],
    out: [f32; 3],
}

#[derive(Deserialize)]
struct Case {
    name: String,
    params: Params,
    samples: Vec<Sample>,
}

#[derive(Deserialize)]
struct Golden {
    cases: Vec<Case>,
}

fn golden() -> Golden {
    serde_json::from_str(include_str!(
        "../../../../docs/engineering/contracts/colour-grade-v1.golden.json"
    ))
    .unwrap()
}

fn pass(p: &Params) -> EffectPass {
    EffectPass {
        shader: "colour-grade".into(),
        uniforms: HashMap::from([
            (
                "u_grade_a".into(),
                UniformValue::Vector(vec![p.exposure, p.temperature, p.tint, p.contrast]),
            ),
            (
                "u_grade_b".into(),
                UniformValue::Vector(vec![p.saturation, p.shoulder, p.strength, 0.0]),
            ),
            (
                "u_shadow_tint".into(),
                UniformValue::Vector(vec![
                    p.shadow_tint[0],
                    p.shadow_tint[1],
                    p.shadow_tint[2],
                    0.0,
                ]),
            ),
            (
                "u_highlight_tint".into(),
                UniformValue::Vector(vec![
                    p.highlight_tint[0],
                    p.highlight_tint[1],
                    p.highlight_tint[2],
                    0.0,
                ]),
            ),
        ]),
    }
}

fn luma(c: [f32; 3]) -> f32 {
    c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722
}

fn encode(c: f32) -> f32 {
    if c <= 0.0031308 {
        12.92 * c
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    }
}

// Independent CPU reference in the shader's f32 arithmetic, in contract order.
fn grade(input: [f32; 3], p: &Params) -> [f32; 3] {
    let mut c = input.map(|v| {
        (if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }) * p.exposure.exp2()
    });
    let gains = [
        1.0 + 0.25 * p.temperature,
        1.0 - 0.18 * p.tint,
        1.0 - 0.25 * p.temperature,
    ];
    let norm = luma(gains);
    for i in 0..3 {
        c[i] *= gains[i] / norm;
        c[i] = if c[i] > 0.0 {
            0.18 * (c[i] / 0.18).powf(1.0 + p.contrast)
        } else {
            0.0
        };
    }
    let w = encode(luma(c)).clamp(0.0, 1.0);
    let w = w * w * (3.0 - 2.0 * w);
    for (i, channel) in c.iter_mut().enumerate() {
        *channel *= p.shadow_tint[i] + (p.highlight_tint[i] - p.shadow_tint[i]) * w;
    }
    let y = luma(c);
    for i in 0..3 {
        c[i] = y + (c[i] - y) * (1.0 + p.saturation);
        if p.shoulder > 0.0 {
            c[i] = c[i] * (1.0 + p.shoulder) / (1.0 + p.shoulder * c[i]);
        }
        c[i] = input[i] + (encode(c[i].clamp(0.0, 1.0)) - input[i]) * p.strength;
    }
    c
}

#[test]
fn cpu_matches_all_golden_vectors() {
    let mut count = 0;
    let mut max_error = 0.0_f32;
    for case in golden().cases {
        for sample in case.samples {
            for (actual, expected) in grade(sample.input, &case.params)
                .into_iter()
                .zip(sample.out)
            {
                let error = (actual - expected).abs();
                max_error = max_error.max(error);
                assert!(error <= 1e-5, "{}: {actual} != {expected}", case.name);
            }
            count += 1;
        }
    }
    println!("CPU: {count} golden pixels; max error {max_error}");
}

#[test]
fn uniform_layout_and_validation() {
    let case = &golden().cases[0];
    let valid = pass(&case.params);
    let packed = pack_effect_uniforms(&valid, 12, 1).unwrap();
    assert_eq!(packed.len(), 64);
    let expected: [f32; 16] = [
        0., 0., 0., 0., 0., 0., 1., 0., 1., 1., 1., 0., 1., 1., 1., 0.,
    ];
    assert_eq!(packed, bytemuck::bytes_of(&expected));
    for name in valid.uniforms.keys() {
        let mut invalid = valid.clone();
        invalid.uniforms.remove(name);
        assert!(matches!(
            pack_effect_uniforms(&invalid, 1, 1),
            Err(EffectsError::MissingUniform { .. })
        ));
        for bad in [
            UniformValue::Number(0.),
            UniformValue::Vector(vec![0.; 3]),
            UniformValue::Vector(vec![0.; 5]),
        ] {
            invalid.uniforms.insert(name.clone(), bad);
            assert!(matches!(
                pack_effect_uniforms(&invalid, 1, 1),
                Err(EffectsError::InvalidVectorUniform { .. })
            ));
        }
        for non_finite in [f32::NAN, f32::INFINITY, f32::NEG_INFINITY] {
            for component in 0..4 {
                let mut v = vec![0.; 4];
                v[component] = non_finite;
                invalid
                    .uniforms
                    .insert(name.clone(), UniformValue::Vector(v));
                assert!(matches!(
                    pack_effect_uniforms(&invalid, 1, 1),
                    Err(EffectsError::NonFiniteUniform { .. })
                ));
            }
        }
    }
    let mut invalid = valid.clone();
    invalid
        .uniforms
        .insert("u_unknown".into(), UniformValue::Number(0.));
    assert!(matches!(
        pack_effect_uniforms(&invalid, 1, 1),
        Err(EffectsError::UnsupportedUniform { .. })
    ));
    invalid.shader = "unknown".into();
    assert!(matches!(
        pack_effect_uniforms(&invalid, 1, 1),
        Err(EffectsError::UnknownEffectShader { .. })
    ));
}

#[test]
fn blur_bytes_are_unchanged() {
    let pass = EffectPass {
        shader: "gaussian-blur".into(),
        uniforms: HashMap::from([
            ("u_sigma".into(), UniformValue::Number(3.25)),
            ("u_step".into(), UniformValue::Number(1.5)),
            ("u_direction".into(), UniformValue::Vector(vec![0., 1.])),
        ]),
    };
    let expected: [f32; 8] = [1920., 1080., 0., 1., 3.25, 1.5, 0., 0.];
    assert_eq!(
        pack_effect_uniforms(&pass, 1920, 1080).unwrap(),
        bytemuck::bytes_of(&expected)
    );
}

#[test]
fn finishing_bytes() {
    let pass = EffectPass {
        shader: "finishing".into(),
        uniforms: HashMap::from([(
            "u_finish".into(),
            UniformValue::Vector(vec![0.5, -0.25, 0.1, 0.3]),
        )]),
    };
    let expected: [f32; 8] = [1920., 1080., 0., 0., 0.5, -0.25, 0.1, 0.3];
    assert_eq!(
        pack_effect_uniforms(&pass, 1920, 1080).unwrap(),
        bytemuck::bytes_of(&expected)
    );
}

#[test]
fn finishing_uniform_validation() {
    let valid = || EffectPass {
        shader: "finishing".into(),
        uniforms: HashMap::from([(
            "u_finish".into(),
            UniformValue::Vector(vec![0.25, 0., -0.5, 1.]),
        )]),
    };

    let mut unknown = valid();
    unknown
        .uniforms
        .insert("u_unknown".into(), UniformValue::Number(0.));
    assert!(matches!(
        pack_effect_uniforms(&unknown, 1, 1),
        Err(EffectsError::UnsupportedUniform { .. })
    ));

    let mut missing = valid();
    missing.uniforms.remove("u_finish");
    assert!(matches!(
        pack_effect_uniforms(&missing, 1, 1),
        Err(EffectsError::MissingUniform { .. })
    ));

    let mut short = valid();
    short
        .uniforms
        .insert("u_finish".into(), UniformValue::Vector(vec![0.; 3]));
    assert!(matches!(
        pack_effect_uniforms(&short, 1, 1),
        Err(EffectsError::InvalidVectorUniform {
            expected_length: 4,
            ..
        })
    ));

    let mut non_finite = valid();
    non_finite.uniforms.insert(
        "u_finish".into(),
        UniformValue::Vector(vec![0., 0., 0., f32::NAN]),
    );
    assert!(matches!(
        pack_effect_uniforms(&non_finite, 1, 1),
        Err(EffectsError::NonFiniteUniform { .. })
    ));
}

#[test]
fn hsl_bytes() {
    let pass = EffectPass {
        shader: "hsl".into(),
        uniforms: HashMap::from([
            (
                "u_hue".into(),
                UniformValue::Vector(vec![0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]),
            ),
            ("u_sat".into(), UniformValue::Vector(vec![-0.5; 8])),
            ("u_light".into(), UniformValue::Vector(vec![0.25; 8])),
        ]),
    };
    let expected: [f32; 24] = [
        0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5,
        0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25,
    ];
    assert_eq!(
        pack_effect_uniforms(&pass, 1920, 1080).unwrap(),
        bytemuck::bytes_of(&expected)
    );
}

#[test]
fn hsl_uniform_validation() {
    let valid = || EffectPass {
        shader: "hsl".into(),
        uniforms: HashMap::from([
            ("u_hue".into(), UniformValue::Vector(vec![0.; 8])),
            ("u_sat".into(), UniformValue::Vector(vec![0.; 8])),
            ("u_light".into(), UniformValue::Vector(vec![0.; 8])),
        ]),
    };

    let mut unknown = valid();
    unknown
        .uniforms
        .insert("u_unknown".into(), UniformValue::Vector(vec![0.; 8]));
    assert!(matches!(
        pack_effect_uniforms(&unknown, 1, 1),
        Err(EffectsError::UnsupportedUniform { .. })
    ));

    let mut missing = valid();
    missing.uniforms.remove("u_light");
    assert!(matches!(
        pack_effect_uniforms(&missing, 1, 1),
        Err(EffectsError::MissingUniform { .. })
    ));

    let mut short = valid();
    short
        .uniforms
        .insert("u_sat".into(), UniformValue::Vector(vec![0.; 4]));
    assert!(matches!(
        pack_effect_uniforms(&short, 1, 1),
        Err(EffectsError::InvalidVectorUniform {
            expected_length: 8,
            ..
        })
    ));

    let mut non_finite = valid();
    non_finite.uniforms.insert(
        "u_hue".into(),
        UniformValue::Vector(vec![0., 0., 0., f32::NAN, 0., 0., 0., 0.]),
    );
    assert!(matches!(
        pack_effect_uniforms(&non_finite, 1, 1),
        Err(EffectsError::NonFiniteUniform { .. })
    ));
}

#[test]
fn curves_bytes() {
    let identity = vec![0.0, 0.25, 0.5, 0.75, 1.0];
    let pass = EffectPass {
        shader: "curves".into(),
        uniforms: HashMap::from([
            (
                "u_master".into(),
                UniformValue::Vector(vec![0.0, 0.3, 0.5, 0.7, 1.0]),
            ),
            ("u_red".into(), UniformValue::Vector(identity.clone())),
            ("u_green".into(), UniformValue::Vector(identity.clone())),
            ("u_blue".into(), UniformValue::Vector(identity)),
        ]),
    };
    let expected: [f32; 32] = [
        0.0, 0.3, 0.5, 0.7, 1.0, 0.0, 0.0, 0.0, //
        0.0, 0.25, 0.5, 0.75, 1.0, 0.0, 0.0, 0.0, //
        0.0, 0.25, 0.5, 0.75, 1.0, 0.0, 0.0, 0.0, //
        0.0, 0.25, 0.5, 0.75, 1.0, 0.0, 0.0, 0.0,
    ];
    assert_eq!(
        pack_effect_uniforms(&pass, 1920, 1080).unwrap(),
        bytemuck::bytes_of(&expected)
    );
}

#[test]
fn curves_uniform_validation() {
    let valid = || EffectPass {
        shader: "curves".into(),
        uniforms: HashMap::from([
            ("u_master".into(), UniformValue::Vector(vec![0.; 5])),
            ("u_red".into(), UniformValue::Vector(vec![0.; 5])),
            ("u_green".into(), UniformValue::Vector(vec![0.; 5])),
            ("u_blue".into(), UniformValue::Vector(vec![0.; 5])),
        ]),
    };

    let mut unknown = valid();
    unknown
        .uniforms
        .insert("u_unknown".into(), UniformValue::Vector(vec![0.; 5]));
    assert!(matches!(
        pack_effect_uniforms(&unknown, 1, 1),
        Err(EffectsError::UnsupportedUniform { .. })
    ));

    let mut missing = valid();
    missing.uniforms.remove("u_green");
    assert!(matches!(
        pack_effect_uniforms(&missing, 1, 1),
        Err(EffectsError::MissingUniform { .. })
    ));

    for bad in [
        UniformValue::Number(0.),
        UniformValue::Vector(vec![0.; 4]),
        UniformValue::Vector(vec![0.; 6]),
    ] {
        let mut invalid = valid();
        invalid.uniforms.insert("u_blue".into(), bad);
        assert!(matches!(
            pack_effect_uniforms(&invalid, 1, 1),
            Err(EffectsError::InvalidVectorUniform {
                expected_length: 5,
                ..
            })
        ));
    }

    let mut non_finite = valid();
    non_finite.uniforms.insert(
        "u_red".into(),
        UniformValue::Vector(vec![0., 0., f32::NAN, 0., 0.]),
    );
    assert!(matches!(
        pack_effect_uniforms(&non_finite, 1, 1),
        Err(EffectsError::NonFiniteUniform { .. })
    ));
}

// No async runtime is needed for the native adapter acquisition.
fn block_on<F: std::future::Future>(future: F) -> F::Output {
    struct WakeThread(std::thread::Thread);
    impl std::task::Wake for WakeThread {
        fn wake(self: std::sync::Arc<Self>) {
            self.0.unpark();
        }
    }
    let waker = std::task::Waker::from(std::sync::Arc::new(WakeThread(std::thread::current())));
    let mut context = std::task::Context::from_waker(&waker);
    let mut future = std::pin::pin!(future);
    loop {
        match future.as_mut().poll(&mut context) {
            std::task::Poll::Ready(value) => return value,
            std::task::Poll::Pending => std::thread::park(),
        }
    }
}

/// Explicit opt-in: lack of a real adapter is a failure, never a silent pass.
#[test]
#[ignore = "requires a native GPU; run cargo test -p effects native_gpu -- --ignored --nocapture"]
fn native_gpu_matches_all_golden_vectors() {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let adapters = block_on(instance.enumerate_adapters(wgpu::Backends::METAL));
    println!("Metal adapters visible to this process: {}", adapters.len());
    for adapter in adapters {
        println!("Metal adapter: {:?}", adapter.get_info());
    }
    println!(
        "Direct adapter request: {:?}",
        block_on(instance.request_adapter(&wgpu::RequestAdapterOptions::default()))
            .map(|a| a.get_info())
    );
    let context = block_on(GpuContext::new()).expect("native GPU adapter required");
    println!("GPU adapter: {:?}", context.adapter().get_info());
    let pipeline = EffectPipeline::new(&context);
    let mut count = 0;
    let mut max_error = 0.0_f32;
    for case in golden().cases {
        let width = case.samples.len() as u32;
        let bgra = context.texture_format() == wgpu::TextureFormat::Bgra8Unorm;
        let mut pixels = Vec::new();
        for (i, sample) in case.samples.iter().enumerate() {
            let rgb = sample.input.map(|v| (v * 255.).round() as u8);
            let alpha = [0, 64, 128, 255][i % 4];
            pixels.extend_from_slice(&if bgra {
                [rgb[2], rgb[1], rgb[0], alpha]
            } else {
                [rgb[0], rgb[1], rgb[2], alpha]
            });
        }
        let source = context.create_render_texture(width, 1, "golden-input");
        context.queue().write_texture(
            source.as_image_copy(),
            &pixels,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(width * 4),
                rows_per_image: Some(1),
            },
            source.size(),
        );
        let output = pipeline
            .apply(
                &context,
                ApplyEffectsOptions {
                    source: &source,
                    width,
                    height: 1,
                    passes: &[pass(&case.params)],
                },
            )
            .unwrap();
        let stride = (width * 4).div_ceil(256) * 256;
        let buffer = context.device().create_buffer(&wgpu::BufferDescriptor {
            label: Some("golden-readback"),
            size: stride as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut encoder = context.device().create_command_encoder(&Default::default());
        encoder.copy_texture_to_buffer(
            output.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(stride),
                    rows_per_image: Some(1),
                },
            },
            output.size(),
        );
        context.queue().submit([encoder.finish()]);
        let (tx, rx) = std::sync::mpsc::channel();
        buffer
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |result| {
                tx.send(result).unwrap();
            });
        context
            .device()
            .poll(wgpu::PollType::wait_indefinitely())
            .unwrap();
        rx.recv().unwrap().unwrap();
        let data = buffer.slice(..).get_mapped_range();
        for (i, sample) in case.samples.iter().enumerate() {
            for channel in 0..3 {
                let offset = if bgra { 2 - channel } else { channel };
                let actual = data[i * 4 + offset] as f32 / 255.;
                let error = (actual - sample.out[channel]).abs();
                max_error = max_error.max(error);
                assert!(
                    error <= 2. / 255.,
                    "{} pixel {i} channel {channel}: {actual} != {}",
                    case.name,
                    sample.out[channel]
                );
            }
            assert_eq!(data[i * 4 + 3], pixels[i * 4 + 3], "{} alpha", case.name);
            if case.name == "neutral" || case.params.strength == 0.0 {
                assert_eq!(
                    &data[i * 4..i * 4 + 4],
                    &pixels[i * 4..i * 4 + 4],
                    "{} identity",
                    case.name
                );
            }
            count += 1;
        }
        drop(data);
        buffer.unmap();
    }
    println!("GPU: {count} golden pixels; max error {max_error}; alpha byte-identical");
}

#[test]
fn registered_shaders_validate() {
    for &(id, source) in EFFECT_SHADERS {
        let module = naga::front::wgsl::parse_str(source)
            .unwrap_or_else(|e| panic!("{id}: {}", e.emit_to_string(source)));
        naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::empty(),
        )
        .validate(&module)
        .unwrap_or_else(|e| panic!("{id}: {e}"));
    }
}

fn read_rgba(
    context: &GpuContext,
    texture: &wgpu::Texture,
    width: u32,
    height: u32,
) -> Vec<[u8; 4]> {
    let bytes_per_row = (width * 4).div_ceil(256) * 256;
    let buffer = context.device().create_buffer(&wgpu::BufferDescriptor {
        label: Some("finishing-readback"),
        size: (bytes_per_row * height) as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = context.device().create_command_encoder(&Default::default());
    encoder.copy_texture_to_buffer(
        texture.as_image_copy(),
        wgpu::TexelCopyBufferInfo {
            buffer: &buffer,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(bytes_per_row),
                rows_per_image: Some(height),
            },
        },
        texture.size(),
    );
    context.queue().submit([encoder.finish()]);
    let (tx, rx) = std::sync::mpsc::channel();
    buffer
        .slice(..)
        .map_async(wgpu::MapMode::Read, move |result| {
            tx.send(result).unwrap();
        });
    context
        .device()
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    rx.recv().unwrap().unwrap();
    let data = buffer.slice(..).get_mapped_range();
    let bgra = context.texture_format() == wgpu::TextureFormat::Bgra8Unorm;
    let mut pixels = Vec::new();
    for y in 0..height as usize {
        for x in 0..width as usize {
            let offset = y * bytes_per_row as usize + x * 4;
            let pixel = &data[offset..offset + 4];
            pixels.push(if bgra {
                [pixel[2], pixel[1], pixel[0], pixel[3]]
            } else {
                [pixel[0], pixel[1], pixel[2], pixel[3]]
            });
        }
    }
    drop(data);
    buffer.unmap();
    pixels
}

#[test]
#[ignore = "requires a native GPU; run cargo test -p effects native_gpu_finishing -- --ignored --nocapture"]
fn native_gpu_finishing() {
    let context = block_on(GpuContext::new()).expect("native GPU adapter required");
    println!("GPU adapter: {:?}", context.adapter().get_info());
    let pipeline = EffectPipeline::new(&context);
    let side = 8u32;
    let bgra = context.texture_format() == wgpu::TextureFormat::Bgra8Unorm;
    let grey = [128u8, 128, 128, 255];
    let mut pixels = Vec::new();
    for _ in 0..side * side {
        pixels.extend_from_slice(&if bgra {
            [grey[2], grey[1], grey[0], grey[3]]
        } else {
            grey
        });
    }
    let source = context.create_render_texture(side, side, "finishing-input");
    context.queue().write_texture(
        source.as_image_copy(),
        &pixels,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(side * 4),
            rows_per_image: Some(side),
        },
        source.size(),
    );
    let render = |amounts: [f32; 4]| {
        let pass = EffectPass {
            shader: "finishing".into(),
            uniforms: HashMap::from([("u_finish".into(), UniformValue::Vector(amounts.to_vec()))]),
        };
        let output = pipeline
            .apply(
                &context,
                ApplyEffectsOptions {
                    source: &source,
                    width: side,
                    height: side,
                    passes: &[pass],
                },
            )
            .unwrap();
        read_rgba(&context, &output, side, side)
    };

    let identity = render([0., 0., 0., 0.]);
    for (index, pixel) in identity.iter().enumerate() {
        for channel in 0..3 {
            let error = (pixel[channel] as i32 - grey[channel] as i32).abs();
            assert!(
                error <= 1,
                "identity pixel {index} channel {channel}: {error}"
            );
        }
        assert_eq!(pixel[3], 255, "identity alpha at {index}");
    }

    let vignetted = render([0., 1., 0., 0.]);
    let corner = vignetted[0][1] as i32;
    let centre = vignetted[(4 * side + 4) as usize][1] as i32;
    assert!(
        centre - corner >= 20,
        "vignette corner {corner} vs centre {centre}"
    );

    let sharpened = render([1., 0., 0., 0.]);
    for (index, pixel) in sharpened.iter().enumerate() {
        for channel in 0..3 {
            let error = (pixel[channel] as i32 - grey[channel] as i32).abs();
            assert!(
                error <= 1,
                "sharpen pixel {index} channel {channel}: {error}"
            );
        }
    }
    println!("finishing GPU checks passed");
}

#[test]
#[ignore = "requires a native GPU; run cargo test -p effects native_gpu_hsl -- --ignored --nocapture"]
fn native_gpu_hsl() {
    let context = block_on(GpuContext::new()).expect("native GPU adapter required");
    println!("GPU adapter: {:?}", context.adapter().get_info());
    let pipeline = EffectPipeline::new(&context);
    let side = 4u32;
    let bgra = context.texture_format() == wgpu::TextureFormat::Bgra8Unorm;

    let make_source = |colour: [u8; 4], label: &'static str| {
        let mut pixels = Vec::new();
        for _ in 0..side * side {
            pixels.extend_from_slice(&if bgra {
                [colour[2], colour[1], colour[0], colour[3]]
            } else {
                colour
            });
        }
        let texture = context.create_render_texture(side, side, label);
        context.queue().write_texture(
            texture.as_image_copy(),
            &pixels,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(side * 4),
                rows_per_image: Some(side),
            },
            texture.size(),
        );
        texture
    };

    let red_source = make_source([255, 0, 0, 255], "hsl-red");
    let grey_source = make_source([128, 128, 128, 255], "hsl-grey");
    // Lightness away from 0.5 exercises both branches of hsl_to_rgb's q.
    let dark_red_source = make_source([128, 0, 0, 255], "hsl-dark-red");
    let light_red_source = make_source([200, 150, 150, 255], "hsl-light-red");

    let render = |source: &wgpu::Texture, bands: [f32; 24]| {
        let pass = EffectPass {
            shader: "hsl".into(),
            uniforms: HashMap::from([
                ("u_hue".into(), UniformValue::Vector(bands[0..8].to_vec())),
                ("u_sat".into(), UniformValue::Vector(bands[8..16].to_vec())),
                (
                    "u_light".into(),
                    UniformValue::Vector(bands[16..24].to_vec()),
                ),
            ]),
        };
        let output = pipeline
            .apply(
                &context,
                ApplyEffectsOptions {
                    source,
                    width: side,
                    height: side,
                    passes: &[pass],
                },
            )
            .unwrap();
        read_rgba(&context, &output, side, side)
    };

    let assert_unchanged = |pixels: &[[u8; 4]], expected: [u8; 3], label: &str| {
        for (index, pixel) in pixels.iter().enumerate() {
            for channel in 0..3 {
                let error = (pixel[channel] as i32 - expected[channel] as i32).abs();
                assert!(
                    error <= 1,
                    "{label} pixel {index} channel {channel}: {error}"
                );
            }
            assert_eq!(pixel[3], 255, "{label} alpha at {index}");
        }
    };

    let identity = render(&red_source, [0.; 24]);
    assert_unchanged(&identity, [255, 0, 0], "identity red");
    let identity = render(&grey_source, [0.; 24]);
    assert_unchanged(&identity, [128, 128, 128], "identity grey");
    let identity = render(&dark_red_source, [0.; 24]);
    assert_unchanged(&identity, [128, 0, 0], "identity dark red");
    let identity = render(&light_red_source, [0.; 24]);
    assert_unchanged(&identity, [200, 150, 150], "identity light red");

    // Red band saturation -1 desaturates pure red towards its grey.
    let mut desaturate_red = [0.; 24];
    desaturate_red[8] = -1.0;
    let desaturated = render(&red_source, desaturate_red);
    for (index, pixel) in desaturated.iter().enumerate() {
        let rg = (pixel[0] as i32 - pixel[1] as i32).abs();
        let rb = (pixel[0] as i32 - pixel[2] as i32).abs();
        assert!(
            rg < 12 && rb < 12,
            "desaturated red pixel {index}: {pixel:?}"
        );
    }

    // Green band must not touch pure red.
    let mut desaturate_green = [0.; 24];
    desaturate_green[9] = -1.0;
    let untouched = render(&red_source, desaturate_green);
    assert_unchanged(&untouched, [255, 0, 0], "green band on red");

    // Greys are guarded regardless of band or channel.
    for band in 0..8 {
        for channel in 0..3 {
            let mut bands = [0.; 24];
            bands[channel * 8 + band] = 1.0;
            let grey = render(&grey_source, bands);
            assert_unchanged(&grey, [128, 128, 128], "grey guard");
        }
    }

    println!("hsl GPU checks passed");
}

#[test]
#[ignore = "requires a native GPU; run cargo test -p effects native_gpu_curves -- --ignored --nocapture"]
fn native_gpu_curves() {
    let context = block_on(GpuContext::new()).expect("native GPU adapter required");
    println!("GPU adapter: {:?}", context.adapter().get_info());
    let pipeline = EffectPipeline::new(&context);
    let side = 4u32;
    let bgra = context.texture_format() == wgpu::TextureFormat::Bgra8Unorm;
    let identity: [f32; 5] = [0.0, 0.25, 0.5, 0.75, 1.0];

    let make_source = |colour: [u8; 4], label: &'static str| {
        let mut pixels = Vec::new();
        for _ in 0..side * side {
            pixels.extend_from_slice(&if bgra {
                [colour[2], colour[1], colour[0], colour[3]]
            } else {
                colour
            });
        }
        let texture = context.create_render_texture(side, side, label);
        context.queue().write_texture(
            texture.as_image_copy(),
            &pixels,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(side * 4),
                rows_per_image: Some(side),
            },
            texture.size(),
        );
        texture
    };

    // Curve order: master, red, green, blue.
    let render = |source: &wgpu::Texture, curves: [[f32; 5]; 4]| {
        let pass = EffectPass {
            shader: "curves".into(),
            uniforms: HashMap::from([
                ("u_master".into(), UniformValue::Vector(curves[0].to_vec())),
                ("u_red".into(), UniformValue::Vector(curves[1].to_vec())),
                ("u_green".into(), UniformValue::Vector(curves[2].to_vec())),
                ("u_blue".into(), UniformValue::Vector(curves[3].to_vec())),
            ]),
        };
        let output = pipeline
            .apply(
                &context,
                ApplyEffectsOptions {
                    source,
                    width: side,
                    height: side,
                    passes: &[pass],
                },
            )
            .unwrap();
        read_rgba(&context, &output, side, side)
    };

    let assert_unchanged = |pixels: &[[u8; 4]], expected: [u8; 3], label: &str| {
        for (index, pixel) in pixels.iter().enumerate() {
            for channel in 0..3 {
                let error = (pixel[channel] as i32 - expected[channel] as i32).abs();
                assert!(
                    error <= 1,
                    "{label} pixel {index} channel {channel}: {error}"
                );
            }
            assert_eq!(pixel[3], 255, "{label} alpha at {index}");
        }
    };

    let coloured_source = make_source([40, 128, 220, 255], "curves-colour");
    let grey_source = make_source([128, 128, 128, 255], "curves-grey");
    let black_source = make_source([0, 0, 0, 255], "curves-black");
    let white_source = make_source([255, 255, 255, 255], "curves-white");

    let identity_all = [identity; 4];
    assert_unchanged(
        &render(&coloured_source, identity_all),
        [40, 128, 220],
        "identity colour",
    );

    // "Lighten": mid grey must brighten by at least 15 levels.
    let lighten: [f32; 5] = [0.0, 0.35, 0.6, 0.85, 1.0];
    let lightened = render(&grey_source, [lighten, identity, identity, identity]);
    for (index, pixel) in lightened.iter().enumerate() {
        assert!(
            pixel[1] as i32 - 128 >= 15,
            "lighten pixel {index}: {pixel:?}"
        );
    }

    // Red curve alone lowers red only.
    let red_curve: [f32; 5] = [0.0, 0.15, 0.4, 0.65, 1.0];
    let reddish = render(&grey_source, [identity, red_curve, identity, identity]);
    for (index, pixel) in reddish.iter().enumerate() {
        assert!(
            128 - pixel[0] as i32 >= 10,
            "red curve pixel {index}: {pixel:?}"
        );
        for channel in 1..3 {
            let error = (pixel[channel] as i32 - 128).abs();
            assert!(
                error <= 1,
                "red curve pixel {index} channel {channel}: {error}"
            );
        }
    }

    // Black and white stay inside the legal range.
    for curves in [identity_all, [lighten, identity, identity, identity]] {
        for pixel in render(&black_source, curves).iter() {
            assert!(
                pixel[0] <= 1 && pixel[1] <= 1 && pixel[2] <= 1,
                "black: {pixel:?}"
            );
        }
        for pixel in render(&white_source, curves).iter() {
            assert!(
                pixel[0] >= 254 && pixel[1] >= 254 && pixel[2] >= 254,
                "white: {pixel:?}"
            );
        }
    }

    println!("curves GPU checks passed");
}

#[test]
fn colour_adjust_bytes() {
    let pass = EffectPass {
        shader: "colour-adjust".into(),
        uniforms: HashMap::from([
            (
                "u_adjust_a".into(),
                UniformValue::Vector(vec![0.2, 0.4, -0.6, 0.8]),
            ),
            (
                "u_adjust_b".into(),
                UniformValue::Vector(vec![-0.8, 1.0, -0.2, 0.6]),
            ),
        ]),
    };
    let expected: [f32; 8] = [0.2, 0.4, -0.6, 0.8, -0.8, 1.0, -0.2, 0.6];
    assert_eq!(
        pack_effect_uniforms(&pass, 1920, 1080).unwrap(),
        bytemuck::bytes_of(&expected)
    );
}

#[test]
fn colour_adjust_uniform_validation() {
    let valid = || EffectPass {
        shader: "colour-adjust".into(),
        uniforms: HashMap::from([
            ("u_adjust_a".into(), UniformValue::Vector(vec![0.; 4])),
            ("u_adjust_b".into(), UniformValue::Vector(vec![0.; 4])),
        ]),
    };

    let mut unknown = valid();
    unknown
        .uniforms
        .insert("u_unknown".into(), UniformValue::Vector(vec![0.; 4]));
    assert!(matches!(
        pack_effect_uniforms(&unknown, 1, 1),
        Err(EffectsError::UnsupportedUniform { .. })
    ));

    for name in ["u_adjust_a", "u_adjust_b"] {
        let mut missing = valid();
        missing.uniforms.remove(name);
        assert!(matches!(
            pack_effect_uniforms(&missing, 1, 1),
            Err(EffectsError::MissingUniform { .. })
        ));
    }

    for bad in [
        UniformValue::Number(0.),
        UniformValue::Vector(vec![0.; 3]),
        UniformValue::Vector(vec![0.; 5]),
    ] {
        let mut invalid = valid();
        invalid.uniforms.insert("u_adjust_b".into(), bad);
        assert!(matches!(
            pack_effect_uniforms(&invalid, 1, 1),
            Err(EffectsError::InvalidVectorUniform {
                expected_length: 4,
                ..
            })
        ));
    }

    let mut non_finite = valid();
    non_finite.uniforms.insert(
        "u_adjust_a".into(),
        UniformValue::Vector(vec![0., f32::NAN, 0., 0.]),
    );
    assert!(matches!(
        pack_effect_uniforms(&non_finite, 1, 1),
        Err(EffectsError::NonFiniteUniform { .. })
    ));
}

#[test]
#[ignore = "requires a native GPU; run cargo test -p effects native_gpu_colour_adjust -- --ignored --nocapture"]
fn native_gpu_colour_adjust() {
    let context = block_on(GpuContext::new()).expect("native GPU adapter required");
    println!("GPU adapter: {:?}", context.adapter().get_info());
    let pipeline = EffectPipeline::new(&context);
    let side = 4u32;
    let bgra = context.texture_format() == wgpu::TextureFormat::Bgra8Unorm;

    let make_source = |colour: [u8; 4], label: &'static str| {
        let mut pixels = Vec::new();
        for _ in 0..side * side {
            pixels.extend_from_slice(&if bgra {
                [colour[2], colour[1], colour[0], colour[3]]
            } else {
                colour
            });
        }
        let texture = context.create_render_texture(side, side, label);
        context.queue().write_texture(
            texture.as_image_copy(),
            &pixels,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(side * 4),
                rows_per_image: Some(side),
            },
            texture.size(),
        );
        texture
    };

    // a = (brightness, contrast, shine, highlight), b = (shadow, saturation, temperature, hue).
    let render = |source: &wgpu::Texture, adjust: [f32; 8]| {
        let pass = EffectPass {
            shader: "colour-adjust".into(),
            uniforms: HashMap::from([
                (
                    "u_adjust_a".into(),
                    UniformValue::Vector(adjust[0..4].to_vec()),
                ),
                (
                    "u_adjust_b".into(),
                    UniformValue::Vector(adjust[4..8].to_vec()),
                ),
            ]),
        };
        let output = pipeline
            .apply(
                &context,
                ApplyEffectsOptions {
                    source,
                    width: side,
                    height: side,
                    passes: &[pass],
                },
            )
            .unwrap();
        read_rgba(&context, &output, side, side)
    };

    let assert_near = |pixels: &[[u8; 4]], expected: [u8; 3], label: &str| {
        for (index, pixel) in pixels.iter().enumerate() {
            for channel in 0..3 {
                let error = (pixel[channel] as i32 - expected[channel] as i32).abs();
                assert!(
                    error <= 2,
                    "{label} pixel {index} channel {channel}: {pixel:?} vs {expected:?}"
                );
            }
            assert_eq!(pixel[3], 255, "{label} alpha at {index}");
        }
    };

    let coloured_source = make_source([40, 128, 220, 255], "adjust-colour");
    let grey_source = make_source([128, 128, 128, 255], "adjust-grey");
    let dark_grey_source = make_source([64, 64, 64, 255], "adjust-dark-grey");
    let red_source = make_source([255, 0, 0, 255], "adjust-red");
    let shadow_source = make_source([32, 32, 32, 255], "adjust-shadow");
    let highlight_source = make_source([230, 230, 230, 255], "adjust-highlight");

    assert_near(&render(&coloured_source, [0.; 8]), [40, 128, 220], "zero");
    assert_near(
        &render(&grey_source, [1., 0., 0., 0., 0., 0., 0., 0.]),
        [179, 179, 179],
        "brightness",
    );
    assert_near(
        &render(&dark_grey_source, [0., 1., 0., 0., 0., 0., 0., 0.]),
        [26, 26, 26],
        "contrast",
    );
    assert_near(
        &render(&red_source, [0., 0., 0., 0., 0., -1., 0., 0.]),
        [54, 54, 54],
        "saturation",
    );
    assert_near(
        &render(&grey_source, [0., 0., 0., 0., 0., 0., 1., 0.]),
        [148, 128, 108],
        "temperature",
    );
    assert_near(
        &render(&shadow_source, [0., 0., 0., 0., 1., 0., 0., 0.]),
        [86, 86, 86],
        "shadow",
    );
    assert_near(
        &render(&highlight_source, [0., 0., 0., -1., 0., 0., 0., 0.]),
        [173, 173, 173],
        "highlight",
    );

    // Hue rotates pure red about the grey axis: red stays dominant and green lifts off zero.
    let rotated = render(&red_source, [0., 0., 0., 0., 0., 0., 0., 1.]);
    for (index, pixel) in rotated.iter().enumerate() {
        assert!(
            pixel[0] > pixel[1] && pixel[0] > pixel[2],
            "hue pixel {index} red not dominant: {pixel:?}"
        );
        assert!(pixel[1] > 20, "hue pixel {index} green too low: {pixel:?}");
    }

    println!("colour-adjust GPU checks passed");
}

#[test]
fn denoise_bytes() {
    let pass = EffectPass {
        shader: "denoise".into(),
        uniforms: HashMap::from([(
            "u_denoise".into(),
            UniformValue::Vector(vec![0.5, 0.25, -0.125, 1.0]),
        )]),
    };
    let expected: [f32; 8] = [1920., 1080., 0., 0., 0.5, 0.25, -0.125, 1.0];
    assert_eq!(
        pack_effect_uniforms(&pass, 1920, 1080).unwrap(),
        bytemuck::bytes_of(&expected)
    );
}

#[test]
fn denoise_uniform_validation() {
    let valid = || EffectPass {
        shader: "denoise".into(),
        uniforms: HashMap::from([(
            "u_denoise".into(),
            UniformValue::Vector(vec![0.5, 0., 0., 0.]),
        )]),
    };

    let mut unknown = valid();
    unknown
        .uniforms
        .insert("u_unknown".into(), UniformValue::Number(0.));
    assert!(matches!(
        pack_effect_uniforms(&unknown, 1, 1),
        Err(EffectsError::UnsupportedUniform { .. })
    ));

    let mut missing = valid();
    missing.uniforms.remove("u_denoise");
    assert!(matches!(
        pack_effect_uniforms(&missing, 1, 1),
        Err(EffectsError::MissingUniform { .. })
    ));

    for bad in [
        UniformValue::Number(1.),
        UniformValue::Vector(vec![0.; 3]),
        UniformValue::Vector(vec![0.; 5]),
    ] {
        let mut invalid = valid();
        invalid.uniforms.insert("u_denoise".into(), bad);
        assert!(matches!(
            pack_effect_uniforms(&invalid, 1, 1),
            Err(EffectsError::InvalidVectorUniform {
                expected_length: 4,
                ..
            })
        ));
    }

    let mut non_finite = valid();
    non_finite.uniforms.insert(
        "u_denoise".into(),
        UniformValue::Vector(vec![0., f32::NAN, 0., 0.]),
    );
    assert!(matches!(
        pack_effect_uniforms(&non_finite, 1, 1),
        Err(EffectsError::NonFiniteUniform { .. })
    ));
}

#[test]
#[ignore = "requires a native GPU; run cargo test -p effects native_gpu_denoise -- --ignored --nocapture"]
fn native_gpu_denoise() {
    let context = block_on(GpuContext::new()).expect("native GPU adapter required");
    println!("GPU adapter: {:?}", context.adapter().get_info());
    let pipeline = EffectPipeline::new(&context);
    let side = 8u32;
    let bgra = context.texture_format() == wgpu::TextureFormat::Bgra8Unorm;

    let write_texture = |pixels: &[[u8; 4]], label: &'static str| {
        let mut bytes = Vec::new();
        for pixel in pixels {
            bytes.extend_from_slice(&if bgra {
                [pixel[2], pixel[1], pixel[0], pixel[3]]
            } else {
                *pixel
            });
        }
        let texture = context.create_render_texture(side, side, label);
        context.queue().write_texture(
            texture.as_image_copy(),
            &bytes,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(side * 4),
                rows_per_image: Some(side),
            },
            texture.size(),
        );
        texture
    };

    let render = |source: &wgpu::Texture, strength: f32| {
        let pass = EffectPass {
            shader: "denoise".into(),
            uniforms: HashMap::from([(
                "u_denoise".into(),
                UniformValue::Vector(vec![strength, 0., 0., 0.]),
            )]),
        };
        let output = pipeline
            .apply(
                &context,
                ApplyEffectsOptions {
                    source,
                    width: side,
                    height: side,
                    passes: &[pass],
                },
            )
            .unwrap();
        read_rgba(&context, &output, side, side)
    };

    // Strength 0 leaves a noisy image byte-identical.
    let noisy: Vec<[u8; 4]> = (0..side * side)
        .map(|index| {
            let x = index % side;
            let y = index / side;
            let level = 96 + ((x * 37 + y * 91) % 48) as u8;
            [level, level, level, 255]
        })
        .collect();
    let noisy_source = write_texture(&noisy, "denoise-noisy");
    assert_eq!(render(&noisy_source, 0.0), noisy);

    // Strength 1 smooths a lone spike: 200 over a 128 field, with the specified
    // weights (spatial sigma 1.5, sigma_r 0.35), must drop below 170.
    let mut spiked = vec![[128u8, 128, 128, 255]; (side * side) as usize];
    spiked[(4 * side + 4) as usize] = [200, 200, 200, 255];
    let spiked_source = write_texture(&spiked, "denoise-spike");
    let smoothed = render(&spiked_source, 1.0);
    let spike = smoothed[(4 * side + 4) as usize];
    assert!(
        spike[0] < 170 && spike[1] < 170 && spike[2] < 170,
        "spike not smoothed: {spike:?}"
    );
    assert_eq!(spike[3], 255, "spike alpha");

    // Strength 1 keeps a hard vertical edge sharp two columns either side.
    let edge: Vec<[u8; 4]> = (0..side * side)
        .map(|index| {
            let x = index % side;
            let level = if x < side / 2 { 0 } else { 255 };
            [level, level, level, 255]
        })
        .collect();
    let edge_source = write_texture(&edge, "denoise-edge");
    let kept = render(&edge_source, 1.0);
    for y in 0..side {
        let left = kept[(y * side + side / 2 - 2) as usize];
        let right = kept[(y * side + side / 2 + 1) as usize];
        assert!(
            left[0] <= 10 && left[1] <= 10 && left[2] <= 10,
            "edge left y {y}: {left:?}"
        );
        assert!(
            right[0] >= 245 && right[1] >= 245 && right[2] >= 245,
            "edge right y {y}: {right:?}"
        );
    }

    println!("denoise GPU checks passed");
}

#[test]
fn stylise_bytes() {
    let pass = EffectPass {
        shader: "stylise".into(),
        uniforms: HashMap::from([(
            "u_stylise".into(),
            UniformValue::Vector(vec![1.0, 0.5, 0.0, 0.0]),
        )]),
    };
    let expected: [f32; 8] = [1920., 1080., 0., 0., 1.0, 0.5, 0.0, 0.0];
    assert_eq!(
        pack_effect_uniforms(&pass, 1920, 1080).unwrap(),
        bytemuck::bytes_of(&expected)
    );
}

#[test]
fn stylise_uniform_validation() {
    let valid = || EffectPass {
        shader: "stylise".into(),
        uniforms: HashMap::from([(
            "u_stylise".into(),
            UniformValue::Vector(vec![0., 0., 0., 0.]),
        )]),
    };

    let mut unknown = valid();
    unknown
        .uniforms
        .insert("u_unknown".into(), UniformValue::Number(0.));
    assert!(matches!(
        pack_effect_uniforms(&unknown, 1, 1),
        Err(EffectsError::UnsupportedUniform { .. })
    ));

    let mut missing = valid();
    missing.uniforms.remove("u_stylise");
    assert!(matches!(
        pack_effect_uniforms(&missing, 1, 1),
        Err(EffectsError::MissingUniform { .. })
    ));

    for bad in [
        UniformValue::Number(0.),
        UniformValue::Vector(vec![0.; 3]),
        UniformValue::Vector(vec![0.; 5]),
    ] {
        let mut invalid = valid();
        invalid.uniforms.insert("u_stylise".into(), bad);
        assert!(matches!(
            pack_effect_uniforms(&invalid, 1, 1),
            Err(EffectsError::InvalidVectorUniform {
                expected_length: 4,
                ..
            })
        ));
    }

    let mut non_finite = valid();
    non_finite.uniforms.insert(
        "u_stylise".into(),
        UniformValue::Vector(vec![0., f32::NAN, 0., 0.]),
    );
    assert!(matches!(
        pack_effect_uniforms(&non_finite, 1, 1),
        Err(EffectsError::NonFiniteUniform { .. })
    ));

    let mut bad_mode = valid();
    bad_mode.uniforms.insert(
        "u_stylise".into(),
        UniformValue::Vector(vec![10., 0., 0., 0.]),
    );
    assert!(matches!(
        pack_effect_uniforms(&bad_mode, 1, 1),
        Err(EffectsError::InvalidUniformValue { .. })
    ));
}

#[test]
#[ignore = "requires a native GPU; run cargo test -p effects native_gpu_stylise -- --ignored --nocapture"]
fn native_gpu_stylise() {
    let context = block_on(GpuContext::new()).expect("native GPU adapter required");
    println!("GPU adapter: {:?}", context.adapter().get_info());
    let pipeline = EffectPipeline::new(&context);
    let bgra = context.texture_format() == wgpu::TextureFormat::Bgra8Unorm;

    let write_texture = |pixels: &[[u8; 4]], width: u32, height: u32, label: &'static str| {
        let mut bytes = Vec::new();
        for pixel in pixels {
            bytes.extend_from_slice(&if bgra {
                [pixel[2], pixel[1], pixel[0], pixel[3]]
            } else {
                *pixel
            });
        }
        let texture = context.create_render_texture(width, height, label);
        context.queue().write_texture(
            texture.as_image_copy(),
            &bytes,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(width * 4),
                rows_per_image: Some(height),
            },
            texture.size(),
        );
        texture
    };

    let render = |source: &wgpu::Texture, width: u32, height: u32, mode: [f32; 4]| {
        let pass = EffectPass {
            shader: "stylise".into(),
            uniforms: HashMap::from([("u_stylise".into(), UniformValue::Vector(mode.to_vec()))]),
        };
        let output = pipeline
            .apply(
                &context,
                ApplyEffectsOptions {
                    source,
                    width,
                    height,
                    passes: &[pass],
                },
            )
            .unwrap();
        read_rgba(&context, &output, width, height)
    };

    // Mirror horizontal copies the left half onto the right half.
    let row: Vec<[u8; 4]> = [10u8, 20, 30, 40]
        .into_iter()
        .map(|level| [level, level, level, 255])
        .collect();
    let row_source = write_texture(&row, 4, 1, "stylise-row");
    let mirrored = render(&row_source, 4, 1, [0., 0., 0., 0.]);
    for (index, expected) in [10u8, 20, 20, 10].into_iter().enumerate() {
        let pixel = mirrored[index];
        for channel in 0..3 {
            let error = (pixel[channel] as i32 - expected as i32).abs();
            assert!(
                error <= 2,
                "mirror pixel {index} channel {channel}: {pixel:?} vs {expected}"
            );
        }
        assert_eq!(pixel[3], 255, "mirror alpha at {index}");
    }

    // Pixelate 1 collapses a 64x64 frame into a single block.
    let side = 64u32;
    let gradient: Vec<[u8; 4]> = (0..side * side)
        .map(|index| {
            let x = index % side;
            let y = index / side;
            let level = ((x * 2 + y) % 256) as u8;
            [level, level, level, 255]
        })
        .collect();
    let gradient_source = write_texture(&gradient, side, side, "stylise-gradient");
    let pixelated = render(&gradient_source, side, side, [1., 1., 0., 0.]);
    let reference = pixelated[0];
    for (index, pixel) in pixelated.iter().enumerate() {
        for channel in 0..3 {
            let error = (pixel[channel] as i32 - reference[channel] as i32).abs();
            assert!(
                error <= 1,
                "pixelate pixel {index} channel {channel}: {pixel:?} vs {reference:?}"
            );
        }
        assert_eq!(pixel[3], 255, "pixelate alpha at {index}");
    }

    // RGB split at amount 0 is a pass-through.
    let unchanged = render(&gradient_source, side, side, [2., 0., 0., 0.]);
    assert_eq!(unchanged.len(), gradient.len());
    for (index, pixel) in unchanged.iter().enumerate() {
        for channel in 0..4 {
            let error = (pixel[channel] as i32 - gradient[index][channel] as i32).abs();
            assert!(
                error <= 1,
                "rgb split pixel {index} channel {channel}: {pixel:?} vs {:?}",
                gradient[index]
            );
        }
    }

    // Posterize, invert, threshold and kaleidoscope run on a square horizontal
    // ramp so the checks are properties of the image, not of one pixel.
    let ramp: Vec<[u8; 4]> = (0..side * side)
        .map(|index| {
            let x = index % side;
            let level = (x * 4) as u8;
            [level, level, level, 255]
        })
        .collect();
    let ramp_source = write_texture(&ramp, side, side, "stylise-ramp");

    // Invert applied twice returns the input.
    let inverted_once = render(&ramp_source, side, side, [3., 0., 0., 0.]);
    let inverted_source = write_texture(&inverted_once, side, side, "stylise-inverted");
    let inverted_twice = render(&inverted_source, side, side, [3., 0., 0., 0.]);
    for (index, pixel) in inverted_twice.iter().enumerate() {
        for channel in 0..4 {
            let error = (pixel[channel] as i32 - ramp[index][channel] as i32).abs();
            assert!(
                error <= 2,
                "invert twice pixel {index} channel {channel}: {pixel:?} vs {:?}",
                ramp[index]
            );
        }
    }

    // Posterize at 4 levels leaves at most 4 distinct values in a row.
    let posterized = render(&ramp_source, side, side, [4., 4., 0., 0.]);
    for channel in 0..3 {
        let mut values: Vec<u8> = (0..side as usize).map(|x| posterized[x][channel]).collect();
        values.sort_unstable();
        values.dedup_by(|a, b| a.abs_diff(*b) <= 2);
        assert!(
            values.len() <= 4,
            "posterize channel {channel} kept {} levels: {values:?}",
            values.len()
        );
    }

    // Threshold cuts every channel to black or white.
    let thresholded = render(&ramp_source, side, side, [5., 50., 0., 0.]);
    for (index, pixel) in thresholded.iter().enumerate() {
        for channel in 0..3 {
            assert!(
                pixel[channel] <= 2 || pixel[channel] >= 253,
                "threshold pixel {index} channel {channel}: {pixel:?}"
            );
        }
        assert_eq!(pixel[3], 255, "threshold alpha at {index}");
    }

    // Kaleidoscope leaves a uniform image alone.
    let uniform: Vec<[u8; 4]> = vec![[90, 120, 150, 255]; (side * side) as usize];
    let uniform_source = write_texture(&uniform, side, side, "stylise-uniform");
    let folded_uniform = render(&uniform_source, side, side, [6., 6., 0., 0.]);
    for (index, pixel) in folded_uniform.iter().enumerate() {
        for channel in 0..4 {
            let error = (pixel[channel] as i32 - uniform[index][channel] as i32).abs();
            assert!(
                error <= 2,
                "kaleidoscope uniform pixel {index} channel {channel}: {pixel:?} vs {:?}",
                uniform[index]
            );
        }
    }

    // Kaleidoscope folds a horizontal gradient into a different picture.
    let folded_ramp = render(&ramp_source, side, side, [6., 6., 0., 0.]);
    let changed = folded_ramp
        .iter()
        .zip(ramp.iter())
        .filter(|(output, source)| {
            (0..3).any(|channel| output[channel].abs_diff(source[channel]) > 4)
        })
        .count();
    assert!(
        changed >= ramp.len() / 2,
        "kaleidoscope changed only {changed} of {} pixels",
        ramp.len()
    );

    // Sepia at full strength warms a mid-grey frame into r >= g >= b; at zero it
    // is a pass-through.
    let grey: Vec<[u8; 4]> = vec![[128, 128, 128, 255]; (side * side) as usize];
    let grey_source = write_texture(&grey, side, side, "stylise-grey");
    let sepia = render(&grey_source, side, side, [7., 1., 0., 0.]);
    for (index, pixel) in sepia.iter().enumerate() {
        assert!(
            pixel[0] >= pixel[1] && pixel[1] >= pixel[2],
            "sepia pixel {index}: {pixel:?}"
        );
        assert_eq!(pixel[3], 255, "sepia alpha at {index}");
    }
    let centre_sepia = sepia[(side * side / 2) as usize];
    assert!(
        centre_sepia[0] > centre_sepia[2],
        "sepia red {} is not above blue {}",
        centre_sepia[0],
        centre_sepia[2]
    );
    let sepia_off = render(&grey_source, side, side, [7., 0., 0., 0.]);
    for (index, pixel) in sepia_off.iter().enumerate() {
        for channel in 0..4 {
            let error = (pixel[channel] as i32 - grey[index][channel] as i32).abs();
            assert!(
                error <= 2,
                "sepia at zero pixel {index} channel {channel}: {pixel:?} vs {:?}",
                grey[index]
            );
        }
    }

    // Scanlines darken every odd row and leave even rows alone, so a uniform
    // frame keeps exactly two values per channel.
    let scanned = render(&grey_source, side, side, [8., 1., 50., 0.]);
    for x in 0..side as usize {
        let top = scanned[x];
        for channel in 0..4 {
            let error = (top[channel] as i32 - grey[x][channel] as i32).abs();
            assert!(
                error <= 2,
                "scanlines row 0 column {x} channel {channel}: {top:?} vs {:?}",
                grey[x]
            );
        }
        let second = scanned[side as usize + x];
        for channel in 0..3 {
            assert!(
                second[channel] < top[channel],
                "scanlines row 1 column {x} channel {channel} not darker: {second:?} vs {top:?}"
            );
        }
        assert_eq!(second[3], 255, "scanlines alpha at column {x}");
    }
    for channel in 0..3 {
        let mut values: Vec<u8> = scanned.iter().map(|pixel| pixel[channel]).collect();
        values.sort_unstable();
        values.dedup_by(|a, b| a.abs_diff(*b) <= 2);
        assert_eq!(
            values.len(),
            2,
            "scanlines channel {channel} kept {} values: {values:?}",
            values.len()
        );
    }
    let scanned_off = render(&grey_source, side, side, [8., 1., 0., 0.]);
    for (index, pixel) in scanned_off.iter().enumerate() {
        for channel in 0..4 {
            let error = (pixel[channel] as i32 - grey[index][channel] as i32).abs();
            assert!(
                error <= 2,
                "scanlines at zero pixel {index} channel {channel}: {pixel:?} vs {:?}",
                grey[index]
            );
        }
    }

    // Emboss flattens a uniform frame onto mid-grey away from the borders.
    let embossed = render(&grey_source, side, side, [9., 50., 0., 0.]);
    for y in 1..side - 1 {
        for x in 1..side - 1 {
            let pixel = embossed[(y * side + x) as usize];
            for channel in 0..3 {
                let value = pixel[channel] as i32;
                assert!(
                    (value - 127).abs() <= 2 || (value - 128).abs() <= 2,
                    "emboss inner pixel ({x}, {y}) channel {channel}: {pixel:?}"
                );
            }
            assert_eq!(pixel[3], 255, "emboss alpha at ({x}, {y})");
        }
    }

    // Emboss lights up a hard edge instead of leaving the frame flat.
    let half: Vec<[u8; 4]> = (0..side * side)
        .map(|index| {
            let x = index % side;
            let level = if x < side / 2 { 0 } else { 255 };
            [level, level, level, 255]
        })
        .collect();
    let half_source = write_texture(&half, side, side, "stylise-half");
    let raised = render(&half_source, side, side, [9., 50., 0., 0.]);
    let extreme = raised
        .iter()
        .filter(|pixel| (0..3).any(|channel| (pixel[channel] as i32 - 128).abs() > 40))
        .count();
    assert!(extreme > 0, "emboss left the hard edge flat");

    println!("stylise GPU checks passed");
}

#[test]
fn chroma_key_bytes() {
    let pass = EffectPass {
        shader: "chroma-key".into(),
        uniforms: HashMap::from([
            (
                "u_chroma_key".into(),
                UniformValue::Vector(vec![0.0, 1.0, 0.0, 0.24]),
            ),
            (
                "u_chroma_edge".into(),
                UniformValue::Vector(vec![0.06, 0.5, 0.0, 0.0]),
            ),
        ]),
    };
    let expected: [f32; 8] = [0.0, 1.0, 0.0, 0.24, 0.06, 0.5, 0.0, 0.0];
    assert_eq!(
        pack_effect_uniforms(&pass, 1920, 1080).unwrap(),
        bytemuck::bytes_of(&expected)
    );
}

#[test]
fn chroma_key_uniform_validation() {
    let valid = || EffectPass {
        shader: "chroma-key".into(),
        uniforms: HashMap::from([
            (
                "u_chroma_key".into(),
                UniformValue::Vector(vec![0.0, 1.0, 0.0, 0.24]),
            ),
            (
                "u_chroma_edge".into(),
                UniformValue::Vector(vec![0.06, 0.5, 0.0, 0.0]),
            ),
        ]),
    };

    let mut unknown = valid();
    unknown
        .uniforms
        .insert("u_unknown".into(), UniformValue::Number(0.));
    assert!(matches!(
        pack_effect_uniforms(&unknown, 1, 1),
        Err(EffectsError::UnsupportedUniform { .. })
    ));

    for name in ["u_chroma_key", "u_chroma_edge"] {
        let mut missing = valid();
        missing.uniforms.remove(name);
        assert!(matches!(
            pack_effect_uniforms(&missing, 1, 1),
            Err(EffectsError::MissingUniform { .. })
        ));

        for bad in [
            UniformValue::Number(0.),
            UniformValue::Vector(vec![0.; 3]),
            UniformValue::Vector(vec![0.; 5]),
        ] {
            let mut invalid = valid();
            invalid.uniforms.insert(name.into(), bad);
            assert!(matches!(
                pack_effect_uniforms(&invalid, 1, 1),
                Err(EffectsError::InvalidVectorUniform {
                    expected_length: 4,
                    ..
                })
            ));
        }

        let mut non_finite = valid();
        non_finite.uniforms.insert(
            name.into(),
            UniformValue::Vector(vec![0., f32::NAN, 0., 0.]),
        );
        assert!(matches!(
            pack_effect_uniforms(&non_finite, 1, 1),
            Err(EffectsError::NonFiniteUniform { .. })
        ));

        let mut out_of_range = valid();
        out_of_range
            .uniforms
            .insert(name.into(), UniformValue::Vector(vec![0., 1.5, 0., 0.]));
        assert!(matches!(
            pack_effect_uniforms(&out_of_range, 1, 1),
            Err(EffectsError::InvalidUniformValue { .. })
        ));
    }
}

#[test]
#[ignore = "requires a native GPU; run cargo test -p effects native_gpu_chroma_key -- --ignored --nocapture"]
fn native_gpu_chroma_key() {
    let context = block_on(GpuContext::new()).expect("native GPU adapter required");
    println!("GPU adapter: {:?}", context.adapter().get_info());
    let pipeline = EffectPipeline::new(&context);
    let bgra = context.texture_format() == wgpu::TextureFormat::Bgra8Unorm;

    let pixels: [[u8; 4]; 3] = [[0, 255, 0, 255], [255, 0, 0, 255], [128, 128, 128, 255]];
    let mut bytes = Vec::new();
    for pixel in pixels {
        bytes.extend_from_slice(&if bgra {
            [pixel[2], pixel[1], pixel[0], pixel[3]]
        } else {
            pixel
        });
    }
    let source = context.create_render_texture(3, 1, "chroma-key-input");
    context.queue().write_texture(
        source.as_image_copy(),
        &bytes,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(3 * 4),
            rows_per_image: Some(1),
        },
        source.size(),
    );

    let pass = EffectPass {
        shader: "chroma-key".into(),
        uniforms: HashMap::from([
            (
                "u_chroma_key".into(),
                UniformValue::Vector(vec![0.0, 1.0, 0.0, 0.24]),
            ),
            (
                "u_chroma_edge".into(),
                UniformValue::Vector(vec![0.06, 0.0, 0.0, 0.0]),
            ),
        ]),
    };
    let output = pipeline
        .apply(
            &context,
            ApplyEffectsOptions {
                source: &source,
                width: 3,
                height: 1,
                passes: &[pass],
            },
        )
        .unwrap();
    let kept = read_rgba(&context, &output, 3, 1);

    assert!(
        kept[0][3] < 13,
        "green pixel should be keyed out: {:?}",
        kept[0]
    );
    assert!(kept[1][3] > 242, "red pixel should be kept: {:?}", kept[1]);
    assert!(kept[2][3] > 242, "grey pixel should be kept: {:?}", kept[2]);

    println!("chroma-key GPU checks passed");
}
