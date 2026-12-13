package store

// Key lists for the nickname and the avatar of a player (task 02 SR-P5; ADR 0002
// section 3.8, D-19, DR-02-4).
//
// PLACEHOLDER: the lists in this file are PLACEHOLDER data only. The final lists
// are an owner input (OQ-02-1) needed before Phase 02 acceptance. The words and
// pictures that the keys name are Phase 04 and Phase 06 content. The keys are
// stable identifiers. This file holds data only.
//
// Each list has eight entries, a power of two, so that one uniform random byte
// selects an entry by its low three bits with no modulo bias (see drawKey).

// nicknameKeys is the PLACEHOLDER list of nickname keys.
var nicknameKeys = []string{
	"placeholder-nickname-01",
	"placeholder-nickname-02",
	"placeholder-nickname-03",
	"placeholder-nickname-04",
	"placeholder-nickname-05",
	"placeholder-nickname-06",
	"placeholder-nickname-07",
	"placeholder-nickname-08",
}

// avatarKeys is the PLACEHOLDER list of avatar keys.
var avatarKeys = []string{
	"placeholder-avatar-01",
	"placeholder-avatar-02",
	"placeholder-avatar-03",
	"placeholder-avatar-04",
	"placeholder-avatar-05",
	"placeholder-avatar-06",
	"placeholder-avatar-07",
	"placeholder-avatar-08",
}
