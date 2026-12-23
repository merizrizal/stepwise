package limit

import "net/netip"

// ClientKey returns the rate-limit key for a peer address in the form that
// http.Request.RemoteAddr carries ("host:port", with IPv6 hosts in brackets).
// An IPv4 peer is keyed by its whole address. An IPv4-mapped IPv6 peer is
// unmapped first, so it shares the key of the plain IPv4 address. Any other
// IPv6 peer is keyed by its /64 prefix, with any zone dropped, so one network
// host shares one key. ok is false when remoteAddr does not parse; the caller
// then treats that peer under one fixed key.
//
// The key comes from the peer address only. No forwarded header is read.
func ClientKey(remoteAddr string) (key string, ok bool) {
	ap, err := netip.ParseAddrPort(remoteAddr)
	if err != nil {
		return "", false
	}
	addr := ap.Addr().Unmap()
	if addr.Is4() {
		return addr.String(), true
	}
	prefix, err := addr.WithZone("").Prefix(64)
	if err != nil {
		return "", false
	}
	return prefix.String(), true
}
