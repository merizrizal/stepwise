package store

// Key lists for the nickname and the avatar of a player (task 02 SR-P5; ADR 0002
// section 3.8, D-19, DR-02-4).
//
// The keys are stable identifiers. The words that the nickname keys name come
// from the translation files, and the pictures that the avatar keys name come
// from the bundled art (Phase 04 and Phase 06). This file holds data only.
//
// A stored key must stay in its list: never rename or remove a key once a player
// can hold it. Each list has a power-of-two length, so that one uniform random
// byte selects an entry by its low bits with no modulo bias (see drawKey). A test
// checks the lengths and that no key repeats.
//
// A nickname key reads as a friendly adjective and an avatar key as an animal, so
// that a profile reads as, for example, "Sunny the fox".

// nicknameKeys is the list of nickname keys (32 entries).
var nicknameKeys = []string{
	"sunny", "brave", "clever", "swift",
	"happy", "bright", "jolly", "curious",
	"gentle", "lucky", "speedy", "sparkly",
	"calm", "bold", "merry", "cheerful",
	"daring", "friendly", "playful", "quick",
	"snappy", "witty", "zippy", "kind",
	"mellow", "noble", "peppy", "plucky",
	"radiant", "sturdy", "cosmic", "mighty",
}

// avatarKeys is the list of avatar keys (16 entries).
var avatarKeys = []string{
	"fox", "owl", "otter", "panda",
	"rabbit", "turtle", "dolphin", "penguin",
	"tiger", "elephant", "giraffe", "monkey",
	"hedgehog", "frog", "whale", "parrot",
}
