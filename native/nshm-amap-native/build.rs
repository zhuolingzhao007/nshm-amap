use std::{env, path::PathBuf, process::Command};

/// The crate's own directory, including when NSH retargets the manifest.
fn crate_dir() -> PathBuf {
    let manifest = env::var("CARGO_MANIFEST_DIR").unwrap();
    match std::fs::read_to_string(format!("{manifest}/nsh-source-dir")) {
        Ok(dir) => {
            println!("cargo:rerun-if-changed=nsh-source-dir");
            PathBuf::from(dir.trim())
        }
        Err(_) => PathBuf::from(manifest),
    }
}

fn main() {
    let root = crate_dir();
    println!("cargo:rerun-if-changed={}", root.join("ios/NshmAmap.m").display());
    println!("cargo:rerun-if-changed={}", root.join("ios/NshmAmap.h").display());

    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if target_os == "android" {
        let aar = root.join("android/libs/amap-3dmap-11.3.100.aar");
        if !aar.exists() {
            panic!(
                "missing {}; run ./scripts/fetch-sdks.sh from the nshm-amap directory first",
                aar.display()
            );
        }
        println!("cargo:rerun-if-changed={}", aar.display());
        return;
    }
    if target_os != "ios" {
        return;
    }

    let vendor = root.join("vendor/ios");
    let map = vendor.join("MAMapKit.framework/MAMapKit");
    let foundation = vendor.join("AMapFoundationKit.framework/AMapFoundationKit");
    for binary in [&map, &foundation] {
        if !binary.exists() {
            panic!(
                "missing {}; run ./scripts/fetch-sdks.sh from the nshm-amap directory first",
                binary.display()
            );
        }
        println!("cargo:rerun-if-changed={}", binary.display());
    }

    if env::var("CARGO_CFG_TARGET_ABI").as_deref() == Ok("sim")
        && env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("aarch64")
    {
        println!(
            "cargo:warning=AMap iOS 11.3.300 ships only an arm64 device slice; the current official SDK has no iOS Simulator slice. Use an iOS device or a JS backend."
        );
    }

    cc::Build::new()
        .file(root.join("ios/NshmAmap.m"))
        .include(root.join("ios"))
        .flag("-fobjc-arc")
        .flag("-Wno-nullability-completeness")
        .flag(format!("-F{}", vendor.display()))
        .compile("nshm_amap_ios");

    println!("cargo:rustc-link-search=framework={}", vendor.display());
    for framework in [
        "MAMapKit",
        "AMapFoundationKit",
        "QuartzCore",
        "CoreLocation",
        "SystemConfiguration",
        "CoreTelephony",
        "Security",
        "OpenGLES",
        "CoreText",
        "CoreGraphics",
        "GLKit",
        "Metal",
        "CFNetwork",
    ] {
        println!("cargo:rustc-link-lib=framework={framework}");
    }
    println!("cargo:rustc-link-lib=z");
    println!("cargo:rustc-link-lib=c++");

    // AMap's object files call Clang's platform-availability helper. NSH links
    // with -nodefaultlibs, so add the matching compiler-rt explicitly.
    let abi = env::var("CARGO_CFG_TARGET_ABI").unwrap_or_default();
    let rt = match abi.as_str() {
        "sim" => "iossim",
        "macabi" => "ios-macabi",
        _ => "ios",
    };
    let resource_dir = Command::new("xcrun")
        .args(["clang", "-print-resource-dir"])
        .output()
        .ok()
        .filter(|output| output.status.success())
        .and_then(|output| String::from_utf8(output.stdout).ok())
        .map(|dir| PathBuf::from(dir.trim()))
        .unwrap_or_else(|| panic!("xcrun clang -print-resource-dir failed"));
    let compiler_rt = resource_dir.join("lib/darwin").join(format!("libclang_rt.{rt}.a"));
    if !compiler_rt.exists() {
        panic!("missing Clang runtime {}", compiler_rt.display());
    }
    println!("cargo:rerun-if-changed={}", compiler_rt.display());

    // Xcode ships compiler-rt as a fat archive; rustc cannot read that format.
    let arch = match env::var("CARGO_CFG_TARGET_ARCH").as_deref() {
        Ok("aarch64") => "arm64",
        Ok("x86_64") => "x86_64",
        Ok("arm") => "armv7",
        other => panic!("unsupported iOS architecture for compiler-rt: {other:?}"),
    };
    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR"));
    let thin = out_dir.join(format!("libclang_rt.{rt}.a"));
    let status = Command::new("lipo")
        .args(["-thin", arch])
        .arg(&compiler_rt)
        .arg("-output")
        .arg(&thin)
        .status()
        .expect("run lipo for compiler-rt");
    if !status.success() {
        panic!("lipo could not extract {arch} from {}", compiler_rt.display());
    }
    println!("cargo:rustc-link-search=native={}", out_dir.display());
    println!("cargo:rustc-link-lib=static=clang_rt.{rt}");
}
