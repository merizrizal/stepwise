// Command levelimport imports a level tree into a SQLite database file. It runs the
// shared tree checks first and writes nothing when a check fails. Then it stores the
// levels, creating and migrating the database file when it is missing or empty, and it
// prints each level's id, version and SHA-256.
package main

import "os"

func main() {
	os.Exit(runImport(os.Args[1:], os.Stdout, os.Stderr))
}
