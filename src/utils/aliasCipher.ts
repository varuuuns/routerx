import { createHmac } from "crypto";

// A small keyed Feistel network that maps Zookeeper's sequential counter to a
// value in [0, ALIAS_SPACE) with no fixed algebraic relationship between
// consecutive inputs - unlike the old `(a * x + c) % m` scheme, knowing two
// outputs gives an attacker no way to derive a third without the secret key.
//
// 42 bits (21+21 split) is the smallest even bit-width that comfortably
// contains ALIAS_SPACE (62^7): coverage is ~80%, so "cycle-walking" (re-running
// the cipher on its own output until it lands back in range) converges in
// ~1.25 iterations on average - a standard, well-established technique
// (Black & Rogaway, 2002) for adapting a power-of-2 block cipher to a
// non-power-of-2 domain. Cycle-walking only produces a valid bijection when it
// starts from a point already inside the target range, so the counter is
// reduced mod ALIAS_SPACE before the first permutation.

const HALF_BITS = 21n;
const HALF_MASK = (1n << HALF_BITS) - 1n;
export const ALIAS_SPACE = 62n ** 7n; // 3,521,614,606,208
const ROUNDS = 8;
const MAX_CYCLE_WALK = 1000;

function round(right: bigint, roundIndex: number, key: string): bigint {
    const hash = createHmac("sha256", key)
        .update(`${roundIndex}:${right.toString()}`)
        .digest();
    return BigInt(hash.readUInt32BE(0)) & HALF_MASK;
}

// A balanced Feistel network is its own bijection over the full 2^42 domain
// regardless of the round function's own properties - `reverse` just runs the
// same rounds in the opposite order to invert it.
function permute(input: bigint, key: string, reverse: boolean): bigint {
    let left = input >> HALF_BITS;
    let right = input & HALF_MASK;
    for (let i = 0; i < ROUNDS; i++) {
        const roundIndex = reverse ? ROUNDS - 1 - i : i;
        if (reverse) {
            const prevRight = left;
            const prevLeft = right ^ round(prevRight, roundIndex, key);
            left = prevLeft;
            right = prevRight;
        } else {
            const nextLeft = right;
            const nextRight = left ^ round(right, roundIndex, key);
            left = nextLeft;
            right = nextRight;
        }
    }
    return (left << HALF_BITS) | right;
}

export function obfuscateCounter(counter: number, key: string): number {
    if (counter < 0) {
        throw new Error(`Counter ${counter} must be non-negative`);
    }
    let candidate = BigInt(counter) % ALIAS_SPACE;
    for (let attempts = 0; attempts < MAX_CYCLE_WALK; attempts++) {
        candidate = permute(candidate, key, false);
        if (candidate < ALIAS_SPACE) {
            return Number(candidate);
        }
    }
    throw new Error("Alias cipher failed to converge within the cycle-walk limit");
}

// Not used by the app (lookups go through Cassandra by alias, never the other
// way around) - kept as the inverse of obfuscateCounter purely so its
// correctness can be verified: encrypt/decrypt round-tripping for random
// inputs is strong evidence the forward function has no accidental collisions.
export function deobfuscateCounter(obfuscated: number, key: string): number {
    let candidate = BigInt(obfuscated);
    for (let attempts = 0; attempts < MAX_CYCLE_WALK; attempts++) {
        candidate = permute(candidate, key, true);
        if (candidate < ALIAS_SPACE) {
            return Number(candidate);
        }
    }
    throw new Error("Alias cipher failed to converge within the cycle-walk limit");
}
