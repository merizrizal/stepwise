package store

import (
	"bytes"
	"encoding/hex"
	"errors"
	"io"
	"strings"
	"testing"
)

// Recovery code tests (task 02 SR-R1 to SR-R3 and the format part of V-5; plan 02
// Chunk 9; ADR 0002 section 3.8). Every test here is pure: no database, no
// logging, and no randomness package. The random source is a byte slice the test
// controls.

// oneByteReader returns at most one byte per Read call, to exercise short reads.
type oneByteReader struct {
	r io.Reader
}

func (o oneByteReader) Read(p []byte) (int, error) {
	if len(p) > 1 {
		p = p[:1]
	}
	return o.r.Read(p)
}

// failingReader serves its data and then returns err instead of EOF.
type failingReader struct {
	data []byte
	err  error
}

func (f *failingReader) Read(p []byte) (int, error) {
	if len(f.data) == 0 {
		return 0, f.err
	}
	n := copy(p, f.data)
	f.data = f.data[n:]
	return n, nil
}

// TestRecoveryAlphabetIsCrockfordBase32 checks SR-R1: 32 distinct symbols, digits
// and letters, with I, L, O and U excluded, and a six-character code length.
func TestRecoveryAlphabetIsCrockfordBase32(t *testing.T) {
	if n := len(recoveryAlphabet); n != 32 {
		t.Fatalf("alphabet has %d symbols; want 32", n)
	}
	seen := make(map[byte]bool, 32)
	for i := 0; i < len(recoveryAlphabet); i++ {
		c := recoveryAlphabet[i]
		if seen[c] {
			t.Fatalf("alphabet repeats %q", c)
		}
		seen[c] = true
	}
	for _, c := range []byte("ILOU") {
		if strings.IndexByte(recoveryAlphabet, c) >= 0 {
			t.Errorf("alphabet contains %q; Crockford excludes I, L, O and U", c)
		}
	}
	if recoveryCodeLen != 6 {
		t.Errorf("recoveryCodeLen = %d; want 6", recoveryCodeLen)
	}
}

// TestRecoveryCodeWalksWholeAlphabet feeds every byte value 0 to 255 once. Each
// value is the source for one code, and its six bytes are all that value, so the
// code must be six copies of alphabet[b & 0x1f]. Over the 256 values each symbol
// must be the first character exactly 8 times (uniform mapping, no modulo bias).
func TestRecoveryCodeWalksWholeAlphabet(t *testing.T) {
	counts := make(map[byte]int, 32)
	for b := 0; b < 256; b++ {
		v := byte(b)
		src := []byte{v, v, v, v, v, v}
		code, err := generateRecoveryCode(bytes.NewReader(src))
		if err != nil {
			t.Fatalf("byte %d: generateRecoveryCode: %v", b, err)
		}
		want := strings.Repeat(string(recoveryAlphabet[v&0x1f]), recoveryCodeLen)
		if code != want {
			t.Fatalf("byte %d: code %q; want %q", b, code, want)
		}
		counts[code[0]]++
	}
	for i := 0; i < len(recoveryAlphabet); i++ {
		c := recoveryAlphabet[i]
		if counts[c] != 8 {
			t.Errorf("symbol %q produced %d times over the 256 byte values; want 8", c, counts[c])
		}
	}
}

// TestRecoveryCodeSequentialSourceIsUniform reads 32 codes in sequence from a
// 192-byte source holding the values 0 to 191. The reader is then exhausted. Each
// character is checked against its source byte, and each symbol must occur exactly
// 6 times (192 characters over 32 symbols).
func TestRecoveryCodeSequentialSourceIsUniform(t *testing.T) {
	src := make([]byte, 192)
	for i := range src {
		src[i] = byte(i)
	}
	r := bytes.NewReader(src)
	counts := make(map[byte]int, 32)
	for n := 0; n < 32; n++ {
		code, err := generateRecoveryCode(r)
		if err != nil {
			t.Fatalf("code %d: %v", n, err)
		}
		if len(code) != recoveryCodeLen {
			t.Fatalf("code %d: length %d; want %d", n, len(code), recoveryCodeLen)
		}
		for j := 0; j < recoveryCodeLen; j++ {
			b := src[n*recoveryCodeLen+j]
			if code[j] != recoveryAlphabet[b&0x1f] {
				t.Fatalf("code %d character %d: %q; want %q from byte %d", n, j, code[j], recoveryAlphabet[b&0x1f], b)
			}
			counts[code[j]]++
		}
	}
	for i := 0; i < len(recoveryAlphabet); i++ {
		c := recoveryAlphabet[i]
		if counts[c] != 6 {
			t.Errorf("symbol %q produced %d times; want 6", c, counts[c])
		}
	}
	if _, err := generateRecoveryCode(r); !errors.Is(err, io.EOF) {
		t.Errorf("generate on an exhausted source: err = %v; want io.EOF", err)
	}
}

// TestRecoveryCodeSource256BytesEndsWithoutPartialCode uses a 256-byte source that
// holds every byte value once. Six-byte codes take 42 codes (252 bytes); the last
// four bytes cannot form a code, so the call must fail and return no code.
func TestRecoveryCodeSource256BytesEndsWithoutPartialCode(t *testing.T) {
	src := make([]byte, 256)
	for i := range src {
		src[i] = byte(i)
	}
	r := bytes.NewReader(src)
	for n := 0; n < 42; n++ {
		code, err := generateRecoveryCode(r)
		if err != nil {
			t.Fatalf("code %d: %v", n, err)
		}
		for j := 0; j < recoveryCodeLen; j++ {
			b := src[n*recoveryCodeLen+j]
			if code[j] != recoveryAlphabet[b&0x1f] {
				t.Fatalf("code %d character %d: %q; want %q from byte %d", n, j, code[j], recoveryAlphabet[b&0x1f], b)
			}
		}
	}
	code, err := generateRecoveryCode(r)
	if !errors.Is(err, io.ErrUnexpectedEOF) {
		t.Fatalf("four leftover bytes: err = %v; want io.ErrUnexpectedEOF", err)
	}
	if code != "" {
		t.Fatalf("four leftover bytes returned partial code %q", code)
	}
}

// TestRecoveryCodeManyCodesStayInAlphabet generates 1000 codes from a fixed
// deterministic source and checks that every code has length six and that every
// character is in the alphabet.
func TestRecoveryCodeManyCodesStayInAlphabet(t *testing.T) {
	src := make([]byte, 6000)
	for i := range src {
		src[i] = byte((i * 131) ^ (i >> 3))
	}
	r := bytes.NewReader(src)
	for n := 0; n < 1000; n++ {
		code, err := generateRecoveryCode(r)
		if err != nil {
			t.Fatalf("code %d: %v", n, err)
		}
		if len(code) != recoveryCodeLen {
			t.Fatalf("code %d: length %d; want %d", n, len(code), recoveryCodeLen)
		}
		for j := 0; j < len(code); j++ {
			if strings.IndexByte(recoveryAlphabet, code[j]) < 0 {
				t.Fatalf("code %d: character %q is outside the alphabet", n, code[j])
			}
		}
	}
}

// TestRecoveryCodeCanonicalEntry is the SR-R2 canonicalization table. Each row is
// one entry; a rejected entry must return "" and false.
func TestRecoveryCodeCanonicalEntry(t *testing.T) {
	cases := []struct {
		name  string
		entry string
		want  string
		ok    bool
	}{
		{"valid upper-case code is unchanged", "A1B2C3", "A1B2C3", true},
		{"letters X and Z are accepted", "XZ0912", "XZ0912", true},
		{"lower-case is upper-cased", "a1b2c3", "A1B2C3", true},
		{"o reads as zero", "oooooo", "000000", true},
		{"i and l read as one", "ilIL11", "111111", true},
		{"mixed lookalikes", "ilIoo0", "111000", true},
		{"U is rejected", "UABCDE", "", false},
		{"lower-case u is rejected", "uabcde", "", false},
		{"inner space is rejected", "ABC DE", "", false},
		{"leading space is rejected", " ABCDE", "", false},
		{"trailing space is rejected", "ABCDE ", "", false},
		{"hyphen separator is rejected", "ABC-DE", "", false},
		{"length five is rejected", "ABCDE", "", false},
		{"length seven is rejected", "ABCDEFG", "", false},
		{"empty entry is rejected", "", "", false},
		{"non-ASCII two-byte sequence is rejected", "ABCDÉ", "", false},
		{"raw high byte is rejected", "ABCD\xff1", "", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := canonicalRecoveryCode(tc.entry)
			if ok != tc.ok || got != tc.want {
				t.Fatalf("canonicalRecoveryCode(%q) = %q, %t; want %q, %t", tc.entry, got, ok, tc.want, tc.ok)
			}
		})
	}
}

// TestRecoveryCodeReaderErrorReturnsNoCode checks that a failing or short random
// source returns its error and no code.
func TestRecoveryCodeReaderErrorReturnsNoCode(t *testing.T) {
	sentinel := errors.New("random source failed")
	cases := []struct {
		name string
		r    io.Reader
		want error
	}{
		{"fails before any byte", &failingReader{err: sentinel}, sentinel},
		{"fails after three bytes", &failingReader{data: []byte{1, 2, 3}, err: sentinel}, sentinel},
		{"ends after five bytes", bytes.NewReader([]byte{1, 2, 3, 4, 5}), io.ErrUnexpectedEOF},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			code, err := generateRecoveryCode(tc.r)
			if !errors.Is(err, tc.want) {
				t.Fatalf("err = %v; want %v", err, tc.want)
			}
			if code != "" {
				t.Fatalf("returned code %q with an error", code)
			}
		})
	}
}

// TestRecoveryCodeShortReadsGiveSameCode reads the same six bytes once in bulk and
// once one byte per call. Both must give the same code, and that code is fixed by
// the source: bytes 0x00, 0x21, 0x42, 0x63, 0x84, 0xa5 have low five bits 0 to 5.
func TestRecoveryCodeShortReadsGiveSameCode(t *testing.T) {
	src := []byte{0x00, 0x21, 0x42, 0x63, 0x84, 0xa5}
	bulk, err := generateRecoveryCode(bytes.NewReader(src))
	if err != nil {
		t.Fatalf("bulk read: %v", err)
	}
	if bulk != "012345" {
		t.Fatalf("bulk read code %q; want %q", bulk, "012345")
	}
	short, err := generateRecoveryCode(oneByteReader{r: bytes.NewReader(src)})
	if err != nil {
		t.Fatalf("one-byte reads: %v", err)
	}
	if short != bulk {
		t.Fatalf("one-byte reads code %q; want %q", short, bulk)
	}
}

// TestRecoveryCodeHashOfKnownCodes compares the hash with literals computed outside
// the code under test: printf 'A1B2C3' | sha256sum and printf '000000' | sha256sum
// (recorded in the Chunk 9 evidence folder as hash-vectors.out). Entries are
// canonicalized first, so a lower-case or letter-O entry must reach the same hash.
func TestRecoveryCodeHashOfKnownCodes(t *testing.T) {
	const (
		hashA1B2C3 = "91e45b9dc41b1b0cf5576ae64ebaeb1b649771ead2d68df705c91ead989433b5"
		hash000000 = "91b4d142823f7d20c5f08df69122de43f35f057a988d9619f6d3138485c9a203"
	)
	cases := []struct {
		name  string
		entry string
		want  string
	}{
		{"upper-case entry", "A1B2C3", hashA1B2C3},
		{"lower-case entry", "a1b2c3", hashA1B2C3},
		{"zero code", "000000", hash000000},
		{"letter O entry", "oooooo", hash000000},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			canonical, ok := canonicalRecoveryCode(tc.entry)
			if !ok {
				t.Fatalf("canonicalRecoveryCode(%q) rejected a valid entry", tc.entry)
			}
			if got := recoveryCodeHash(canonical); got != tc.want {
				t.Fatalf("recoveryCodeHash(%q) = %s; want %s", canonical, got, tc.want)
			}
		})
	}
}

// TestRecoveryCodeHashForm checks SR-R3: the stored value is 64 lower-case
// hexadecimal characters, and it is not the plain code.
func TestRecoveryCodeHashForm(t *testing.T) {
	const code = "A1B2C3"
	h := recoveryCodeHash(code)
	if len(h) != 64 {
		t.Fatalf("hash has %d characters; want 64", len(h))
	}
	if _, err := hex.DecodeString(h); err != nil {
		t.Fatalf("hash is not hex: %v", err)
	}
	for i := 0; i < len(h); i++ {
		if strings.IndexByte("0123456789abcdef", h[i]) < 0 {
			t.Fatalf("hash %q has a character %q that is not lower-case hex", h, h[i])
		}
	}
	if h == code {
		t.Fatalf("hash equals the plain code")
	}
}
