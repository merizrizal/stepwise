package applog

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
)

// TagLength is the number of lowercase hex characters kept from the digest.
// ADR 0003 §3.5 allows 8 to 16; 12 characters carry 48 bits.
const TagLength = 12

// tagDomain separates this derivation from any other hash of the same bytes.
// The hashed input is these 19 bytes, one zero byte, then the 16 decoded
// bytes of the player ID.
const tagDomain = "stepwise-log-tag-v1"

// playerIDLength is the length of a player ID in hex characters (128 bits).
const playerIDLength = 32

// ErrInvalidPlayerID is returned for any input that is not exactly 32
// lowercase hex characters. Its text never repeats the input.
var ErrInvalidPlayerID = errors.New("applog: invalid player id")

// Tag returns the log tag of a player ID: the first TagLength lowercase hex
// characters of the SHA-256 digest of tagDomain, one zero byte, and the 16
// decoded bytes of the ID. The derivation is unkeyed and applies to the
// 128-bit ID only (ADR 0003 §3.5; HR-G4, HR-G5). Any other input returns
// ErrInvalidPlayerID and an empty tag, and is not hashed.
func Tag(id string) (string, error) {
	sum, err := digest(id, sha256.Sum256)
	if err != nil {
		return "", err
	}
	return hex.EncodeToString(sum[:])[:TagLength], nil
}

// digest returns the full digest of a validated player ID by hash, which is
// SHA-256. It is the only function in the package that hashes. An ID that is not
// valid is refused before hash is called.
func digest(id string, hash func([]byte) [sha256.Size]byte) ([sha256.Size]byte, error) {
	var sum [sha256.Size]byte
	if len(id) != playerIDLength || !isLowerHex(id) {
		return sum, ErrInvalidPlayerID
	}
	raw, err := hex.DecodeString(id)
	if err != nil {
		return sum, ErrInvalidPlayerID
	}
	input := make([]byte, 0, len(tagDomain)+1+len(raw))
	input = append(input, tagDomain...)
	input = append(input, 0)
	input = append(input, raw...)
	return hash(input), nil
}

// isLowerHex reports whether every byte of s is 0-9 or a-f. It runs before
// decoding because hex.DecodeString also accepts A-F.
func isLowerHex(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return false
		}
	}
	return true
}
