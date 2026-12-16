// The mutable state of the running game that more than one module reads and writes. One object instead of dozens of loose
// variables: a module that changes the state says so (gs.mode = 'host'), and nothing has to be passed around.
// The fields are set up in core.js, in the order the game starts.
export const gs = {};
