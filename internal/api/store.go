package api

import "github.com/merizrizal/stepwise/internal/store"

// Store is what the handlers of the API read and write. A server passes a
// *store.Store in Options. A test passes a wrapper of one, to count or forbid
// the calls, or to delete a player between authentication and the next call
// (HR-A5).
//
// It lists the player and progress methods. The level reads of the store,
// PathwayLevels, LevelByID and LevelByIDVersion, are not listed: no handler
// calls them yet.
type Store interface {
	FindPlayer(id string) (store.Player, error)
	CreatePlayer(language string, opts ...store.PlayerOption) (store.Player, string, error)
	RecoverPlayer(code string) (string, error)
	ReplaceRecoveryCode(id string, opts ...store.PlayerOption) (string, error)
	SetLanguage(id, language string) error
	DeletePlayer(id string) error
	SaveResult(playerID, levelID string, levelVersion, blocks int, star bool, opts ...store.PlayerOption) error
	ListProgress(playerID, pathway string) ([]store.Progress, error)
}

// The store of the module is what a server runs with.
var _ Store = (*store.Store)(nil)
