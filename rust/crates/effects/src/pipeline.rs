use std::collections::HashMap;

use bytemuck::{Pod, Zeroable};
use gpu::{FULLSCREEN_SHADER_SOURCE, GpuContext};
use thiserror::Error;
use wgpu::util::DeviceExt;

use crate::{EffectPass, UniformValue};

// One registry drives both pipeline creation and the WASM build identity.
pub const EFFECT_SHADERS: &[(&str, &str)] = &[
    ("gaussian-blur", include_str!("shaders/gaussian_blur.wgsl")),
    ("colour-grade", include_str!("shaders/colour_grade.wgsl")),
    ("finishing", include_str!("shaders/finishing.wgsl")),
    ("hsl", include_str!("shaders/hsl.wgsl")),
    ("curves", include_str!("shaders/curves.wgsl")),
    ("colour-adjust", include_str!("shaders/colour_adjust.wgsl")),
    ("denoise", include_str!("shaders/denoise.wgsl")),
    ("stylise", include_str!("shaders/stylise.wgsl")),
    ("chroma-key", include_str!("shaders/chroma-key.wgsl")),
];

pub struct ApplyEffectsOptions<'a> {
    pub source: &'a wgpu::Texture,
    pub width: u32,
    pub height: u32,
    pub passes: &'a [EffectPass],
}

pub struct EffectPipeline {
    uniform_bind_group_layout: wgpu::BindGroupLayout,
    pipelines: HashMap<String, wgpu::RenderPipeline>,
}

#[derive(Debug, Error)]
pub enum EffectsError {
    #[error("Uniform '{uniform}' for shader '{shader}' must contain only finite values")]
    NonFiniteUniform { shader: String, uniform: String },
    #[error("At least one effect pass is required")]
    MissingEffectPasses,
    #[error("Unknown effect shader '{shader}'")]
    UnknownEffectShader { shader: String },
    #[error("Missing uniform '{uniform}' for shader '{shader}'")]
    MissingUniform { shader: String, uniform: String },
    #[error("Uniform '{uniform}' for shader '{shader}' must be a number")]
    InvalidNumberUniform { shader: String, uniform: String },
    #[error(
        "Uniform '{uniform}' for shader '{shader}' must be a vector of length {expected_length}"
    )]
    InvalidVectorUniform {
        shader: String,
        uniform: String,
        expected_length: usize,
    },
    #[error("Shader '{shader}' does not support uniform '{uniform}'")]
    UnsupportedUniform { shader: String, uniform: String },
    #[error("Uniform '{uniform}' for shader '{shader}' has unsupported value {value}")]
    InvalidUniformValue {
        shader: String,
        uniform: String,
        value: f32,
    },
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct EffectUniformBuffer {
    resolution: [f32; 2],
    direction: [f32; 2],
    scalars: [f32; 4],
}

impl EffectPipeline {
    pub fn new(context: &GpuContext) -> Self {
        let uniform_bind_group_layout =
            context
                .device()
                .create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                    label: Some("effects-uniform-bind-group-layout"),
                    entries: &[wgpu::BindGroupLayoutEntry {
                        binding: 0,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Buffer {
                            ty: wgpu::BufferBindingType::Uniform,
                            has_dynamic_offset: false,
                            min_binding_size: None,
                        },
                        count: None,
                    }],
                });
        let vertex_shader_module =
            context
                .device()
                .create_shader_module(wgpu::ShaderModuleDescriptor {
                    label: Some("effects-fullscreen-shader"),
                    source: wgpu::ShaderSource::Wgsl(FULLSCREEN_SHADER_SOURCE.into()),
                });
        let pipeline_layout =
            context
                .device()
                .create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                    label: Some("effects-pipeline-layout"),
                    bind_group_layouts: &[
                        Some(context.texture_sampler_bind_group_layout()),
                        Some(&uniform_bind_group_layout),
                    ],
                    immediate_size: 0,
                });
        let pipelines = EFFECT_SHADERS
            .iter()
            .map(|&(id, source)| {
                let shader_module =
                    context
                        .device()
                        .create_shader_module(wgpu::ShaderModuleDescriptor {
                            label: Some(id),
                            source: wgpu::ShaderSource::Wgsl(source.into()),
                        });
                let pipeline =
                    context
                        .device()
                        .create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                            label: Some(id),
                            layout: Some(&pipeline_layout),
                            vertex: wgpu::VertexState {
                                module: &vertex_shader_module,
                                entry_point: Some("vertex_main"),
                                buffers: &[wgpu::VertexBufferLayout {
                                    array_stride: std::mem::size_of::<[f32; 2]>() as u64,
                                    step_mode: wgpu::VertexStepMode::Vertex,
                                    attributes: &[wgpu::VertexAttribute {
                                        format: wgpu::VertexFormat::Float32x2,
                                        offset: 0,
                                        shader_location: 0,
                                    }],
                                }],
                                compilation_options: wgpu::PipelineCompilationOptions::default(),
                            },
                            fragment: Some(wgpu::FragmentState {
                                module: &shader_module,
                                entry_point: Some("fragment_main"),
                                targets: &[Some(wgpu::ColorTargetState {
                                    format: context.texture_format(),
                                    blend: None,
                                    write_mask: wgpu::ColorWrites::ALL,
                                })],
                                compilation_options: wgpu::PipelineCompilationOptions::default(),
                            }),
                            primitive: wgpu::PrimitiveState::default(),
                            depth_stencil: None,
                            multisample: wgpu::MultisampleState::default(),
                            multiview_mask: None,
                            cache: None,
                        });
                (id.to_string(), pipeline)
            })
            .collect();

        Self {
            uniform_bind_group_layout,
            pipelines,
        }
    }

    pub fn apply(
        &self,
        context: &GpuContext,
        ApplyEffectsOptions {
            source,
            width,
            height,
            passes,
        }: ApplyEffectsOptions<'_>,
    ) -> Result<wgpu::Texture, EffectsError> {
        let mut encoder =
            context
                .device()
                .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                    label: Some("effects-command-encoder"),
                });
        let output = self.apply_with_encoder(
            context,
            &mut encoder,
            ApplyEffectsOptions {
                source,
                width,
                height,
                passes,
            },
        )?;
        context.queue().submit([encoder.finish()]);
        Ok(output)
    }

    pub fn apply_with_encoder(
        &self,
        context: &GpuContext,
        encoder: &mut wgpu::CommandEncoder,
        ApplyEffectsOptions {
            source,
            width,
            height,
            passes,
        }: ApplyEffectsOptions<'_>,
    ) -> Result<wgpu::Texture, EffectsError> {
        let mut current_texture: Option<wgpu::Texture> = None;

        for pass in passes {
            let input_texture = current_texture.as_ref().unwrap_or(source);
            let output_texture =
                context.create_render_texture(width, height, "effects-pass-output");
            let input_view = input_texture.create_view(&wgpu::TextureViewDescriptor::default());
            let output_view = output_texture.create_view(&wgpu::TextureViewDescriptor::default());
            let texture_bind_group =
                context
                    .device()
                    .create_bind_group(&wgpu::BindGroupDescriptor {
                        label: Some("effects-texture-bind-group"),
                        layout: context.texture_sampler_bind_group_layout(),
                        entries: &[
                            wgpu::BindGroupEntry {
                                binding: 0,
                                resource: wgpu::BindingResource::TextureView(&input_view),
                            },
                            wgpu::BindGroupEntry {
                                binding: 1,
                                resource: wgpu::BindingResource::Sampler(context.linear_sampler()),
                            },
                        ],
                    });
            let uniform_buffer =
                context
                    .device()
                    .create_buffer_init(&wgpu::util::BufferInitDescriptor {
                        label: Some("effects-uniform-buffer"),
                        contents: &pack_effect_uniforms(pass, width, height)?,
                        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                    });
            let uniform_bind_group =
                context
                    .device()
                    .create_bind_group(&wgpu::BindGroupDescriptor {
                        label: Some("effects-uniform-bind-group"),
                        layout: &self.uniform_bind_group_layout,
                        entries: &[wgpu::BindGroupEntry {
                            binding: 0,
                            resource: uniform_buffer.as_entire_binding(),
                        }],
                    });
            let pipeline = self.pipelines.get(&pass.shader).ok_or_else(|| {
                EffectsError::UnknownEffectShader {
                    shader: pass.shader.clone(),
                }
            })?;

            {
                let mut render_pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("effects-render-pass"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &output_view,
                        resolve_target: None,
                        depth_slice: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    occlusion_query_set: None,
                    timestamp_writes: None,
                    multiview_mask: None,
                });
                render_pass.set_pipeline(pipeline);
                render_pass.set_vertex_buffer(0, context.fullscreen_quad().slice(..));
                render_pass.set_bind_group(0, &texture_bind_group, &[]);
                render_pass.set_bind_group(1, &uniform_bind_group, &[]);
                render_pass.draw(0..6, 0..1);
            }

            current_texture = Some(output_texture);
        }

        current_texture.ok_or(EffectsError::MissingEffectPasses)
    }
}

fn pack_blur_uniforms(
    pass: &EffectPass,
    width: u32,
    height: u32,
) -> Result<EffectUniformBuffer, EffectsError> {
    let shader = pass.shader.as_str();
    let sigma = read_number_uniform(pass, "u_sigma")?;
    let step = read_number_uniform(pass, "u_step")?;
    let direction = read_vec2_uniform(pass, "u_direction")?;

    for uniform in pass.uniforms.keys() {
        if uniform == "u_sigma" || uniform == "u_step" || uniform == "u_direction" {
            continue;
        }
        return Err(EffectsError::UnsupportedUniform {
            shader: shader.to_string(),
            uniform: uniform.clone(),
        });
    }

    Ok(EffectUniformBuffer {
        resolution: [width as f32, height as f32],
        direction,
        scalars: [sigma, step, 0.0, 0.0],
    })
}

fn read_number_uniform(pass: &EffectPass, uniform: &str) -> Result<f32, EffectsError> {
    let Some(value) = pass.uniforms.get(uniform) else {
        return Err(EffectsError::MissingUniform {
            shader: pass.shader.clone(),
            uniform: uniform.to_string(),
        });
    };
    match value {
        UniformValue::Number(value) => Ok(*value),
        UniformValue::Vector(_) => Err(EffectsError::InvalidNumberUniform {
            shader: pass.shader.clone(),
            uniform: uniform.to_string(),
        }),
    }
}

fn read_vec2_uniform(pass: &EffectPass, uniform: &str) -> Result<[f32; 2], EffectsError> {
    let Some(value) = pass.uniforms.get(uniform) else {
        return Err(EffectsError::MissingUniform {
            shader: pass.shader.clone(),
            uniform: uniform.to_string(),
        });
    };
    let UniformValue::Vector(values) = value else {
        return Err(EffectsError::InvalidVectorUniform {
            shader: pass.shader.clone(),
            uniform: uniform.to_string(),
            expected_length: 2,
        });
    };
    if values.len() != 2 {
        return Err(EffectsError::InvalidVectorUniform {
            shader: pass.shader.clone(),
            uniform: uniform.to_string(),
            expected_length: 2,
        });
    }
    Ok([values[0], values[1]])
}

fn pack_effect_uniforms(
    pass: &EffectPass,
    width: u32,
    height: u32,
) -> Result<Vec<u8>, EffectsError> {
    match pass.shader.as_str() {
        "gaussian-blur" => {
            Ok(bytemuck::bytes_of(&pack_blur_uniforms(pass, width, height)?).to_vec())
        }
        "colour-grade" => {
            const NAMES: [&str; 4] = [
                "u_grade_a",
                "u_grade_b",
                "u_shadow_tint",
                "u_highlight_tint",
            ];
            for name in pass.uniforms.keys() {
                if !NAMES.contains(&name.as_str()) {
                    return Err(EffectsError::UnsupportedUniform {
                        shader: pass.shader.clone(),
                        uniform: name.clone(),
                    });
                }
            }
            let mut packed = [[0.0_f32; 4]; 4];
            for (slot, name) in NAMES.iter().enumerate() {
                let value =
                    pass.uniforms
                        .get(*name)
                        .ok_or_else(|| EffectsError::MissingUniform {
                            shader: pass.shader.clone(),
                            uniform: name.to_string(),
                        })?;
                match value {
                    UniformValue::Vector(values) if values.len() == 4 => {
                        if values.iter().any(|value| !value.is_finite()) {
                            return Err(EffectsError::NonFiniteUniform {
                                shader: pass.shader.clone(),
                                uniform: name.to_string(),
                            });
                        }
                        packed[slot].copy_from_slice(values);
                    }
                    _ => {
                        return Err(EffectsError::InvalidVectorUniform {
                            shader: pass.shader.clone(),
                            uniform: name.to_string(),
                            expected_length: 4,
                        });
                    }
                }
            }
            Ok(bytemuck::bytes_of(&packed).to_vec())
        }
        "finishing" => {
            for name in pass.uniforms.keys() {
                if name != "u_finish" {
                    return Err(EffectsError::UnsupportedUniform {
                        shader: pass.shader.clone(),
                        uniform: name.clone(),
                    });
                }
            }
            let value =
                pass.uniforms
                    .get("u_finish")
                    .ok_or_else(|| EffectsError::MissingUniform {
                        shader: pass.shader.clone(),
                        uniform: "u_finish".to_string(),
                    })?;
            let UniformValue::Vector(values) = value else {
                return Err(EffectsError::InvalidVectorUniform {
                    shader: pass.shader.clone(),
                    uniform: "u_finish".to_string(),
                    expected_length: 4,
                });
            };
            if values.len() != 4 {
                return Err(EffectsError::InvalidVectorUniform {
                    shader: pass.shader.clone(),
                    uniform: "u_finish".to_string(),
                    expected_length: 4,
                });
            }
            if values.iter().any(|value| !value.is_finite()) {
                return Err(EffectsError::NonFiniteUniform {
                    shader: pass.shader.clone(),
                    uniform: "u_finish".to_string(),
                });
            }
            let packed: [f32; 8] = [
                width as f32,
                height as f32,
                0.0,
                0.0,
                values[0],
                values[1],
                values[2],
                values[3],
            ];
            Ok(bytemuck::bytes_of(&packed).to_vec())
        }
        "hsl" => {
            const NAMES: [&str; 3] = ["u_hue", "u_sat", "u_light"];
            for name in pass.uniforms.keys() {
                if !NAMES.contains(&name.as_str()) {
                    return Err(EffectsError::UnsupportedUniform {
                        shader: pass.shader.clone(),
                        uniform: name.clone(),
                    });
                }
            }
            let mut packed = [0.0_f32; 24];
            for (slot, name) in NAMES.iter().enumerate() {
                let value =
                    pass.uniforms
                        .get(*name)
                        .ok_or_else(|| EffectsError::MissingUniform {
                            shader: pass.shader.clone(),
                            uniform: name.to_string(),
                        })?;
                let UniformValue::Vector(values) = value else {
                    return Err(EffectsError::InvalidVectorUniform {
                        shader: pass.shader.clone(),
                        uniform: name.to_string(),
                        expected_length: 8,
                    });
                };
                if values.len() != 8 {
                    return Err(EffectsError::InvalidVectorUniform {
                        shader: pass.shader.clone(),
                        uniform: name.to_string(),
                        expected_length: 8,
                    });
                }
                if values.iter().any(|value| !value.is_finite()) {
                    return Err(EffectsError::NonFiniteUniform {
                        shader: pass.shader.clone(),
                        uniform: name.to_string(),
                    });
                }
                packed[slot * 8..slot * 8 + 8].copy_from_slice(values);
            }
            Ok(bytemuck::bytes_of(&packed).to_vec())
        }
        "curves" => {
            const NAMES: [&str; 4] = ["u_master", "u_red", "u_green", "u_blue"];
            for name in pass.uniforms.keys() {
                if !NAMES.contains(&name.as_str()) {
                    return Err(EffectsError::UnsupportedUniform {
                        shader: pass.shader.clone(),
                        uniform: name.clone(),
                    });
                }
            }
            let mut packed = [0.0_f32; 32];
            for (slot, name) in NAMES.iter().enumerate() {
                let value =
                    pass.uniforms
                        .get(*name)
                        .ok_or_else(|| EffectsError::MissingUniform {
                            shader: pass.shader.clone(),
                            uniform: name.to_string(),
                        })?;
                let UniformValue::Vector(values) = value else {
                    return Err(EffectsError::InvalidVectorUniform {
                        shader: pass.shader.clone(),
                        uniform: name.to_string(),
                        expected_length: 5,
                    });
                };
                if values.len() != 5 {
                    return Err(EffectsError::InvalidVectorUniform {
                        shader: pass.shader.clone(),
                        uniform: name.to_string(),
                        expected_length: 5,
                    });
                }
                if values.iter().any(|value| !value.is_finite()) {
                    return Err(EffectsError::NonFiniteUniform {
                        shader: pass.shader.clone(),
                        uniform: name.to_string(),
                    });
                }
                packed[slot * 8..slot * 8 + 5].copy_from_slice(values);
            }
            Ok(bytemuck::bytes_of(&packed).to_vec())
        }
        "colour-adjust" => {
            const NAMES: [&str; 2] = ["u_adjust_a", "u_adjust_b"];
            for name in pass.uniforms.keys() {
                if !NAMES.contains(&name.as_str()) {
                    return Err(EffectsError::UnsupportedUniform {
                        shader: pass.shader.clone(),
                        uniform: name.clone(),
                    });
                }
            }
            let mut packed = [0.0_f32; 8];
            for (slot, name) in NAMES.iter().enumerate() {
                let value =
                    pass.uniforms
                        .get(*name)
                        .ok_or_else(|| EffectsError::MissingUniform {
                            shader: pass.shader.clone(),
                            uniform: name.to_string(),
                        })?;
                let UniformValue::Vector(values) = value else {
                    return Err(EffectsError::InvalidVectorUniform {
                        shader: pass.shader.clone(),
                        uniform: name.to_string(),
                        expected_length: 4,
                    });
                };
                if values.len() != 4 {
                    return Err(EffectsError::InvalidVectorUniform {
                        shader: pass.shader.clone(),
                        uniform: name.to_string(),
                        expected_length: 4,
                    });
                }
                if values.iter().any(|value| !value.is_finite()) {
                    return Err(EffectsError::NonFiniteUniform {
                        shader: pass.shader.clone(),
                        uniform: name.to_string(),
                    });
                }
                packed[slot * 4..slot * 4 + 4].copy_from_slice(values);
            }
            Ok(bytemuck::bytes_of(&packed).to_vec())
        }
        "denoise" => {
            for name in pass.uniforms.keys() {
                if name != "u_denoise" {
                    return Err(EffectsError::UnsupportedUniform {
                        shader: pass.shader.clone(),
                        uniform: name.clone(),
                    });
                }
            }
            let value =
                pass.uniforms
                    .get("u_denoise")
                    .ok_or_else(|| EffectsError::MissingUniform {
                        shader: pass.shader.clone(),
                        uniform: "u_denoise".to_string(),
                    })?;
            let UniformValue::Vector(values) = value else {
                return Err(EffectsError::InvalidVectorUniform {
                    shader: pass.shader.clone(),
                    uniform: "u_denoise".to_string(),
                    expected_length: 4,
                });
            };
            if values.len() != 4 {
                return Err(EffectsError::InvalidVectorUniform {
                    shader: pass.shader.clone(),
                    uniform: "u_denoise".to_string(),
                    expected_length: 4,
                });
            }
            if values.iter().any(|value| !value.is_finite()) {
                return Err(EffectsError::NonFiniteUniform {
                    shader: pass.shader.clone(),
                    uniform: "u_denoise".to_string(),
                });
            }
            let packed: [f32; 8] = [
                width as f32,
                height as f32,
                0.0,
                0.0,
                values[0],
                values[1],
                values[2],
                values[3],
            ];
            Ok(bytemuck::bytes_of(&packed).to_vec())
        }
        "stylise" => {
            for name in pass.uniforms.keys() {
                if name != "u_stylise" {
                    return Err(EffectsError::UnsupportedUniform {
                        shader: pass.shader.clone(),
                        uniform: name.clone(),
                    });
                }
            }
            let value =
                pass.uniforms
                    .get("u_stylise")
                    .ok_or_else(|| EffectsError::MissingUniform {
                        shader: pass.shader.clone(),
                        uniform: "u_stylise".to_string(),
                    })?;
            let UniformValue::Vector(values) = value else {
                return Err(EffectsError::InvalidVectorUniform {
                    shader: pass.shader.clone(),
                    uniform: "u_stylise".to_string(),
                    expected_length: 4,
                });
            };
            if values.len() != 4 {
                return Err(EffectsError::InvalidVectorUniform {
                    shader: pass.shader.clone(),
                    uniform: "u_stylise".to_string(),
                    expected_length: 4,
                });
            }
            if values.iter().any(|value| !value.is_finite()) {
                return Err(EffectsError::NonFiniteUniform {
                    shader: pass.shader.clone(),
                    uniform: "u_stylise".to_string(),
                });
            }
            if !matches!(
                values[0],
                0.0 | 1.0 | 2.0 | 3.0 | 4.0 | 5.0 | 6.0 | 7.0 | 8.0 | 9.0
            ) {
                return Err(EffectsError::InvalidUniformValue {
                    shader: pass.shader.clone(),
                    uniform: "u_stylise".to_string(),
                    value: values[0],
                });
            }
            let packed: [f32; 8] = [
                width as f32,
                height as f32,
                0.0,
                0.0,
                values[0],
                values[1],
                values[2],
                values[3],
            ];
            Ok(bytemuck::bytes_of(&packed).to_vec())
        }
        "chroma-key" => {
            const NAMES: [&str; 2] = ["u_chroma_key", "u_chroma_edge"];
            for name in pass.uniforms.keys() {
                if !NAMES.contains(&name.as_str()) {
                    return Err(EffectsError::UnsupportedUniform {
                        shader: pass.shader.clone(),
                        uniform: name.clone(),
                    });
                }
            }
            let mut packed = [0.0_f32; 8];
            for (slot, name) in NAMES.iter().enumerate() {
                let value =
                    pass.uniforms
                        .get(*name)
                        .ok_or_else(|| EffectsError::MissingUniform {
                            shader: pass.shader.clone(),
                            uniform: name.to_string(),
                        })?;
                let UniformValue::Vector(values) = value else {
                    return Err(EffectsError::InvalidVectorUniform {
                        shader: pass.shader.clone(),
                        uniform: name.to_string(),
                        expected_length: 4,
                    });
                };
                if values.len() != 4 {
                    return Err(EffectsError::InvalidVectorUniform {
                        shader: pass.shader.clone(),
                        uniform: name.to_string(),
                        expected_length: 4,
                    });
                }
                if values.iter().any(|value| !value.is_finite()) {
                    return Err(EffectsError::NonFiniteUniform {
                        shader: pass.shader.clone(),
                        uniform: name.to_string(),
                    });
                }
                if let Some(bad) = values
                    .iter()
                    .copied()
                    .find(|value| !(0.0..=1.0).contains(value))
                {
                    return Err(EffectsError::InvalidUniformValue {
                        shader: pass.shader.clone(),
                        uniform: name.to_string(),
                        value: bad,
                    });
                }
                packed[slot * 4..slot * 4 + 4].copy_from_slice(values);
            }
            Ok(bytemuck::bytes_of(&packed).to_vec())
        }
        _ => Err(EffectsError::UnknownEffectShader {
            shader: pass.shader.clone(),
        }),
    }
}

#[cfg(test)]
#[path = "tests.rs"]
mod tests;
