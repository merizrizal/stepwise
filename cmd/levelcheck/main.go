// Command levelcheck checks level files against the level rules, replays their
// reference solutions, reports advisory warnings and checks a set of levels for
// duplicate identities.
package main

import "os"

func main() {
	os.Exit(runCheck(os.Args[1:], os.Stdout, os.Stderr))
}
