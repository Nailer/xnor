# Xnor: product spec (frozen 6 Dec 2026, updated to match the build)

An XNOR gate outputs 1 only when its two inputs are equal. Xnor does that for whole circuits: it proves a TapeOut circuit on X Layer gives exactly the answers its spec asks for, and pays the people who build the smallest one.

## Hackathon fit

- Event: X Layer TapeOut Accelerate (Build X Series), deadline 7 Dec 2026 23:59 UTC.
- Direction: developer tools, circuit design and PoD-style mechanisms. (Our other entry, Xeal, is an app.)
- Must use TapeOut circuits, contracts or on-chain data on X Layer: Xnor reads the factory and processors, evaluates circuits through `eval`, tapes out circuits, and settles bounties on chain.
- Judges score user value and business, innovation, ecosystem integration, readiness and UX, and a demo video of 3 minutes or less.

## Who it is for

1. **App teams** that need trustworthy logic on chain, such as an age gate, a vote rule or a game rule. They post a spec with a bounty and get a circuit they can REF, with a public, checkable promise that it matches.
2. **Circuit designers and miners** (PoD on BNB, FabX on X Layer reward efficient designs). They win bounties by taping out the smallest correct circuit.
3. **Checkers**. Anyone who catches a wrong claim keeps its deposit, so wrong claims are expensive and spotting them pays.

## Core loop (one complete journey)

1. **Write** the logic in plain words in the Lab, e.g. `out yes = (a and b) or (a and c) or (b and c)`.
2. **See it**: it compiles live to a TAP-02 netlist. The schematic animates as signals flow, and you can flip inputs.
3. **Prove it**: the Lab checks every row of the answer sheet in the browser.
4. **Check X Layer**: the same rows are compared bit for bit with the live circuit's `eval`, on two RPC nodes.
5. **Post or claim** (wallet needed here and only here): post a spec with a bounty, or tape out a circuit (0.0013 OKB fee) and claim it matches a spec with a refundable deposit.
6. **Catch**: anyone can check any row on chain. A row that does not match breaks the claim and pays the deposit to the checker. Judges can check a row with no wallet: the gas helper pays.
7. **Settle**: after the catch window, the smallest unbroken claim wins the bounty.

## Contract: `Xnor.sol` (X Layer, Solidity 0.8.28, Shanghai)

- `postSpec(name, source, nIn, nOut, table)`. The answer sheet is stored on chain with SSTORE2: `2^nIn` rows of `ceil(nOut/8)` bytes, LSB first as in TAP-02 §5. Limits are 1 ≤ nIn ≤ 12 and 1 ≤ nOut ≤ 32, and padding bits must be zero. The plain-words source (up to 4,096 bytes) is stored with SSTORE2 too, so anyone can rebuild the sheet from it (`sourceOf`); the name is 1 to 64 bytes. A spec is identified by its table hash plus its pin counts, and a duplicate is refused (`SpecExists`).
- `fundBounty(specId, deadline) payable`. The fee (basis points, capped at 10%) goes to the treasury, and the rest is the reward. The catch window is `deadline + CATCH_WINDOW`.
- `claim(specId, cpu, circuitId) payable`. The checks:
  - `factory.isCPU(cpu)` (no spoofed processors);
  - the circuit's pins match the spec and it has no state (`nState == 0`);
  - the claimant owns the circuit NFT;
  - the deposit is at least `minDeposit`;
  - each (spec, cpu, id) is claimed only once.
  The claim records the gate count from `circuitInfo`, which counts through REFs (a one-REF wrapper around the 6-gate majority reports 6 gates, measured on a mainnet fork). Then one random row (from `prevrandao`) is run on the spot; a wrong answer refuses the claim (`RowDiffers`).
- `check(claimId, row, beneficiary)` runs `cpu.eval(id, packedRow)` and compares the result with the spec's row.
  - Match: the check is counted and `RowChecked` is emitted.
  - No match: the claim breaks and its deposit goes to `beneficiary`.
  - Fails closed: a reverting or oddly sized `eval` counts as a mismatch.
- `withdrawDeposit(claimId)` is allowed for the claimant after `DEPOSIT_LOCK` (3 days). It retires the claim, so it can no longer win a bounty.
- `settle(bountyId)` runs after the catch window (1 day after the deadline). The winner is the active claim made before the deadline with the fewest gates; ties go to the earliest claim. One random row of the winner is checked first; a wrong winner breaks (its deposit goes to the caller) and the next one is tried. With no winner, the reward goes back to the sponsor. There is no cap on claims, so nobody can fill a spec with big circuits and keep smaller ones out: settling reads every standing claim at about 5,000 gas each (measured with 301 claims), so one X Layer block of 210,000,000 gas fits a settle over about 40,000 standing claims, and each claim costs its maker a tape-out fee and a locked deposit.
- Payouts are pushed with a gas limit; a wallet that refuses one is credited in `owed` and pulls it with `withdrawOwed`.
- Views: `getSpec`, `getClaim`, `getBounty`, `rowOf(specId, row)`, `tableOf(specId)`, `sourceOf(specId)`, `claimsOf`, `activeClaimsOf`, `bountiesOf`, `matches(specId, cpu, id)`, `leaderOf(bountyId)`, `packRow(nIn, row)`. Totals: `specCount`, `claimCount`, `bountyCount`, `rowsChecked`, `paidToCheckers`, `paidToWinners`. Every record keeps its block number, because X Layer's public node answers `eth_getLogs` for 100 blocks at most.
- Owner (`Ownable2Step`): fee basis points (≤ 1000), treasury, `minDeposit` (≤ 10 OKB; 0.0002 OKB at launch, demo-sized, to be raised as real bounties arrive, since a caught deposit is the checker's pay). The owner can never touch deposits or rewards.

## Compiler (web/src/lib/xnorlang)

- Language:
  - `in a, b, c`, `in age[7]` (buses), `out ok = …`, `out sum[4] = …`, `let t = …`.
  - Bit operators: `and or xor not nand nor xnor & | ^ ! ~`, and mux `s ? x : y`.
  - Bus helpers: `== != < <= > >=` against a number or a bus, `+`, `count()`, `any()`, `all()`, `x[i]`.
- Pipeline: parse, then an AND-inverter graph with structural hashing and constant folding, then polarity-aware NAND mapping, then a TAP-02 netlist in two modes:
  - **REF mode** (default on X Layer): every gate is a REF to processor 0's NAND circuit #105, so no transistor tokens are needed;
  - **NAND mode**: raw NAND records.
- Outputs are the last `nOut` signals, as TAP-02 §4 requires.
- Every compile is checked against the language's own interpreter, row by row.

## Pages

Home (live X Layer circuit hero), Lab, Specs, Spec page, Circuit datasheet (any X Layer circuit), Circuits (census of every processor, cached in the browser and counted progressively), Conformance (TAP-02 vectors, live sweep, the `nextId` deviation), Learn (eight chapters, like you're 10), Plans (business), Proof (addresses, rules, cast commands, tests), and a proof drawer on every page.

The Lab remembers this browser's tape-outs (checked against the chain netlist), so a reload never makes anyone pay twice. Free checks ask two X Layer nodes and fall through to a third when one cannot be reached.

## Design

- Typefaces: Funnel Display for headings, Funnel Sans for the interface, JetBrains Mono for code, hex and addresses only.
- Light theme ("datasheet"): paper #f4f6f8, sheet #ffffff, graphite #11161d, slate #5b6675, rule #d6dce4, cobalt #1b3f8b, signal #ffc400.
- Dark theme ("cleanroom"): void #0b0d10, panel #12161b, panel-2 #181d24, rule #252c36, text #e8ecf1, slate #8a95a5, cobalt #86a8f5, signal #ffd23f.
- Colour roles:
  - Yellow means a wire is HIGH (1), and nothing else.
  - Dark blue is for actions and the "equal" verdict.
  - A mismatch is shown with a hatched band and the ≠ sign, never red.
- Motion: one orchestrated entrance on the hero, where the circuit powers up in a wavefront from the inputs to the outputs, then a slow idle with an input flipping every few seconds. Other motion only answers user actions. `prefers-reduced-motion` is respected.

## Launch cost (X Layer mainnet)

Measured in the fork rehearsal on 6 Dec 2026. Send 0.015 OKB for three wrong claims to catch (about 0.0107 is used), or 0.01 OKB for two (about 0.0092 is used):
- demo tape-outs: 5 × 0.0013 (4 with 0.01 OKB);
- deposits: 5 × 0.0002 (4 with 0.01 OKB);
- two demo bounties: 2 × 0.0005;
- gas helper tank: 0.002;
- gas for everything: about 9.9M gas, 0.0002 OKB at 0.02 gwei.

The seed script makes each extra wrong claim only while the deployer still holds 0.002 OKB, so a launch never runs dry halfway.

See docs/DEPLOY.md.

Nothing goes on mainnet without the user's explicit go.
