// Package rules holds the Stepwise game rules: how level and program
// definitions are read and checked, how a program is run, and how the
// outcome of a run is decided.
//
// The package performs no I/O. It does not use the network, a database, the
// filesystem, the clock, randomness or logging. Callers pass bytes or decoded
// values in and receive values and errors out. Reading files is left to the
// command-line tools outside this package.
package rules
