package store

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"strings"
)

// Recovery code primitives (task 02 SR-R1 to SR-R3; plan 02 Chunk 9; ADR 0002
// section 3.8). These functions are pure: they touch no database and read
// randomness only from the reader they are given. Chunk 10 passes the production
// source. Nothing here logs, reads the environment, or returns a stored form other
// than the hash.

// recoveryAlphabet is the Crockford Base32 alphabet (SR-R1): digits and letters
// without I, L, O and U. The symbol for a byte is the entry at the byte's low
// five bits.
const recoveryAlphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

// recoveryCodeLen is the length of a recovery code in characters (SR-R1).
const recoveryCodeLen = 6

// generateRecoveryCode reads exactly recoveryCodeLen bytes from r and maps the
// low five bits of each byte to one alphabet symbol. A byte has 256 values and
// 256 is a multiple of 32, so each symbol is produced by exactly 8 byte values
// and the mapping has no modulo bias. A short read from r is continued by
// io.ReadFull. If r ends early or fails, the error is returned wrapped and no
// code is returned.
func generateRecoveryCode(r io.Reader) (string, error) {
	var raw [recoveryCodeLen]byte
	if _, err := io.ReadFull(r, raw[:]); err != nil {
		return "", fmt.Errorf("generate recovery code: %w", err)
	}
	var code [recoveryCodeLen]byte
	for i, b := range raw {
		code[i] = recoveryAlphabet[b&0x1f]
	}
	return string(code[:]), nil
}

// canonicalRecoveryCode applies the entry rules of SR-R2 to text typed by a
// player. It returns the canonical code and true, or "" and false when the entry
// is not a code. Lower-case ASCII letters are upper-cased, O is read as 0, and I
// and L are read as 1. A byte that is not in the alphabet after that step, or an
// entry whose length is not six bytes, is rejected. Nothing else is normalized:
// no trimming, no separators, no Unicode folding.
func canonicalRecoveryCode(entered string) (string, bool) {
	if len(entered) != recoveryCodeLen {
		return "", false
	}
	var code [recoveryCodeLen]byte
	for i := 0; i < recoveryCodeLen; i++ {
		c := entered[i]
		if 'a' <= c && c <= 'z' {
			c -= 'a' - 'A'
		}
		switch c {
		case 'O':
			c = '0'
		case 'I', 'L':
			c = '1'
		}
		if strings.IndexByte(recoveryAlphabet, c) < 0 {
			return "", false
		}
		code[i] = c
	}
	return string(code[:]), true
}

// recoveryCodeHash returns the stored form of a canonical recovery code (SR-R3):
// the lower-case hexadecimal SHA-256 of the code's bytes. It is unkeyed, with no
// salt and no secret, as the owner accepted (L-06). A keyed hash would be a
// Level 2 decision and is not made here.
func recoveryCodeHash(canonical string) string {
	sum := sha256.Sum256([]byte(canonical))
	return hex.EncodeToString(sum[:])
}
