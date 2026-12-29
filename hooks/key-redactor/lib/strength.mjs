// How a value was recognized decides where it is matched again. A weak value is
// masked only where it was found, because it may be a common word. A value known
// by its name alone is matched in content, but not among protocol fields.
export const WEAK = 0;
export const NAMED = 1;
export const PROVEN = 2;
