package applog

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"testing"
)

func TestTagKnownAnswers(t *testing.T) {
	cases := []struct {
		name   string
		id     string
		digest string
		tag    string
	}{
		{
			name:   "ascending from 00 to ff",
			id:     "00112233445566778899aabbccddeeff",
			digest: "2ece5d2ec678adf729fc91a6bceedaf6ad1554fd30ad14695d582915449d5b66",
			tag:    "2ece5d2ec678",
		},
		{
			name:   "ascending from 00 to 0f",
			id:     "000102030405060708090a0b0c0d0e0f",
			digest: "8370c5e904ef1fdfb7ebb55e5dbc5e82b943043e94067d14a1bbd27fbba0385b",
			tag:    "8370c5e904ef",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			sum, err := digest(tc.id, sha256.Sum256)
			if err != nil {
				t.Fatalf("digest(%s) error = %v, want nil", tc.id, err)
			}
			if got := hex.EncodeToString(sum[:]); got != tc.digest {
				t.Errorf("digest(%s) = %s, want %s", tc.id, got, tc.digest)
			}
			got, err := Tag(tc.id)
			if err != nil {
				t.Fatalf("Tag(%s) error = %v, want nil", tc.id, err)
			}
			if got != tc.tag {
				t.Errorf("Tag(%s) = %s, want %s", tc.id, got, tc.tag)
			}
		})
	}
}

// tagCountingHash returns SHA-256 as a function that counts its calls.
func tagCountingHash() (hash func([]byte) [sha256.Size]byte, count *int) {
	count = new(int)
	return func(input []byte) [sha256.Size]byte {
		*count++
		return sha256.Sum256(input)
	}, count
}

func TestTagRejectsInvalidInput(t *testing.T) {
	cases := []struct {
		name string
		id   string
	}{
		{name: "empty string", id: ""},
		{name: "31 characters", id: "00112233445566778899aabbccddeef"},
		{name: "33 characters", id: "00112233445566778899aabbccddeeff0"},
		{name: "upper-case hex", id: "00112233445566778899AABBCCDDEEFF"},
		{name: "non-hex character", id: "g0112233445566778899aabbccddeeff"},
		{name: "recovery code", id: "ABC234"},
		{name: "recovery code in lower case", id: "abc234"},
		{name: "string with a space", id: "0011223344556677 899aabbccddeeff"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := Tag(tc.id)
			if !errors.Is(err, ErrInvalidPlayerID) {
				t.Fatalf("Tag(%q) error = %v, want ErrInvalidPlayerID", tc.id, err)
			}
			if got != "" {
				t.Errorf("Tag(%q) = %q, want empty", tc.id, got)
			}
			hashed, count := tagCountingHash()
			if _, err := digest(tc.id, hashed); !errors.Is(err, ErrInvalidPlayerID) {
				t.Errorf("digest(%q) error = %v, want ErrInvalidPlayerID", tc.id, err)
			}
			if *count != 0 {
				t.Errorf("digest(%q) hashed %d time(s), want 0", tc.id, *count)
			}
		})
	}
}

func TestTagHashesOnlyValidInput(t *testing.T) {
	hashed, count := tagCountingHash()
	if _, err := digest("00112233445566778899aabbccddeeff", hashed); err != nil {
		t.Fatalf("digest error = %v, want nil", err)
	}
	if *count != 1 {
		t.Errorf("a valid ID was hashed %d time(s), want 1", *count)
	}
}

func TestTagFormat(t *testing.T) {
	if TagLength < 8 || TagLength > 16 {
		t.Fatalf("TagLength = %d, want 8 to 16", TagLength)
	}
	got, err := Tag("00112233445566778899aabbccddeeff")
	if err != nil {
		t.Fatalf("Tag error = %v, want nil", err)
	}
	if len(got) != TagLength {
		t.Fatalf("Tag length = %d, want %d", len(got), TagLength)
	}
	for i := 0; i < len(got); i++ {
		c := got[i]
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			t.Errorf("Tag %q has non-lowercase-hex byte at %d", got, i)
		}
	}
}
