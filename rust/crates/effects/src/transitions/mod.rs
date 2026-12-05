mod pipeline;
mod presets;
pub mod reference;
#[cfg(test)]
mod tests;

pub use pipeline::{TransitionError, TransitionPipeline};
pub use presets::{ParamInfo, ParamKind, TRANSITION_PRESETS, TransitionPresetInfo};

pub const TRANSITION_PRELUDE: &str = include_str!("../shaders/transitions/prelude.wgsl");

/// Prefixes a transition body (helpers plus `fn transition`) with the shared prelude.
pub fn assemble_shader(body: &str) -> String {
    let mut shader = String::with_capacity(TRANSITION_PRELUDE.len() + 1 + body.len());
    shader.push_str(TRANSITION_PRELUDE);
    shader.push('\n');
    shader.push_str(body);
    shader
}
