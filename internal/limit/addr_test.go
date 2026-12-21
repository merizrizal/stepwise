package limit

import (
	"strings"
	"testing"
)

// mustClientKey returns the key for remoteAddr and fails the test when
// remoteAddr does not parse.
func mustClientKey(t *testing.T, remoteAddr string) string {
	t.Helper()
	key, ok := ClientKey(remoteAddr)
	if !ok {
		t.Fatalf("ClientKey(%q) reported unparsable, want a key", remoteAddr)
	}
	return key
}

// TestClientKeyIPv6SameSixtyFourPrefixOneKey: two IPv6 addresses inside one
// /64 give one key.
func TestClientKeyIPv6SameSixtyFourPrefixOneKey(t *testing.T) {
	a := mustClientKey(t, "[2001:db8:1:2:3:4:5:6]:9")
	b := mustClientKey(t, "[2001:db8:1:2:aaaa:bbbb:cccc:dddd]:443")
	if a != "2001:db8:1:2::/64" {
		t.Fatalf("key = %q, want %q", a, "2001:db8:1:2::/64")
	}
	if a != b {
		t.Fatalf("keys %q and %q differ, want one key for one /64", a, b)
	}
}

// TestClientKeyIPv6DifferentSixtyFourPrefixesDiffer: addresses in different
// /64 prefixes give different keys.
func TestClientKeyIPv6DifferentSixtyFourPrefixesDiffer(t *testing.T) {
	a := mustClientKey(t, "[2001:db8:1:2::1]:9")
	b := mustClientKey(t, "[2001:db8:1:3::1]:9")
	if a == b {
		t.Fatalf("keys %q and %q are equal, want different /64 prefixes to differ", a, b)
	}
	if b != "2001:db8:1:3::/64" {
		t.Fatalf("key = %q, want %q", b, "2001:db8:1:3::/64")
	}
}

// TestClientKeyIPv4DistinctAddressesNeverShare: two distinct IPv4 addresses
// never share a key, including addresses where one text is a prefix of the
// other.
func TestClientKeyIPv4DistinctAddressesNeverShare(t *testing.T) {
	cases := []struct {
		name string
		a, b string
		want [2]string
	}{
		{name: "adjacent", a: "192.0.2.1:1234", b: "192.0.2.2:1234", want: [2]string{"192.0.2.1", "192.0.2.2"}},
		{name: "text prefix", a: "192.0.2.1:1", b: "192.0.2.10:1", want: [2]string{"192.0.2.1", "192.0.2.10"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			ka := mustClientKey(t, c.a)
			kb := mustClientKey(t, c.b)
			if ka != c.want[0] || kb != c.want[1] {
				t.Fatalf("keys = %q, %q; want %q, %q", ka, kb, c.want[0], c.want[1])
			}
			if ka == kb {
				t.Fatalf("distinct addresses share key %q", ka)
			}
		})
	}
}

// TestClientKeyMappedIPv4SharesPlainIPv4Key: the IPv4-mapped IPv6 form and the
// plain IPv4 form of one address give one key.
func TestClientKeyMappedIPv4SharesPlainIPv4Key(t *testing.T) {
	mapped := mustClientKey(t, "[::ffff:192.0.2.1]:8080")
	plain := mustClientKey(t, "192.0.2.1:8080")
	if mapped != "192.0.2.1" {
		t.Fatalf("mapped key = %q, want %q", mapped, "192.0.2.1")
	}
	if mapped != plain {
		t.Fatalf("mapped key %q != plain key %q, want one key", mapped, plain)
	}
}

// TestClientKeyZoneIsCleared: a zone-bearing IPv6 address keys as its /64
// with no zone, so it shares the key of the same address without a zone.
func TestClientKeyZoneIsCleared(t *testing.T) {
	withZone := mustClientKey(t, "[fe80::1%eth0]:80")
	otherZone := mustClientKey(t, "[fe80::2%eth1]:80")
	noZone := mustClientKey(t, "[fe80::1]:80")
	if withZone != "fe80::/64" {
		t.Fatalf("zone key = %q, want %q", withZone, "fe80::/64")
	}
	if strings.Contains(withZone, "%") {
		t.Fatalf("zone key %q still carries a zone", withZone)
	}
	if withZone != otherZone || withZone != noZone {
		t.Fatalf("keys %q, %q, %q differ, want one key for one /64", withZone, otherZone, noZone)
	}
}

// TestClientKeyBracketedIPv6WithPortParses: a bracketed IPv6 address with a
// port parses to its /64 key.
func TestClientKeyBracketedIPv6WithPortParses(t *testing.T) {
	key, ok := ClientKey("[2001:db8::5]:65535")
	if !ok {
		t.Fatal("ClientKey reported unparsable for a valid bracketed IPv6 with port")
	}
	if key != "2001:db8::/64" {
		t.Fatalf("key = %q, want %q", key, "2001:db8::/64")
	}
}

// TestClientKeyUnparsableReported: input that is not host:port with a valid
// address and port returns the empty key and ok false.
func TestClientKeyUnparsableReported(t *testing.T) {
	inputs := []string{
		"",
		"192.0.2.1",
		"192.0.2.1:",
		"192.0.2.1:65536",
		"[2001:db8::1]",
		"2001:db8::1:80",
		"[2001:db8::1:80",
		"host:80",
		"[::1]:99999",
		"[]:80",
	}
	for _, in := range inputs {
		key, ok := ClientKey(in)
		if ok || key != "" {
			t.Errorf("ClientKey(%q) = (%q, %v), want (\"\", false)", in, key, ok)
		}
	}
}

// TestClientKeyIPv4AndPrefixNeverCollide: an IPv4 key never contains "/" and
// an IPv6 prefix key always does, so the two forms cannot collide.
func TestClientKeyIPv4AndPrefixNeverCollide(t *testing.T) {
	v4 := mustClientKey(t, "192.0.2.1:1")
	v6 := mustClientKey(t, "[2001:db8::1]:1")
	if strings.Contains(v4, "/") {
		t.Fatalf("IPv4 key %q contains %q", v4, "/")
	}
	if !strings.Contains(v6, "/") {
		t.Fatalf("IPv6 prefix key %q does not contain %q", v6, "/")
	}
	if v4 == v6 {
		t.Fatalf("IPv4 key and IPv6 prefix key collide at %q", v4)
	}
}
