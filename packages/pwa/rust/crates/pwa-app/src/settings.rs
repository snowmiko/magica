// //! Settings and built-in resources (Settings / small JSON parser / logo data URI).
// This file was split out of main.rs (pure move); shared types/constants/static state remain at the crate root.
use crate::*;

pub(crate) fn settings() -> &'static Settings {
    static VALUE: std::sync::OnceLock<Settings> = std::sync::OnceLock::new();
    VALUE.get_or_init(load_settings)
}

pub(crate) fn settings_path() -> Option<std::path::PathBuf> {
    let home = std::env::var("USERPROFILE").ok()?;
    Some(
        std::path::PathBuf::from(home)
            .join(".dsh")
            .join("storages")
            .join("dsh-pwa")
            .join("settings.json"),
    )
}

/// Find the start of the value after `"key":` in JSON text (keys are case-insensitive).
pub(crate) fn json_value_start(text: &str, keys: &[&str]) -> Option<usize> {
    let lower = text.to_ascii_lowercase();
    for key in keys {
        let needle = format!("\"{}\"", key.to_ascii_lowercase());
        let mut from = 0;
        while let Some(pos) = lower[from..].find(&needle) {
            let after = from + pos + needle.len();
            let trimmed = text[after..].trim_start();
            if let Some(after_colon) = trimmed.strip_prefix(':') {
                let value = after_colon.trim_start();
                return Some(text.len() - value.len());
            }
            from = after;
        }
    }
    None
}

pub(crate) fn json_number(text: &str, keys: &[&str]) -> Option<f64> {
    let at = json_value_start(text, keys)?;
    let rest = &text[at..];
    let end = rest
        .find(|c: char| !(c.is_ascii_digit() || c == '.' || c == '-'))
        .unwrap_or(rest.len());
    rest[..end].parse::<f64>().ok()
}

pub(crate) fn json_text(text: &str, keys: &[&str]) -> Option<String> {
    let at = json_value_start(text, keys)?;
    let rest = text[at..].strip_prefix('"')?;
    let mut out = String::new();
    let mut chars = rest.chars();
    while let Some(c) = chars.next() {
        match c {
            '"' => return Some(out),
            '\\' => match chars.next() {
                Some('n') => out.push('\n'),
                Some('t') => out.push('\t'),
                Some('r') => out.push('\r'),
                Some(other) => out.push(other),
                None => break,
            },
            other => out.push(other),
        }
    }
    None
}

/// Extract the object text (including braces) of `"key": { ... }`.
pub(crate) fn json_object<'a>(text: &'a str, keys: &[&str]) -> Option<&'a str> {
    let at = json_value_start(text, keys)?;
    let src = &text[at..];
    if !src.starts_with('{') {
        return None;
    }
    let mut depth = 0i32;
    let mut in_string = false;
    let mut escaped = false;
    for (i, c) in src.char_indices() {
        if in_string {
            if escaped {
                escaped = false;
            } else if c == '\\' {
                escaped = true;
            } else if c == '"' {
                in_string = false;
            }
            continue;
        }
        match c {
            '"' => in_string = true,
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    return Some(&src[..i + 1]);
                }
            }
            _ => {}
        }
    }
    None
}

pub(crate) fn load_settings() -> Settings {
    let mut settings = Settings {
        bar_height: BAR_HEIGHT,
        port: DSH_PORT,
        logo_light: None,
        logo_dark: None,
        launch_command: None,
        github_url: GITHUB_URL.to_string(),
    };
    let Some(path) = settings_path() else {
        return settings;
    };
    let Ok(text) = std::fs::read_to_string(&path) else {
        return settings;
    };
    if let Some(v) = json_number(&text, &["port", "dshPort", "dsh_port"]) {
        if (1.0..=65535.0).contains(&v) {
            settings.port = v as u16;
        } else {
            log(&format!("端口 {v} 无效，用默认 {DSH_PORT}"));
        }
    }
    if let Some(v) = json_number(&text, &["barHeight", "bar_height"]) {
        if (21.0..=64.0).contains(&v) {
            settings.bar_height = v;
        } else {
            log(&format!("标题栏高度 {v} 超出范围 [21, 64]，用默认 {BAR_HEIGHT}"));
        }
    }
    // logo: a string = one image shared by light/dark; object { "light": ..., "dark": ... } =
    // separate image per theme.
    if let Some(obj) = json_object(&text, &["logo"]) {
        let clean = |v: Option<String>| {
            v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
        };
        settings.logo_light = clean(json_text(obj, &["light"]));
        settings.logo_dark = clean(json_text(obj, &["dark"]));
    } else if let Some(single) = json_text(&text, &["logo"])
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        settings.logo_light = Some(single.clone());
        settings.logo_dark = Some(single);
    }
    settings.launch_command =
        json_text(&text, &["launchCommand", "launch_command", "command", "startupCommand"])
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
    if let Some(value) = json_text(&text, &["githubUrl", "github_url"])
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        if is_http_url(&value) {
            settings.github_url = value;
        } else {
            log(&format!("GitHub 链接无效：{value}，用默认 {GITHUB_URL}"));
        }
    }
    // Port: port / dshPort in settings; if absent, take --port from launchCommand.
    if json_value_start(&text, &["port", "dshPort", "dsh_port"]).is_none() {
        if let Some(cmd) = &settings.launch_command {
            if let Some(pos) = cmd.find("--port") {
                let rest = cmd[pos + 6..].trim_start();
                let end = rest
                    .find(|c: char| !c.is_ascii_digit())
                    .unwrap_or(rest.len());
                if let Ok(v) = rest[..end].parse::<u16>() {
                    if v > 0 {
                        settings.port = v;
                    }
                }
            }
        }
    }
    log(&format!(
        "配置：{}（barHeight={} port={} logoLight={:?} logoDark={:?} launchCommand={:?} githubUrl={:?}）",
        path.display(),
        settings.bar_height,
        settings.port,
        settings.logo_light,
        settings.logo_dark,
        settings.launch_command,
        settings.github_url
    ));
    settings
}

pub(crate) fn bar_height() -> f64 {
    settings().bar_height
}

/// dsh web port (configurable, default 3080).
pub(crate) fn dsh_port() -> u16 {
    settings().port
}

/// Repository link opened by the title bar/menu/native menu.
pub(crate) fn github_url() -> String {
    settings().github_url.clone()
}

/// Flat settings shape consumed by the shell's own `/settings` page.
pub(crate) fn settings_json() -> String {
    let settings = load_settings();
    let empty = String::new();
    let logo_light = settings.logo_light.as_deref().unwrap_or(&empty);
    let logo_dark = settings.logo_dark.as_deref().unwrap_or(&empty);
    let launch_command = settings.launch_command.as_deref().unwrap_or(&empty);
    format!(
        "{{\"barHeight\":{},\"port\":{},\"logoLight\":{},\"logoDark\":{},\"launchCommand\":{},\"githubUrl\":{}}}",
        settings.bar_height,
        settings.port,
        json_string(logo_light),
        json_string(logo_dark),
        json_string(launch_command),
        json_string(&settings.github_url),
    )
}

/// Save the flat settings shape posted by the shell's `/settings.json` endpoint.
pub(crate) fn save_settings_json(body: &str) -> Result<(), String> {
    let bar_height = json_number(body, &["barHeight", "bar_height"])
        .ok_or_else(|| "标题栏高度必须填写".to_string())?;
    if !(21.0..=64.0).contains(&bar_height) {
        return Err("标题栏高度必须在 21 到 64 之间".to_string());
    }
    let port_value = json_number(body, &["port"])
        .ok_or_else(|| "端口必须填写".to_string())?;
    if !(1.0..=65535.0).contains(&port_value) || port_value.fract() != 0.0 {
        return Err("端口必须是 1 到 65535 之间的整数".to_string());
    }
    let port = port_value as u16;
    let logo_light = clean_text(json_text(body, &["logoLight"]));
    let logo_dark = clean_text(json_text(body, &["logoDark"]));
    let launch_command = clean_text(json_text(body, &["launchCommand"]));
    let github_url = clean_text(json_text(body, &["githubUrl"]))
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| GITHUB_URL.to_string());
    if !is_http_url(&github_url) {
        return Err("GitHub 链接必须以 http:// 或 https:// 开头".to_string());
    }
    let settings = Settings {
        bar_height,
        port,
        logo_light,
        logo_dark,
        launch_command,
        github_url,
    };
    write_settings(&settings)
}

fn clean_text(value: Option<String>) -> Option<String> {
    value.map(|text| text.trim().to_string()).filter(|text| !text.is_empty())
}

fn is_http_url(value: &str) -> bool {
    let lower = value.trim().to_ascii_lowercase();
    lower.starts_with("https://") || lower.starts_with("http://")
}

fn write_settings(settings: &Settings) -> Result<(), String> {
    let Some(path) = settings_path() else {
        return Err("无法确定 settings.json 的路径".to_string());
    };
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| format!("创建设置目录失败：{error}"))?;
    }
    let mut entries: Vec<String> = vec![
        format!("  \"barHeight\": {}", settings.bar_height),
        format!("  \"port\": {}", settings.port),
    ];
    if settings.logo_light.is_some() || settings.logo_dark.is_some() {
        let mut logo = Vec::new();
        if let Some(light) = &settings.logo_light {
            logo.push(format!("\"light\": {}", json_string(light)));
        }
        if let Some(dark) = &settings.logo_dark {
            logo.push(format!("\"dark\": {}", json_string(dark)));
        }
        entries.push(format!("  \"logo\": {{ {} }}", logo.join(", ")));
    }
    if let Some(command) = &settings.launch_command {
        entries.push(format!("  \"launchCommand\": {}", json_string(command)));
    }
    entries.push(format!("  \"githubUrl\": {}", json_string(&settings.github_url)));
    let text = format!("{{\n{}\n}}\n", entries.join(",\n"));
    let temporary = path.with_extension("json.tmp");
    std::fs::write(&temporary, text).map_err(|error| format!("写入设置失败：{error}"))?;
    std::fs::rename(&temporary, &path).map_err(|error| format!("保存设置失败：{error}"))?;
    log(&format!(
        "设置已保存：{}（barHeight={} port={} logoLight={:?} logoDark={:?} launchCommand={:?} githubUrl={:?}）",
        path.display(),
        settings.bar_height,
        settings.port,
        settings.logo_light,
        settings.logo_dark,
        settings.launch_command,
        settings.github_url
    ));
    Ok(())
}

/// Turn an SVG into a CSS-safe data URI (percent-encoding, no base64 dependency).
pub(crate) fn svg_data_uri(svg: &str) -> String {
    let mut out = String::with_capacity(svg.len() + 64);
    out.push_str("data:image/svg+xml;utf8,");
    for ch in svg.chars() {
        match ch {
            '<' => out.push_str("%3C"),
            '>' => out.push_str("%3E"),
            '#' => out.push_str("%23"),
            '"' => out.push_str("%22"),
            '%' => out.push_str("%25"),
            '\n' | '\r' => out.push(' '),
            _ => out.push(ch),
        }
    }
    out
}

/// Binary file → data URI (percent-encoding, no base64 dependency).
pub(crate) fn bytes_data_uri(mime: &str, bytes: &[u8]) -> String {
    let mut out = format!("data:{mime},");
    for &b in bytes {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Read a configured logo image → data URI. Returns None if unreadable (that theme falls
/// back to the built-in whale).
pub(crate) fn read_logo_file(raw: &str) -> Option<String> {
    let raw = raw.trim();
    if raw.is_empty() {
        return None;
    }
    let path = std::path::PathBuf::from(raw);
    let bytes = match std::fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) => {
            log(&format!("logo 读取失败 {}：{error}", path.display()));
            return None;
        }
    };
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let mime = match ext.as_str() {
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "bmp" => "image/bmp",
        _ => "image/png",
    };
    log(&format!(
        "使用配置的 logo：{}（{mime}，{} 字节）",
        path.display(),
        bytes.len()
    ));
    Some(bytes_data_uri(mime, &bytes))
}

/// Resolve the configured logo → (light theme URI, dark theme URI, is custom).
/// Not configured → use the built-in whale SVG for both (mask mode); only one configured →
/// shared by both themes.
pub(crate) fn configured_logo_uris() -> (String, String, bool) {
    let builtin = svg_data_uri(WHALE_SVG);
    let light = settings().logo_light.as_deref().and_then(read_logo_file);
    let dark = settings().logo_dark.as_deref().and_then(read_logo_file);
    match (light, dark) {
        (None, None) => (builtin.clone(), builtin, false),
        (Some(l), None) => (l.clone(), l, true),
        (None, Some(d)) => (d.clone(), d, true),
        (Some(l), Some(d)) => (l, d, true),
    }
}
