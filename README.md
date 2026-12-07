# Xnor

**TapeOut circuits held to the answer sheets they promise, on X Layer.** Write the answers you want. Anyone can build the circuit. X Layer runs it row by row, a wrong row pays whoever finds it, and the smallest circuit that stays right wins the bounty.

An XNOR gate outputs 1 only when its two inputs are equal. Xnor does the same for whole circuits.

Built for X Layer TapeOut Accelerate (Oct 16 – Dec 7, 2026), in the developer tools, circuit design and PoD directions. Everything here was written during the event.

**Status on 7 December 2026.** Xnor's own contract is finished, tested and rehearsed end to end on a fork of X Layer mainnet, but it is not on mainnet yet: the launch needs about 0.015 OKB, which is not funded yet. Everything that reads TapeOut runs live on X Layer mainnet now: the Lab and its row-by-row checks against any circuit, every circuit's datasheet and TapeOut name, the census of every processor and circuit, and the TAP-02 conformance sweep. The market (specs, claims, catches and bounties) is shown on the fork in the demo video, its tests run against live mainnet state, and [docs/DEPLOY.md](docs/DEPLOY.md) is the launch, step by step.

| | |
| --- | --- |
| Try it, no wallet needed | [xnor-lemon.vercel.app](https://xnor-lemon.vercel.app) |
| Demo video (3 min) | _link added after recording_ |
| For judges | [docs/SUBMISSION.md](docs/SUBMISSION.md), [docs/FEATURES.md](docs/FEATURES.md) |
| Launching it | [docs/DEPLOY.md](docs/DEPLOY.md) |

<!-- xnor:deployment (written by web/scripts/abi.ts; do not edit by hand) -->
| What | On X Layer mainnet (chain 196) |
| --- | --- |
| Xnor | _written here by `npm run gen` right after the mainnet deploy_ |
| TapeOut factory | [`0x1f09DAeFA827f02CBb40967cc91b259763760761`](https://web3.okx.com/explorer/xlayer/address/0x1f09DAeFA827f02CBb40967cc91b259763760761) |
| TapeOut processor 0 | [`0x839bdD6fa7A66416A609A735e11DE5411B98574e`](https://web3.okx.com/explorer/xlayer/address/0x839bdD6fa7A66416A609A735e11DE5411B98574e) |
| NAND cell every compiled gate points to | processor 0, circuit **#105** |
<!-- /xnor:deployment -->

## Try it in one minute

No wallet, no sign-up, no OKB. Everything below runs live on X Layer mainnet.

1. Open the app. The drawing on the first page is the majority of three, compiled to six NAND gates in your browser. Click an input to flip it.
2. Open the **Lab** and write `in a, b` on one line and `out y = not (a and b)` on the next. It compiles to one NAND gate as you type, and every row is checked in your browser. Under **3. Ask X Layer**, enter circuit **105** and press **Ask X Layer about every row**: TapeOut's processor 0 runs its NAND cell, and all 4 rows match your source.
3. Now load the **Majority of three** example and ask circuit **124**, someone else's 3-input circuit on processor 0: X Layer shows the 3 rows where it is not a majority.
4. Open **Circuits**: every processor and circuit on X Layer, counted from the chain (about 500 processors and 12,700 circuits on 7 December). Open any circuit for its datasheet: its TapeOut name like `#105@2.0`, the schematic, the truth table and the raw netlist, with the processor answering each row you flip.
5. Open **TAP-02 conformance**: the TAP's own test vectors run in your browser, and a sweep decodes processor 0's newest circuits and has the processor run the same rows.
6. Press **Proof** (top right on any page) for every address and node, with `cast` commands to check them yourself.

Specs, claims, catches and bounties need Xnor's own contract, so on mainnet those pages say it is not deployed yet. The demo video shows them working on a fork of mainnet, and `forge test` runs a full tape-out, claim, catch and settle against live mainnet state.

## The problem

A TapeOut circuit is a promise in hardware form: "this computes the majority of three", "this says yes only to adults". Nothing checks that promise. Today you find out a circuit is wrong by running every input yourself, after you have already built on it with a REF. Chip makers solved this decades ago with datasheets and test vectors. On-chain circuits have neither.

Design contests have the same gap. Proof-of-design rewards the smallest circuit, but a smaller circuit that is wrong on one row out of 4,096 looks just like a better one.

## How Xnor works

1. **A spec is an answer sheet.** Anyone posts the output they want for every input row: up to 12 inputs (4,096 rows) and 32 outputs. The sheet and the plain-words logic it came from are stored on X Layer. An identical sheet cannot be posted twice, so each problem has one home.
2. **A claim is a promise with a deposit.** The owner of a TapeOut circuit claims it matches a spec and puts down a deposit (0.0002 OKB at launch). The contract checks that the processor is listed by the TapeOut factory, that the pins match, that the circuit has no memory, and that the caller owns it. Then X Layer runs one random row on the spot. A wrong answer refuses the claim.
3. **Anyone can check any row, for free or on chain.** Asking the processor with an `eval` call is free. Sending `check` makes it count: a row that differs breaks the claim, and the deposit goes to the checker straight away. A circuit that reverts or runs out of its 6,000,000 gas counts as wrong.
4. **The smallest circuit still standing wins the bounty.** A sponsor funds a bounty on a spec for 1 hour to 90 days. One day after it closes (the catch window), anyone can settle it. The smallest standing claim made before the deadline wins; ties go to the earliest. Settling checks one more random row of the winner first, and a wrong winner is broken and skipped.

What the contract guarantees:

- **Gate counts cannot be faked.** The count comes from TapeOut's own `circuitInfo`, which counts through REFs. Measured on a fork of mainnet: a circuit that is a single REF to the 6-gate majority reports 6 gates, not 1.
- **No look-alike processors.** A claim must name a processor the TapeOut factory lists.
- **It fails closed.** Every check runs with exactly 6,000,000 gas; a revert, an empty answer or an answer of the wrong size counts as a mismatch.
- **Nobody can take the money.** The owner can change the fee (never above 10%, and only on new bounties), the treasury and the minimum deposit. Nothing else: no pause, no upgrade, no way to touch deposits or rewards. A wallet that refuses a payment is credited, and can pull it later.
- **No cap on claims.** Any number of claims can stand on a spec, so nobody can fill one with big circuits and keep smaller ones out. Settling reads every standing claim at about 5,000 gas each (measured with 301 claims), so one X Layer block of 210,000,000 gas fits a settle over about 40,000 of them, and each one costs its maker a tape-out fee and a locked deposit.

## The Lab: plain words to NAND gates

The Lab has a small language for logic: `in a, b, c`, buses like `in age[7]`, `and or xor not nand nor xnor`, `s ? x : y`, comparisons against numbers, `+`, `count()`, `any()` and `all()`.

As you type, it parses the source, builds an and-inverter graph with structural hashing and constant folding, maps it to NAND gates with polarity tracking, and writes a TAP-02 netlist. By default every gate is a REF to processor 0's one-gate NAND circuit #105, so taping out needs no transistor tokens. Every compile is checked against the language's own interpreter before it is shown: on every row up to 16 inputs, and on a sample of rows above that. XOR takes the classic 4 NANDs; majority of three takes 6.

## TapeOut and X Layer in Xnor

| Where | What Xnor uses |
| --- | --- |
| Lab | `tapeout` on processor 0 (0.0013 OKB), with netlists of REFs to the NAND cell #105 |
| Every check, claim and settle | `eval` on the circuit's own processor, from the Xnor contract on X Layer |
| Free checks in the browser | `eval` as an `eth_call`, asked of two different X Layer nodes and compared |
| Claims | the factory's `isCPU`, the processor's `circuitInfo` and `ownerOf` |
| Circuit pages | `netlist`, `circuitInfo`, `ownerOf` and `nextId` on any processor |
| Circuit names | TAP-10 names like `#105@2.0` (`105.2.0.tape` on chain): X Layer's area code 2, then the processor's number from the factory's `cpuAt` |
| Circuits census | the factory's processor list and every processor's `nextId`, read with Multicall3 |
| TAP-02 conformance | TAP-02's own test vectors, plus a live sweep comparing Xnor's decoder with `eval` |

## Limits, said plainly

- Xnor's own contract is not on X Layer mainnet yet. Until it is, the market pages say so and the gas helper answers "not deployed yet".
- **Spot checks are not a proof of every row.** A claim and a settle each check one random row. The rest relies on anyone checking. A spec with 4,096 rows needs many checks to be sure, and the circuit page lets you ask X Layer about every row for free.
- **The random row is not secret.** It comes from X Layer's `prevrandao` and the block number. A builder can simulate a claim first and send it only when the row lands on one their circuit gets right. That is why catching is open to everyone and pays.
- **A deposit can come back after 3 days.** Taking it back ends the claim, so it can no longer win, but a wrong claim nobody caught in those 3 days costs its builder nothing.
- **Small circuits only.** Specs take 1 to 12 inputs and 1 to 32 outputs, and circuits with memory (latches) are refused. A check gives the circuit 6,000,000 gas, which fits about 175 gates built from REFs to the NAND cell; the Lab warns before you tape out anything bigger.
- **Deposits and bounties are demo-sized at launch.** The minimum deposit is 0.0002 OKB, so a judge can try every step for almost nothing. A caught deposit is the checker's pay, so as real bounties arrive the owner raises the minimum (the contract allows up to 10 OKB), and a builder can always put down more. The launch bounties, 0.0005 OKB each, are funded by the team to show the flow; the contract takes any size.
- **The gas helper is ours, and it only pays for catches.** It sends row checks so judges need no wallet, but only when its free dry run says the row differs: a matching row changes nothing worth paying for, and is recorded with your own wallet. It holds a little OKB and stops by itself when the tank runs low. Every check it sends is an ordinary Xnor transaction.
- **One of the three nodes may not answer you.** Free checks ask two nodes and say so when only one answered.

## Measured cost

From the launch rehearsal on a fork of X Layer mainnet on 6 Dec 2026, at X Layer's gas price that day, 0.02 gwei:

| Step | Gas | OKB |
| --- | --- | --- |
| Deploy Xnor | 3,421,945 | 0.00007 |
| Tape out five demo circuits | 1,663,564 | 0.0065 fee + 0.00003 gas |
| Post six specs (sheet and source stored on chain) | 1,759,522 | 0.00004 |
| Five claims, each running one row through `eval` | 2,727,600 | 0.001 deposits + 0.00005 gas |
| Two bounties | 331,854 | 0.001 rewards + 0.00001 gas |
| One row check that broke a claim | 327,620 | 0.000007 |

## Repository

```
contracts/   Xnor.sol, its tests (30 unit + 3 against live mainnet state), deploy and seed scripts,
             and .env.example, the keys and settings those scripts read
web/         the app: Vite, React, TypeScript, viem
  api/relay.ts           the gas helper (a Vercel function)
  src/lib/xnorlang/      the compiler
  src/lib/tap02.ts       TAP-02 netlist decoder and simulator
  src/lib/chain/         reads, writes, census, wallet
docs/        submission answers, features, demo script, launch steps
SPEC.md      the product spec
```

Run it locally:

```bash
cd contracts && forge test
```

```bash
cd web && npm install && npm test && npm run dev
```

The app reads X Layer mainnet by default. `VITE_RPC_URL=http://127.0.0.1:8545` points it at a local fork made with `anvil --fork-url https://rpc.xlayer.tech`.

## License

The code is MIT, see [LICENSE](LICENSE). The typefaces are not: Funnel Display and Funnel Sans (by the Funnel Project Authors) and JetBrains Mono (by the JetBrains Mono Project Authors) are under the SIL Open Font License 1.1. Their licences ship with the app in [`web/public/licenses/`](web/public/licenses/).
