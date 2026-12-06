use std::collections::HashMap;

use bytemuck::{Pod, Zeroable};
use gpu::{FULLSCREEN_SHADER_SOURCE, GpuContext};
use thiserror::Error;
use wgpu::util::DeviceExt;

use super::assemble_shader;
use super::presets::{TRANSITION_PRESETS, pack_params};

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub(super) struct TransitionUniformBuffer {
    resolution: [f32; 2],
    progress: f32,
    ratio: f32,
    p: [[f32; 4]; 4],
}

const _: () = assert!(std::mem::size_of::<TransitionUniformBuffer>() == 80);

#[derive(Debug, Error)]
pub enum TransitionError {
    #[error("Unknown transition preset '{preset}'")]
    UnknownPreset { preset: String },
    #[error("Transition preset '{preset}' has no parameter '{param}'")]
    UnknownParam { preset: String, param: String },
    #[error("Parameter '{param}' for transition preset '{preset}' must have {expected} components")]
    InvalidParam {
        preset: String,
        param: String,
        expected: usize,
    },
    #[error("Parameter '{param}' for transition preset '{preset}' must contain only finite values")]
    NonFiniteParam { preset: String, param: String },
    #[error("Transition progress for preset '{preset}' must be finite")]
    NonFiniteProgress { preset: String },
}

pub struct TransitionPipeline {
    texture_layout: wgpu::BindGroupLayout,
    uniform_layout: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    pipelines: HashMap<&'static str, wgpu::RenderPipeline>,
}

impl TransitionPipeline {
    pub fn new(context: &GpuContext) -> Self {
        let device = context.device();
        let texture_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("transitions-texture-bind-group-layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        multisampled: false,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        multisampled: false,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("transitions-uniform-bind-group-layout"),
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
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("transitions-sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });
        let vertex_shader_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("transitions-fullscreen-shader"),
            source: wgpu::ShaderSource::Wgsl(FULLSCREEN_SHADER_SOURCE.into()),
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("transitions-pipeline-layout"),
            bind_group_layouts: &[Some(&texture_layout), Some(&uniform_layout)],
            immediate_size: 0,
        });
        let pipelines = TRANSITION_PRESETS
            .iter()
            .map(|preset| {
                let source = assemble_shader(preset.source);
                let shader_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                    label: Some(preset.id),
                    source: wgpu::ShaderSource::Wgsl(source.into()),
                });
                let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                    label: Some(preset.id),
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
                (preset.id, pipeline)
            })
            .collect();

        Self {
            texture_layout,
            uniform_layout,
            sampler,
            pipelines,
        }
    }

    /// Draws `preset_id` between `from` and `to` and returns the rendered texture.
    #[allow(clippy::too_many_arguments)]
    pub fn render(
        &self,
        context: &GpuContext,
        from: &wgpu::Texture,
        to: &wgpu::Texture,
        width: u32,
        height: u32,
        preset_id: &str,
        progress: f32,
        params: &[(&str, &[f32])],
    ) -> Result<wgpu::Texture, TransitionError> {
        let mut encoder =
            context
                .device()
                .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                    label: Some("transitions-command-encoder"),
                });
        let output = self.render_with_encoder(
            context,
            &mut encoder,
            from,
            to,
            width,
            height,
            preset_id,
            progress,
            params,
        )?;
        context.queue().submit([encoder.finish()]);
        Ok(output)
    }

    /// Records the transition pass on `encoder` without submitting it.
    #[allow(clippy::too_many_arguments)]
    pub fn render_with_encoder(
        &self,
        context: &GpuContext,
        encoder: &mut wgpu::CommandEncoder,
        from: &wgpu::Texture,
        to: &wgpu::Texture,
        width: u32,
        height: u32,
        preset_id: &str,
        progress: f32,
        params: &[(&str, &[f32])],
    ) -> Result<wgpu::Texture, TransitionError> {
        let preset = TRANSITION_PRESETS
            .iter()
            .find(|preset| preset.id == preset_id)
            .ok_or_else(|| TransitionError::UnknownPreset {
                preset: preset_id.to_string(),
            })?;
        let pipeline =
            self.pipelines
                .get(preset.id)
                .ok_or_else(|| TransitionError::UnknownPreset {
                    preset: preset_id.to_string(),
                })?;
        if !progress.is_finite() {
            return Err(TransitionError::NonFiniteProgress {
                preset: preset.id.to_string(),
            });
        }
        let uniforms = TransitionUniformBuffer {
            resolution: [width as f32, height as f32],
            progress: progress.clamp(0.0, 1.0),
            ratio: width as f32 / height as f32,
            p: pack_params(preset, params)?,
        };

        let device = context.device();
        let output = context.create_render_texture(width, height, "transition-output");
        let from_view = from.create_view(&wgpu::TextureViewDescriptor::default());
        let to_view = to.create_view(&wgpu::TextureViewDescriptor::default());
        let output_view = output.create_view(&wgpu::TextureViewDescriptor::default());
        let texture_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("transitions-texture-bind-group"),
            layout: &self.texture_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&from_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&to_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
            ],
        });
        let uniform_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("transitions-uniform-buffer"),
            contents: bytemuck::bytes_of(&uniforms),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let uniform_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("transitions-uniform-bind-group"),
            layout: &self.uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform_buffer.as_entire_binding(),
            }],
        });

        {
            let mut render_pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("transitions-render-pass"),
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

        Ok(output)
    }
}
