//! Compiles the C++ shim against an OCCT install and links its toolkits.
//!
//! `OCCT_DIR` is the prefix `build-occt.sh` installed into (Unix layout on
//! every OS: `include/opencascade`, `lib`, `bin`).

/// The OCCT toolkits the shim calls into, dependencies after dependents.
const TOOLKITS: &[&str] = &[
    "TKDESTEP",
    "TKDEIGES",
    "TKXSBase",
    "TKV3d",
    "TKService",
    "TKOffset",
    "TKFillet",
    "TKMesh",
    "TKShHealing",
    "TKBO",
    "TKPrim",
    "TKTopAlgo",
    "TKGeomAlgo",
    "TKBRep",
    "TKGeomBase",
    "TKG3d",
    "TKG2d",
    "TKMath",
    "TKernel",
];

fn main() {
    let dir = std::env::var("OCCT_DIR")
        .expect("set OCCT_DIR to an OCCT install made by engine/occt/build-occt.sh");
    let lib = format!("{dir}/lib");
    let geos = std::env::var("GEOS_DIR").unwrap_or_else(|_| {
        std::env::home_dir()
            .expect("set GEOS_DIR to the prefix installed by engine/occt/build-geos.sh")
            .join(".cache/simplecad-geos/3.13.1")
            .to_string_lossy()
            .into_owned()
    });
    let geos_lib = format!("{geos}/lib");

    cxx_build::bridge("src/lib.rs")
        .file("cpp/shim.cpp")
        .file("cpp/step.cpp")
        .file("cpp/mesh_import.cpp")
        .file("cpp/thread.cpp")
        .file("cpp/text.cpp")
        .file("cpp/texture.cpp")
        .file("cpp/clip.cpp")
        .file("cpp/ornament.cpp")
        .file("cpp/outline.cpp")
        .file("cpp/arrange.cpp")
        .file("cpp/arrange_layout.cpp")
        .file("cpp/sketch.cpp")
        .include(format!("{geos}/include"))
        .include("cpp")
        .include(format!("{dir}/include/opencascade"))
        .std("c++17")
        .compile("occt-shim");

    println!("cargo:rustc-link-search=native={lib}");
    println!("cargo:rustc-link-search=native={geos_lib}");
    println!("cargo:rustc-link-lib=dylib=geos_c");
    let installed = std::path::Path::new(&lib);
    for toolkit in TOOLKITS {
        // A toolkit missing here would link a system OCCT of another version, which crashes as it loads.
        assert!(
            [
                format!("lib{toolkit}.so"),
                format!("lib{toolkit}.dylib"),
                format!("{toolkit}.lib")
            ]
            .iter()
            .any(|name| installed.join(name).exists()),
            "{toolkit} is not in {lib}: rebuild OCCT there with engine/occt/build-occt.sh"
        );
        println!("cargo:rustc-link-lib=dylib={toolkit}");
    }
    // Tests and examples in this crate run against the install directly.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        println!("cargo:rustc-link-arg=-Wl,-rpath,{lib}");
        println!("cargo:rustc-link-arg=-Wl,-rpath,{geos_lib}");
    }
    println!("cargo:lib_dir={lib}");
    println!("cargo:geos_lib_dir={geos_lib}");
    println!("cargo:rerun-if-env-changed=OCCT_DIR");
    println!("cargo:rerun-if-env-changed=GEOS_DIR");
    println!("cargo:rerun-if-changed=cpp/shim.cpp");
    println!("cargo:rerun-if-changed=cpp/step.cpp");
    println!("cargo:rerun-if-changed=cpp/mesh_import.cpp");
    println!("cargo:rerun-if-changed=cpp/thread.cpp");
    println!("cargo:rerun-if-changed=cpp/text.cpp");
    println!("cargo:rerun-if-changed=cpp/texture.cpp");
    println!("cargo:rerun-if-changed=cpp/clip.cpp");
    println!("cargo:rerun-if-changed=cpp/ornament.cpp");
    println!("cargo:rerun-if-changed=cpp/outline.cpp");
    println!("cargo:rerun-if-changed=cpp/arrange.cpp");
    println!("cargo:rerun-if-changed=cpp/arrange_layout.cpp");
    println!("cargo:rerun-if-changed=cpp/arrange_layout.hpp");
    println!("cargo:rerun-if-changed=cpp/sketch.cpp");
    println!("cargo:rerun-if-changed=cpp/texture_layout.hpp");
    println!("cargo:rerun-if-changed=cpp/shim.hpp");
}
