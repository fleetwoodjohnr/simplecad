//! SimpleCAD's core, being ported from the Python app's `legacy-python:simplecad/core`.

mod advanced;
pub mod align;
pub mod calibration;
mod clip;
pub mod connect;
mod construction;
pub mod document;
pub mod evaluate;
pub mod export;
pub mod graph;
mod hinge;
pub mod iges;
pub mod measure;
pub mod mesh_import;
pub mod params;
mod profiles;
pub mod project;
pub mod pyjson;
pub mod rebuild;
mod section_replace;
pub mod signatures;
pub mod sketch;
mod text;
mod texture;
mod thread;
mod vector;
mod vent;
