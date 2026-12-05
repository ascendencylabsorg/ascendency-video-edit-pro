use crate::{
    BlendMode, CanvasClearDescriptor, Compositor, FrameDescriptor, FrameItemDescriptor,
    LayerDescriptor, QuadTransformDescriptor,
};
use gpu::{GpuContext, wgpu};
use serde::Deserialize;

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
    let frame = FrameDescriptor::deserialize(json::Json::parse(&frame_json(&item))).unwrap();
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
    let serialised = json::Json::parse(&json::to_json(&frame.items[0]));
    assert_eq!(serialised.get("type").as_str(), "transition");
    assert_eq!(serialised.get("presetId").as_str(), "fade");
    assert_eq!(serialised.get("progress").as_f64(), 0.25);
    assert_eq!(
        serialised.get("params").at(0).get("name").as_str(),
        "smoothness"
    );
    assert_eq!(
        serialised.get("params").at(0).get("value").at(0).as_f64(),
        0.5
    );
    assert_eq!(
        serialised.get("from").at(0).get("textureId").as_str(),
        "source"
    );
    assert_eq!(
        serialised
            .get("from")
            .at(0)
            .get("transform")
            .get("centerX")
            .as_f64(),
        960.0
    );
    assert_eq!(
        serialised.get("to").at(0).get("textureId").as_str(),
        "source"
    );

    let without_params = r#"{
        "type": "transition",
        "presetId": "fade",
        "progress": 0.5,
        "from": [],
        "to": []
    }"#;
    let frame =
        FrameDescriptor::deserialize(json::Json::parse(&frame_json(without_params))).unwrap();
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
    let frame = FrameDescriptor::deserialize(json::Json::parse(&frame_json(&item))).unwrap();
    let FrameItemDescriptor::Layer(layer) = &frame.items[0] else {
        panic!("expected a layer item");
    };
    assert_eq!(layer.texture_id, "source");
    assert_eq!(layer.blend_mode, BlendMode::Normal);
    assert_eq!(layer.transform.height, 1080.0);
}

#[test]
fn scene_effect_descriptor_still_deserialises() {
    // Struct-variant fields on `FrameItemDescriptor` keep their snake_case JSON names.
    let item = r#"{
        "type": "sceneEffect",
        "effect_pass_groups": [[{
            "shader": "gaussian-blur",
            "uniforms": {"u_sigma": 3.25, "u_step": 1.5, "u_direction": [0.0, 1.0]}
        }]]
    }"#;
    let frame = FrameDescriptor::deserialize(json::Json::parse(&frame_json(item))).unwrap();
    let FrameItemDescriptor::SceneEffect { effect_pass_groups } = &frame.items[0] else {
        panic!("expected a scene effect item");
    };
    assert_eq!(effect_pass_groups.len(), 1);
    assert_eq!(effect_pass_groups[0][0].shader, "gaussian-blur");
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

/// A tiny JSON reader/writer used only by the wire-format tests above.
///
/// The compositor crate must not gain dependencies (the workspace `Cargo.lock`
/// is outside this change), so the serde shape tests carry their own minimal
/// JSON support instead of pulling in `serde_json`. It only covers the value
/// kinds the frame schema uses: objects, arrays, strings, numbers, booleans
/// and null.
mod json {
    use serde::Deserializer;
    use serde::Serialize;
    use serde::de::{self, MapAccess, SeqAccess, Visitor};
    use serde::ser::{self, Impossible, SerializeMap, SerializeSeq, SerializeStruct, Serializer};

    #[derive(Debug, Clone, PartialEq)]
    pub enum Json {
        Null,
        Bool(bool),
        Number(f64),
        String(String),
        Array(Vec<Json>),
        Object(Vec<(String, Json)>),
    }

    impl Json {
        pub fn parse(source: &str) -> Self {
            let mut parser = Parser {
                bytes: source.as_bytes(),
                position: 0,
            };
            let value = parser.value();
            parser.skip_whitespace();
            assert_eq!(
                parser.position,
                parser.bytes.len(),
                "unexpected trailing JSON input"
            );
            value
        }

        pub fn get(&self, key: &str) -> &Self {
            let Self::Object(entries) = self else {
                panic!("expected a JSON object, found {self:?}");
            };
            entries
                .iter()
                .find_map(|(name, value)| (name == key).then_some(value))
                .unwrap_or_else(|| panic!("missing JSON key {key} in {self:?}"))
        }

        pub fn at(&self, index: usize) -> &Self {
            let Self::Array(items) = self else {
                panic!("expected a JSON array, found {self:?}");
            };
            &items[index]
        }

        pub fn as_str(&self) -> &str {
            let Self::String(value) = self else {
                panic!("expected a JSON string, found {self:?}");
            };
            value
        }

        pub fn as_f64(&self) -> f64 {
            let Self::Number(value) = self else {
                panic!("expected a JSON number, found {self:?}");
            };
            *value
        }
    }

    struct Parser<'a> {
        bytes: &'a [u8],
        position: usize,
    }

    impl Parser<'_> {
        fn peek(&self) -> Option<u8> {
            self.bytes.get(self.position).copied()
        }

        fn skip_whitespace(&mut self) {
            while matches!(self.peek(), Some(b' ' | b'\n' | b'\r' | b'\t')) {
                self.position += 1;
            }
        }

        fn expect(&mut self, byte: u8) {
            assert_eq!(self.peek(), Some(byte), "expected JSON byte {byte:?}");
            self.position += 1;
        }

        fn literal(&mut self, text: &str) {
            assert!(
                self.bytes[self.position..].starts_with(text.as_bytes()),
                "expected JSON literal {text}"
            );
            self.position += text.len();
        }

        fn value(&mut self) -> Json {
            self.skip_whitespace();
            match self.peek() {
                Some(b'{') => self.object(),
                Some(b'[') => self.array(),
                Some(b'"') => Json::String(self.string()),
                Some(b't') => {
                    self.literal("true");
                    Json::Bool(true)
                }
                Some(b'f') => {
                    self.literal("false");
                    Json::Bool(false)
                }
                Some(b'n') => {
                    self.literal("null");
                    Json::Null
                }
                Some(_) => self.number(),
                None => panic!("unexpected end of JSON input"),
            }
        }

        fn object(&mut self) -> Json {
            self.expect(b'{');
            let mut entries = Vec::new();
            self.skip_whitespace();
            if self.peek() == Some(b'}') {
                self.position += 1;
                return Json::Object(entries);
            }
            loop {
                self.skip_whitespace();
                let key = self.string();
                self.skip_whitespace();
                self.expect(b':');
                entries.push((key, self.value()));
                self.skip_whitespace();
                match self.peek() {
                    Some(b',') => self.position += 1,
                    Some(b'}') => {
                        self.position += 1;
                        break;
                    }
                    other => panic!("unexpected {other:?} in JSON object"),
                }
            }
            Json::Object(entries)
        }

        fn array(&mut self) -> Json {
            self.expect(b'[');
            let mut items = Vec::new();
            self.skip_whitespace();
            if self.peek() == Some(b']') {
                self.position += 1;
                return Json::Array(items);
            }
            loop {
                items.push(self.value());
                self.skip_whitespace();
                match self.peek() {
                    Some(b',') => self.position += 1,
                    Some(b']') => {
                        self.position += 1;
                        break;
                    }
                    other => panic!("unexpected {other:?} in JSON array"),
                }
            }
            Json::Array(items)
        }

        fn string(&mut self) -> String {
            self.expect(b'"');
            let mut out = String::new();
            loop {
                let byte = self.peek().expect("unterminated JSON string");
                self.position += 1;
                match byte {
                    b'"' => return out,
                    b'\\' => {
                        let escape = self.peek().expect("unterminated JSON escape");
                        self.position += 1;
                        out.push(match escape {
                            b'"' => '"',
                            b'\\' => '\\',
                            b'/' => '/',
                            b'n' => '\n',
                            b't' => '\t',
                            b'r' => '\r',
                            other => panic!("unsupported JSON escape: {:?}", other as char),
                        });
                    }
                    other => out.push(other as char),
                }
            }
        }

        fn number(&mut self) -> Json {
            let start = self.position;
            while matches!(
                self.peek(),
                Some(b'0'..=b'9' | b'-' | b'+' | b'.' | b'e' | b'E')
            ) {
                self.position += 1;
            }
            let text = std::str::from_utf8(&self.bytes[start..self.position]).expect("utf8 number");
            Json::Number(
                text.parse()
                    .unwrap_or_else(|_| panic!("invalid JSON number {text}")),
            )
        }
    }

    impl<'de> Deserializer<'de> for Json {
        type Error = de::value::Error;

        fn deserialize_any<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Self::Error> {
            match self {
                Json::Null => visitor.visit_unit(),
                Json::Bool(value) => visitor.visit_bool(value),
                Json::Number(value) if value >= 0.0 && value.fract() == 0.0 => {
                    visitor.visit_u64(value as u64)
                }
                Json::Number(value) => visitor.visit_f64(value),
                Json::String(value) => visitor.visit_string(value),
                Json::Array(values) => visitor.visit_seq(JsonSeq {
                    values: values.into_iter(),
                }),
                Json::Object(entries) => visitor.visit_map(JsonMap {
                    entries: entries.into_iter(),
                    value: None,
                }),
            }
        }

        serde::forward_to_deserialize_any! {
            bool i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f32 f64 char str string
            bytes byte_buf option unit unit_struct newtype_struct seq tuple tuple_struct
            map struct enum identifier ignored_any
        }
    }

    struct JsonSeq {
        values: std::vec::IntoIter<Json>,
    }

    impl<'de> SeqAccess<'de> for JsonSeq {
        type Error = de::value::Error;

        fn next_element_seed<T: de::DeserializeSeed<'de>>(
            &mut self,
            seed: T,
        ) -> Result<Option<T::Value>, Self::Error> {
            match self.values.next() {
                Some(value) => seed.deserialize(value).map(Some),
                None => Ok(None),
            }
        }
    }

    struct JsonMap {
        entries: std::vec::IntoIter<(String, Json)>,
        value: Option<Json>,
    }

    impl<'de> MapAccess<'de> for JsonMap {
        type Error = de::value::Error;

        fn next_key_seed<K: de::DeserializeSeed<'de>>(
            &mut self,
            seed: K,
        ) -> Result<Option<K::Value>, Self::Error> {
            match self.entries.next() {
                Some((key, value)) => {
                    self.value = Some(value);
                    seed.deserialize(Json::String(key)).map(Some)
                }
                None => Ok(None),
            }
        }

        fn next_value_seed<V: de::DeserializeSeed<'de>>(
            &mut self,
            seed: V,
        ) -> Result<V::Value, Self::Error> {
            let value = self.value.take().expect("JSON value requested before key");
            seed.deserialize(value)
        }
    }

    /// Serialises serde values into compact JSON, so tests can assert on the
    /// exact wire shape their TypeScript peers will produce.
    #[derive(Clone)]
    struct Trace(std::rc::Rc<std::cell::RefCell<String>>);

    impl Trace {
        fn new() -> Self {
            Self(std::rc::Rc::new(std::cell::RefCell::new(String::new())))
        }

        fn push(&self, text: &str) {
            self.0.borrow_mut().push_str(text);
        }

        fn push_quoted(&self, text: &str) {
            let mut out = self.0.borrow_mut();
            out.push('"');
            for character in text.chars() {
                match character {
                    '"' => out.push_str("\\\""),
                    '\\' => out.push_str("\\\\"),
                    '\n' => out.push_str("\\n"),
                    '\r' => out.push_str("\\r"),
                    '\t' => out.push_str("\\t"),
                    other => out.push(other),
                }
            }
            out.push('"');
        }

        fn text(&self) -> String {
            self.0.borrow().clone()
        }
    }

    pub fn to_json<T: ?Sized + Serialize>(value: &T) -> String {
        let trace = Trace::new();
        value.serialize(trace.clone()).unwrap();
        trace.text()
    }

    struct TraceSeq {
        trace: Trace,
        first: bool,
    }

    impl SerializeSeq for TraceSeq {
        type Ok = ();
        type Error = de::value::Error;

        fn serialize_element<T: ?Sized + Serialize>(
            &mut self,
            value: &T,
        ) -> Result<(), Self::Error> {
            if !self.first {
                self.trace.push(",");
            }
            self.first = false;
            value.serialize(self.trace.clone())
        }

        fn end(self) -> Result<(), Self::Error> {
            self.trace.push("]");
            Ok(())
        }
    }

    struct TraceMap {
        trace: Trace,
        first: bool,
    }

    impl SerializeMap for TraceMap {
        type Ok = ();
        type Error = de::value::Error;

        fn serialize_key<T: ?Sized + Serialize>(&mut self, key: &T) -> Result<(), Self::Error> {
            if !self.first {
                self.trace.push(",");
            }
            self.first = false;
            key.serialize(self.trace.clone())
        }

        fn serialize_value<T: ?Sized + Serialize>(&mut self, value: &T) -> Result<(), Self::Error> {
            self.trace.push(":");
            value.serialize(self.trace.clone())
        }

        fn end(self) -> Result<(), Self::Error> {
            self.trace.push("}");
            Ok(())
        }
    }

    struct TraceStruct {
        trace: Trace,
        first: bool,
    }

    impl SerializeStruct for TraceStruct {
        type Ok = ();
        type Error = de::value::Error;

        fn serialize_field<T: ?Sized + Serialize>(
            &mut self,
            key: &'static str,
            value: &T,
        ) -> Result<(), Self::Error> {
            if !self.first {
                self.trace.push(",");
            }
            self.first = false;
            self.trace.push_quoted(key);
            self.trace.push(":");
            value.serialize(self.trace.clone())
        }

        fn end(self) -> Result<(), Self::Error> {
            self.trace.push("}");
            Ok(())
        }
    }

    fn unsupported() -> de::value::Error {
        <de::value::Error as ser::Error>::custom("unsupported value in trace serialiser")
    }

    impl Serializer for Trace {
        type Ok = ();
        type Error = de::value::Error;
        type SerializeSeq = TraceSeq;
        type SerializeTuple = Impossible<(), de::value::Error>;
        type SerializeTupleStruct = Impossible<(), de::value::Error>;
        type SerializeTupleVariant = Impossible<(), de::value::Error>;
        type SerializeMap = TraceMap;
        type SerializeStruct = TraceStruct;
        type SerializeStructVariant = Impossible<(), de::value::Error>;

        fn serialize_bool(self, value: bool) -> Result<(), Self::Error> {
            self.push(if value { "true" } else { "false" });
            Ok(())
        }

        fn serialize_i8(self, value: i8) -> Result<(), Self::Error> {
            self.push(&format!("{value}"));
            Ok(())
        }

        fn serialize_i16(self, value: i16) -> Result<(), Self::Error> {
            self.push(&format!("{value}"));
            Ok(())
        }

        fn serialize_i32(self, value: i32) -> Result<(), Self::Error> {
            self.push(&format!("{value}"));
            Ok(())
        }

        fn serialize_i64(self, value: i64) -> Result<(), Self::Error> {
            self.push(&format!("{value}"));
            Ok(())
        }

        fn serialize_i128(self, value: i128) -> Result<(), Self::Error> {
            self.push(&format!("{value}"));
            Ok(())
        }

        fn serialize_u8(self, value: u8) -> Result<(), Self::Error> {
            self.push(&format!("{value}"));
            Ok(())
        }

        fn serialize_u16(self, value: u16) -> Result<(), Self::Error> {
            self.push(&format!("{value}"));
            Ok(())
        }

        fn serialize_u32(self, value: u32) -> Result<(), Self::Error> {
            self.push(&format!("{value}"));
            Ok(())
        }

        fn serialize_u64(self, value: u64) -> Result<(), Self::Error> {
            self.push(&format!("{value}"));
            Ok(())
        }

        fn serialize_u128(self, value: u128) -> Result<(), Self::Error> {
            self.push(&format!("{value}"));
            Ok(())
        }

        fn serialize_f32(self, value: f32) -> Result<(), Self::Error> {
            self.push(&format!("{value}"));
            Ok(())
        }

        fn serialize_f64(self, value: f64) -> Result<(), Self::Error> {
            self.push(&format!("{value}"));
            Ok(())
        }

        fn serialize_char(self, value: char) -> Result<(), Self::Error> {
            self.push_quoted(&value.to_string());
            Ok(())
        }

        fn serialize_str(self, value: &str) -> Result<(), Self::Error> {
            self.push_quoted(value);
            Ok(())
        }

        fn serialize_bytes(self, _value: &[u8]) -> Result<(), Self::Error> {
            Err(unsupported())
        }

        fn serialize_none(self) -> Result<(), Self::Error> {
            self.push("null");
            Ok(())
        }

        fn serialize_some<T: ?Sized + Serialize>(self, value: &T) -> Result<(), Self::Error> {
            value.serialize(self)
        }

        fn serialize_unit(self) -> Result<(), Self::Error> {
            self.push("null");
            Ok(())
        }

        fn serialize_unit_struct(self, _name: &'static str) -> Result<(), Self::Error> {
            self.push("null");
            Ok(())
        }

        fn serialize_unit_variant(
            self,
            _name: &'static str,
            _index: u32,
            variant: &'static str,
        ) -> Result<(), Self::Error> {
            self.push_quoted(variant);
            Ok(())
        }

        fn serialize_newtype_struct<T: ?Sized + Serialize>(
            self,
            _name: &'static str,
            value: &T,
        ) -> Result<(), Self::Error> {
            value.serialize(self)
        }

        fn serialize_newtype_variant<T: ?Sized + Serialize>(
            self,
            _name: &'static str,
            _index: u32,
            _variant: &'static str,
            _value: &T,
        ) -> Result<(), Self::Error> {
            Err(unsupported())
        }

        fn serialize_seq(self, _len: Option<usize>) -> Result<Self::SerializeSeq, Self::Error> {
            self.push("[");
            Ok(TraceSeq {
                trace: self,
                first: true,
            })
        }

        fn serialize_tuple(self, _len: usize) -> Result<Self::SerializeTuple, Self::Error> {
            Err(unsupported())
        }

        fn serialize_tuple_struct(
            self,
            _name: &'static str,
            _len: usize,
        ) -> Result<Self::SerializeTupleStruct, Self::Error> {
            Err(unsupported())
        }

        fn serialize_tuple_variant(
            self,
            _name: &'static str,
            _index: u32,
            _variant: &'static str,
            _len: usize,
        ) -> Result<Self::SerializeTupleVariant, Self::Error> {
            Err(unsupported())
        }

        fn serialize_map(self, _len: Option<usize>) -> Result<Self::SerializeMap, Self::Error> {
            self.push("{");
            Ok(TraceMap {
                trace: self,
                first: true,
            })
        }

        fn serialize_struct(
            self,
            _name: &'static str,
            _len: usize,
        ) -> Result<Self::SerializeStruct, Self::Error> {
            self.push("{");
            Ok(TraceStruct {
                trace: self,
                first: true,
            })
        }

        fn serialize_struct_variant(
            self,
            _name: &'static str,
            _index: u32,
            _variant: &'static str,
            _len: usize,
        ) -> Result<Self::SerializeStructVariant, Self::Error> {
            Err(unsupported())
        }
    }
}
