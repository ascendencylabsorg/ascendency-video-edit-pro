use crate::{
    BlendMode, CanvasClearDescriptor, Compositor, FrameDescriptor, FrameItemDescriptor,
    LayerDescriptor, QuadTransformDescriptor,
};
use gpu::{GpuContext, wgpu};

const LAYER_FIELDS: &str = r#"
    "textureId": "source",
    "transform": {
        "centerX": 960.0,
        "centerY": 540.0,
        "width": 1920.0,
        "height": 1080.0,
        "rotationDegrees": 0.0,
        "flipX": false,
        "flipY": false
    },
    "opacity": 1.0,
    "blendMode": "normal",
    "effectPassGroups": [],
    "mask": null
"#;

fn layer_json() -> String {
    format!("{{{LAYER_FIELDS}}}")
}

fn frame_json(items: &str) -> String {
    format!(
        r#"{{"width": 1920, "height": 1080, "clear": {{"color": [0.0, 0.0, 0.0, 1.0]}}, "items": [{items}]}}"#
    )
}

#[test]
fn transition_descriptor_deserialises_and_serialises() {
    let layer = layer_json();
    let item = format!(
        r#"{{
            "type": "transition",
            "presetId": "fade",
            "progress": 0.25,
            "params": [{{"name": "smoothness", "value": [0.5]}}],
            "from": [{layer}],
            "to": [{layer}]
        }}"#
    );
    let frame = serde_json::from_str::<FrameDescriptor>(&frame_json(&item)).unwrap();
    assert_eq!(frame.items.len(), 1);
    let FrameItemDescriptor::Transition {
        preset_id,
        progress,
        params,
        from,
        to,
    } = &frame.items[0]
    else {
        panic!("expected a transition item");
    };
    assert_eq!(preset_id, "fade");
    assert_eq!(*progress, 0.25);
    assert_eq!(params.len(), 1);
    assert_eq!(params[0].name, "smoothness");
    assert_eq!(params[0].value, vec![0.5]);
    assert_eq!(from.len(), 1);
    assert_eq!(from[0].texture_id, "source");
    assert_eq!(from[0].transform.center_x, 960.0);
    assert_eq!(from[0].transform.width, 1920.0);
    assert_eq!(from[0].transform.height, 1080.0);
    assert_eq!(from[0].opacity, 1.0);
    assert_eq!(from[0].blend_mode, BlendMode::Normal);
    assert!(from[0].effect_pass_groups.is_empty());
    assert!(from[0].mask.is_none());
    assert_eq!(to.len(), 1);
    assert_eq!(to[0].texture_id, "source");
    assert_eq!(to[0].opacity, 1.0);

    // Serialising back produces the JSON shape the TypeScript side will send.
    let serialised = serde_json::to_value(&frame.items[0]).unwrap();
    assert_eq!(serialised["type"].as_str().unwrap(), "transition");
    assert_eq!(serialised["presetId"].as_str().unwrap(), "fade");
    assert_eq!(serialised["progress"].as_f64().unwrap(), 0.25);
    assert_eq!(
        serialised["params"][0]["name"].as_str().unwrap(),
        "smoothness"
    );
    assert_eq!(serialised["params"][0]["value"][0].as_f64().unwrap(), 0.5);
    assert_eq!(
        serialised["from"][0]["textureId"].as_str().unwrap(),
        "source"
    );
    assert_eq!(
        serialised["from"][0]["transform"]["centerX"]
            .as_f64()
            .unwrap(),
        960.0
    );
    assert_eq!(serialised["to"][0]["textureId"].as_str().unwrap(), "source");

    let without_params = r#"{
        "type": "transition",
        "presetId": "fade",
        "progress": 0.5,
        "from": [],
        "to": []
    }"#;
    let frame = serde_json::from_str::<FrameDescriptor>(&frame_json(without_params)).unwrap();
    let FrameItemDescriptor::Transition {
        params, from, to, ..
    } = &frame.items[0]
    else {
        panic!("expected a transition item");
    };
    assert!(params.is_empty());
    assert!(from.is_empty());
    assert!(to.is_empty());
}

#[test]
fn layer_descriptor_still_deserialises() {
    let item = format!(r#"{{"type": "layer", {LAYER_FIELDS}}}"#);
    let frame = serde_json::from_str::<FrameDescriptor>(&frame_json(&item)).unwrap();
    let FrameItemDescriptor::Layer(layer) = &frame.items[0] else {
        panic!("expected a layer item");
    };
    assert_eq!(layer.texture_id, "source");
    assert_eq!(layer.blend_mode, BlendMode::Normal);
    assert_eq!(layer.transform.height, 1080.0);
    assert_eq!(layer.transform.crop, [0.0, 0.0, 1.0, 1.0]);
}

#[test]
fn layer_descriptor_crop_deserialises_and_round_trips() {
    // Missing crop means the whole source texture.
    let item = format!(r#"{{"type": "layer", {LAYER_FIELDS}}}"#);
    let frame = serde_json::from_str::<FrameDescriptor>(&frame_json(&item)).unwrap();
    let FrameItemDescriptor::Layer(layer) = &frame.items[0] else {
        panic!("expected a layer item");
    };
    assert_eq!(layer.transform.crop, [0.0, 0.0, 1.0, 1.0]);

    let cropped_fields = LAYER_FIELDS.replace(
        "\"flipY\": false",
        "\"flipY\": false, \"crop\": [0.25, 0.0, 1.0, 1.0]",
    );
    let item = format!(r#"{{"type": "layer", {cropped_fields}}}"#);
    let frame = serde_json::from_str::<FrameDescriptor>(&frame_json(&item)).unwrap();
    let FrameItemDescriptor::Layer(layer) = &frame.items[0] else {
        panic!("expected a layer item");
    };
    assert_eq!(layer.transform.crop, [0.25, 0.0, 1.0, 1.0]);

    let serialised = serde_json::to_value(layer).unwrap();
    assert_eq!(
        serialised["transform"]["crop"],
        serde_json::json!([0.25, 0.0, 1.0, 1.0])
    );
}

#[test]
fn scene_effect_descriptor_still_deserialises() {
    // Older snake_case JSON still deserialises through the alias.
    let item = r#"{
        "type": "sceneEffect",
        "effect_pass_groups": [[{
            "shader": "gaussian-blur",
            "uniforms": {"u_sigma": 3.25, "u_step": 1.5, "u_direction": [0.0, 1.0]}
        }]]
    }"#;
    let frame = serde_json::from_str::<FrameDescriptor>(&frame_json(item)).unwrap();
    let FrameItemDescriptor::SceneEffect { effect_pass_groups } = &frame.items[0] else {
        panic!("expected a scene effect item");
    };
    assert_eq!(effect_pass_groups.len(), 1);
    assert_eq!(effect_pass_groups[0][0].shader, "gaussian-blur");
}

#[test]
fn scene_effect_descriptor_reads_the_web_apps_camel_case() {
    // apps/web/src/services/renderer/compositor/types.ts sends `effectPassGroups`.
    let item = r#"{
        "type": "sceneEffect",
        "effectPassGroups": [[{
            "shader": "gaussian-blur",
            "uniforms": {"u_sigma": 3.25, "u_step": 1.5, "u_direction": [0.0, 1.0]}
        }]]
    }"#;
    let frame = serde_json::from_str::<FrameDescriptor>(&frame_json(item)).unwrap();
    let FrameItemDescriptor::SceneEffect { effect_pass_groups } = &frame.items[0] else {
        panic!("expected a scene effect item");
    };
    assert_eq!(effect_pass_groups[0][0].shader, "gaussian-blur");
    let round_trip = serde_json::to_string(&frame.items[0]).unwrap();
    assert!(round_trip.contains("\"effectPassGroups\""), "{round_trip}");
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

const SIZE: u32 = 4;

fn solid_texture(context: &GpuContext, rgba: [u8; 4]) -> wgpu::Texture {
    let pixel = if context.texture_format() == wgpu::TextureFormat::Bgra8Unorm {
        [rgba[2], rgba[1], rgba[0], rgba[3]]
    } else {
        rgba
    };
    let texture = context.create_render_texture(SIZE, SIZE, "transition-test-source");
    let pixels: Vec<u8> = pixel
        .iter()
        .copied()
        .cycle()
        .take((SIZE * SIZE * 4) as usize)
        .collect();
    context.queue().write_texture(
        texture.as_image_copy(),
        &pixels,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(SIZE * 4),
            rows_per_image: Some(SIZE),
        },
        texture.size(),
    );
    texture
}

fn full_canvas_layer(texture_id: &str) -> LayerDescriptor {
    LayerDescriptor {
        texture_id: texture_id.to_string(),
        transform: QuadTransformDescriptor {
            center_x: SIZE as f32 / 2.0,
            center_y: SIZE as f32 / 2.0,
            width: SIZE as f32,
            height: SIZE as f32,
            rotation_degrees: 0.0,
            flip_x: false,
            flip_y: false,
            crop: [0.0, 0.0, 1.0, 1.0],
        },
        opacity: 1.0,
        blend_mode: BlendMode::Normal,
        effect_pass_groups: Vec::new(),
        mask: None,
    }
}

fn transition_frame(progress: f32) -> FrameDescriptor {
    FrameDescriptor {
        width: SIZE,
        height: SIZE,
        clear: CanvasClearDescriptor {
            color: [0.0, 0.0, 0.0, 1.0],
        },
        items: vec![FrameItemDescriptor::Transition {
            preset_id: "fade".to_string(),
            progress,
            params: Vec::new(),
            from: vec![full_canvas_layer("red")],
            to: vec![full_canvas_layer("blue")],
        }],
    }
}

fn read_pixels(context: &GpuContext, texture: &wgpu::Texture) -> Vec<u8> {
    let bytes_per_row = SIZE * 4;
    let stride = bytes_per_row.div_ceil(256) * 256;
    let buffer = context.device().create_buffer(&wgpu::BufferDescriptor {
        label: Some("transition-test-readback"),
        size: (stride * SIZE) as u64,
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
                bytes_per_row: Some(stride),
                rows_per_image: Some(SIZE),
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
    let mut pixels = Vec::with_capacity((SIZE * SIZE * 4) as usize);
    for row in 0..SIZE {
        let start = (row * stride) as usize;
        pixels.extend_from_slice(&data[start..start + bytes_per_row as usize]);
    }
    drop(data);
    buffer.unmap();
    pixels
}

#[test]
#[ignore = "requires a native GPU; run cargo test -p compositor native_gpu_transition -- --ignored --nocapture"]
fn native_gpu_transition_item_fades() {
    let context = block_on(GpuContext::new()).expect("native GPU adapter required");
    let mut compositor = Compositor::new(&context);
    compositor.upsert_texture("red".to_string(), solid_texture(&context, [255, 0, 0, 255]));
    compositor.upsert_texture(
        "blue".to_string(),
        solid_texture(&context, [0, 0, 255, 255]),
    );

    let bgra = context.texture_format() == wgpu::TextureFormat::Bgra8Unorm;
    for (progress, expected) in [
        (0.0_f32, [255_u8, 0, 0]),
        (0.25, [191, 0, 64]),
        (1.0, [0, 0, 255]),
    ] {
        let output = compositor
            .render_frame_to_texture(&context, &transition_frame(progress))
            .unwrap();
        let pixels = read_pixels(&context, &output);
        for (index, pixel) in pixels.chunks_exact(4).enumerate() {
            for channel in 0..3 {
                let offset = if bgra { 2 - channel } else { channel };
                let actual = pixel[offset] as f32 / 255.0;
                let expected = expected[channel] as f32 / 255.0;
                assert!(
                    (actual - expected).abs() <= 2.0 / 255.0,
                    "progress {progress} pixel {index} channel {channel}: {actual} != {expected}"
                );
            }
            assert_eq!(pixel[3], 255, "progress {progress} pixel {index} alpha");
        }
    }
}

/// An 8×1 source: the left four texels are red, the right four blue. The crop
/// boundary (0.5) then falls exactly between two texel centres, so linear
/// filtering never blends the halves and a half-crop reads pure colours.
fn half_red_half_blue_texture(context: &GpuContext) -> wgpu::Texture {
    const TEXELS: u32 = 8;
    let (red, blue) = if context.texture_format() == wgpu::TextureFormat::Bgra8Unorm {
        ([0u8, 0, 255, 255], [255u8, 0, 0, 255])
    } else {
        ([255u8, 0, 0, 255], [0u8, 0, 255, 255])
    };
    let texture = context.create_render_texture(TEXELS, 1, "crop-test-source");
    let pixels: Vec<u8> = red
        .iter()
        .chain(red.iter())
        .chain(red.iter())
        .chain(red.iter())
        .chain(blue.iter())
        .chain(blue.iter())
        .chain(blue.iter())
        .chain(blue.iter())
        .copied()
        .collect();
    context.queue().write_texture(
        texture.as_image_copy(),
        &pixels,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(TEXELS * 4),
            rows_per_image: Some(1),
        },
        texture.size(),
    );
    texture
}

fn crop_frame(crop: [f32; 4]) -> FrameDescriptor {
    let mut layer = full_canvas_layer("half-half");
    layer.transform.crop = crop;
    FrameDescriptor {
        width: SIZE,
        height: SIZE,
        clear: CanvasClearDescriptor {
            color: [0.0, 0.0, 0.0, 1.0],
        },
        items: vec![FrameItemDescriptor::Layer(layer)],
    }
}

#[test]
#[ignore = "requires a native GPU; run cargo test -p compositor native_gpu_layer_crop -- --ignored --nocapture"]
fn native_gpu_layer_crop() {
    let context = block_on(GpuContext::new()).expect("native GPU adapter required");
    let mut compositor = Compositor::new(&context);
    compositor.upsert_texture(
        "half-half".to_string(),
        half_red_half_blue_texture(&context),
    );

    let bgra = context.texture_format() == wgpu::TextureFormat::Bgra8Unorm;
    for (crop, expected) in [
        ([0.5_f32, 0.0, 1.0, 1.0], [0_u8, 0, 255]),
        ([0.0, 0.0, 0.5, 1.0], [255, 0, 0]),
    ] {
        let output = compositor
            .render_frame_to_texture(&context, &crop_frame(crop))
            .unwrap();
        let pixels = read_pixels(&context, &output);
        for (index, pixel) in pixels.chunks_exact(4).enumerate() {
            for channel in 0..3 {
                let offset = if bgra { 2 - channel } else { channel };
                let actual = pixel[offset] as f32 / 255.0;
                let expected = expected[channel] as f32 / 255.0;
                assert!(
                    (actual - expected).abs() <= 2.0 / 255.0,
                    "crop {crop:?} pixel {index} channel {channel}: {actual} != {expected}"
                );
            }
            assert_eq!(pixel[3], 255, "crop {crop:?} pixel {index} alpha");
        }
    }
}
