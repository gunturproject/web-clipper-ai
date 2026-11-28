use axum::{
    extract::{ConnectInfo, State},
    http::{Request, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
};
use std::net::{IpAddr, SocketAddr};

use crate::AppState;

fn parse_ip(s: &str) -> Option<IpAddr> {
    s.trim().trim_matches('"').parse::<IpAddr>().ok()
}

fn is_private_or_local(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_private() || v4.is_loopback() || v4.is_link_local() || v4.is_unspecified() || v4.is_multicast() ||
            v4.octets()[0] == 100 && (64..=127).contains(&v4.octets()[1]) // CGNAT
        }
        IpAddr::V6(v6) => v6.is_loopback() || v6.is_unspecified() || v6.is_multicast() || v6.is_unique_local() || v6.is_unicast_link_local(),
    }
}

fn has_proxy_headers(req: &Request<axum::body::Body>) -> bool {
    const H: &[&str] = &[
        "via", "forwarded", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto",
        "x-real-ip", "true-client-ip", "cf-connecting-ip", "x-client-ip", "x-cluster-client-ip",
        "forwarded-for", "x-proxy-id", "proxy-connection",
    ];
    H.iter().any(|h| req.headers().contains_key(*h))
}

fn first_xff(req: &Request<axum::body::Body>) -> Option<IpAddr> {
    let raw = req.headers().get("x-forwarded-for")?.to_str().ok()?;
    // Take left-most; if multiple commas and not trusted proxy chain, suspicious.
    raw.split(',').next().and_then(parse_ip)
}

pub async fn anti_spoof_proxy(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    req: Request<axum::body::Body>,
    next: Next,
) -> Response {
    let peer_ip = peer.ip();
    let trusted_peer = state.cfg.trusted_proxies.iter().any(|p| *p == peer_ip);

    // If not from trusted proxy, forwarded/proxy headers are spoof attempts.
    if !trusted_peer && has_proxy_headers(&req) {
        if state.cfg.block_proxy_headers {
            return (StatusCode::FORBIDDEN, "proxy/spoofed headers blocked").into_response();
        }
    }

    // If from trusted proxy, require sane XFF and use it for checks.
    let client_ip = if trusted_peer {
        match first_xff(&req) {
            Some(ip) => ip,
            None => peer_ip,
        }
    } else {
        peer_ip
    };

    // Block obviously invalid/spoofed local/private sources on public edge.
    if state.cfg.block_private_client_ips && is_private_or_local(client_ip) && !trusted_peer {
        return (StatusCode::FORBIDDEN, "invalid client ip").into_response();
    }

    // Optional strict mode: block any request claiming proxy/via when not trusted.
    if state.cfg.block_proxy_headers && !trusted_peer {
        let via = req.headers().get("via").and_then(|v| v.to_str().ok()).unwrap_or("");
        if !via.is_empty() {
            return (StatusCode::FORBIDDEN, "proxy blocked").into_response();
        }
    }

    next.run(req).await
}
