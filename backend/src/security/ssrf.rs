use std::net::{IpAddr, ToSocketAddrs};

use ipnet::IpNet;
use url::Url;

use crate::error::AppError;

fn is_private_ip(ip: IpAddr) -> bool {
    let blocked: &[&str] = &[
        "127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16",
        "100.64.0.0/10", "0.0.0.0/8", "224.0.0.0/4", "240.0.0.0/4", "::1/128", "fc00::/7",
        "fe80::/10", "::/128", "ff00::/8", "::ffff:0:0/96",
    ];
    blocked.iter().filter_map(|c| c.parse::<IpNet>().ok()).any(|n| n.contains(&ip))
}

pub fn validate_public_http_url(raw: &str) -> Result<Url, AppError> {
    let raw = raw.trim();
    if raw.len() > 500 { return Err(AppError::BadRequest("invalid url".into())); }
    let url = Url::parse(raw).map_err(|_| AppError::BadRequest("invalid url".into()))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(AppError::BadRequest("only http/https urls allowed".into()));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(AppError::BadRequest("invalid url".into()));
    }
    let host = url.host_str().ok_or_else(|| AppError::BadRequest("missing host".into()))?;
    let host_l = host.to_ascii_lowercase();
    if host_l == "localhost" || host_l.ends_with(".localhost") || host_l.ends_with(".local") || host_l.ends_with(".internal") || host_l.ends_with(".home.arpa") {
        return Err(AppError::Forbidden("host not allowed".into()));
    }
    let port = url.port_or_known_default().unwrap_or(80);
    if !matches!(port, 80 | 443) {
        return Err(AppError::Forbidden("port not allowed".into()));
    }
    if let Ok(ip) = host.parse::<IpAddr>() {
        if is_private_ip(ip) {
            return Err(AppError::Forbidden("private ip not allowed".into()));
        }
        return Ok(url);
    }

    // Resolve DNS and block private targets (basic SSRF protection).
    let addrs = (host, port)
        .to_socket_addrs()
        .map_err(|_| AppError::BadRequest("unable to resolve host".into()))?;
    let mut saw = false;
    for addr in addrs {
        saw = true;
        if is_private_ip(addr.ip()) {
            return Err(AppError::Forbidden("resolved to private ip".into()));
        }
    }
    if !saw {
        return Err(AppError::BadRequest("host did not resolve".into()));
    }
    Ok(url)
}
