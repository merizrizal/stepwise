// Command stepwiseserver is the server of the Stepwise HTTP API. It takes a
// listen address, a database file and a level directory, each from a flag or an
// environment variable. It opens and migrates the database, and it refuses to
// start unless the stored levels equal the level directory. It imports no level:
// levelimport does that before the first start (ADR 0003 sections 3.3 and 3.4).
package main

import "os"

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}
