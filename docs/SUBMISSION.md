# Xnor: submission answers

Ready to paste into the X Layer TapeOut Accelerate form. Addresses and circuit IDs are in the table at the top of the [README](../README.md), written from the deployment files.

## Project name

Xnor

## One line

TapeOut circuits held to the answer sheets they promise: X Layer runs them row by row, a wrong row pays whoever finds it, and the smallest circuit that stays right wins the bounty.

## Track

Developer tools, circuit design and PoD.

## The product

Xnor is a checking market for TapeOut circuits on X Layer.

**Status on 7 December 2026.** Xnor's own contract is finished, tested and rehearsed end to end on a fork of X Layer mainnet, but it is not on mainnet yet: the launch needs about 0.015 OKB, which is not funded yet. Everything that reads TapeOut runs live on X Layer mainnet now: the Lab and its row-by-row checks against any circuit, every circuit's datasheet and TapeOut name, the census of every processor and circuit, and the TAP-02 conformance sweep. The market (specs, claims, catches and bounties) is shown on the fork in the demo video, its tests run against live mainnet state, and [docs/DEPLOY.md](DEPLOY.md) is the launch, step by step.

Anyone can post a **spec**: the answer they want for every input row, up to 12 inputs and 32 outputs. It can be written in plain words in Xnor's Lab (`out yes = (a and b) or (a and c) or (b and c)`), which compiles it to NAND gates, checks every row in the browser and stores the answer sheet and its source on X Layer.

A builder who owns a TapeOut circuit can **claim** it matches a spec, with a small deposit. The Xnor contract checks the claim against TapeOut itself: the processor must be listed by the TapeOut factory, the pins must match, the circuit must have no memory and the claimant must own it. Then X Layer runs one random row through the circuit's own processor, on the spot.

After that, **anyone can check any row**. Asking is free (an `eval` call, compared on two nodes). Sending `check` makes it count: a row that differs breaks the claim, and the deposit goes to whoever sent the check, in the same transaction. Once Xnor is on mainnet, judges can do this without a wallet: a gas helper sends the check for them, and the caught deposit refills its tank.

A sponsor can put a **bounty** on a spec. When it closes, and one more day has passed for catching mistakes, the smallest circuit still standing wins it. The gate count comes from TapeOut's own `circuitInfo`, which counts through REFs, so a circuit cannot look small by wrapping a bigger one.

Around the market sit the tools a TapeOut designer needs: a datasheet page for any circuit on X Layer, a census of every processor and circuit, a live TAP-02 conformance page, and a Learn section that takes a 10-year-old from one switch to catching a wrong claim.

## The problem

A TapeOut circuit is a promise: "majority of three", "adults only", "count the votes". Nothing checks it. A team that builds on someone else's circuit with a REF inherits any mistake in it, and the only way to know is to run every row yourself. Design contests have the same hole: proof-of-design pays for small circuits, and a smaller circuit that is wrong on one row out of 4,096 looks exactly like a better one.

## Target users and how we reach them

**Who pays:** teams on X Layer that need logic on chain they can trust (an age gate, a voting rule, a game rule, an access rule) and would rather pay for the smallest proven circuit than design and test one themselves.

**Who earns:** circuit designers, who win bounties with small correct circuits, and checkers, who keep the deposit of every wrong claim they catch.

**Who uses it for free:** anyone learning, compiling, reading a circuit's datasheet or checking rows.

**How we reach the first users:**

1. **TapeOut's own designers.** X Layer already has about 490 TapeOut processors and over 12,000 circuits (counted live on the Circuits page). The people who taped them out have exactly the skill Xnor pays for.
2. **X Layer app teams.** For each team with logic to put on chain, we write the first spec with them and seed its bounty from the treasury. The team gets a checked circuit; the market gets a real job.
3. **Every datasheet is a link.** Any circuit on X Layer has a page on Xnor that says what it computes and whether a claim on it stands. Builders share those links.
4. **Proof in public.** Every catch is an X Layer transaction. A weekly post of the claims that broke, and who caught them, shows the market working and costs nothing to make.

## Revenue model

- **Who pays:** the sponsor of a bounty.
- **What triggers payment:** funding the bounty. The fee goes to Xnor's treasury in the same transaction; the rest waits for the winner.
- **How much:** 2.5% of the bounty at launch. The contract can never charge more than 10%, and the fee applies only to bounties funded after a change.
- **Example:** a 10 OKB bounty pays 0.25 OKB to Xnor. The winner gets 9.75 OKB.
- **Never:** no cut of deposits (a caught deposit goes to whoever caught it, an uncaught one back to its builder), and no fee for checking, the Lab or learning.
- **Next (planned, not built):** Xnor Pro for teams, a monthly plan with private drafts before a spec goes public, alerts in chat, a checker for a team's own build, and an API that answers "does this circuit match this spec?" without running a node.

**Targets for the first 90 days** (targets, not results; only bounties funded by other teams count, since a bounty the treasury funds itself moves our own money):

| By | Bounties funded by others | Typical bounty | Funded in all | Fees to Xnor (2.5%) |
| --- | --- | --- | --- | --- |
| Day 30 | 5 | 2 OKB | 10 OKB | 0.25 OKB (about $18) |
| Day 60 | 20 | 4 OKB | 80 OKB | 2 OKB (about $143) |
| Day 90 | 50 | 6 OKB | 300 OKB | 7.5 OKB (about $536) |

Dollars use OKB at $71.41, its price on 6 Dec 2026. Running costs are small: hosting on a free plan, and the gas helper's tank at about 0.0000066 OKB for each wrong claim it catches for someone with no wallet, so day 90's fees would pay for about 1,140,000 of those. Xnor Pro is not counted.

## Why people come back

- **Bounties have a clock.** Every smaller claim takes the lead, so designers come back to beat it before the deadline.
- **Wrong claims are paydays.** The home page and the specs list show every standing claim the browser finds wrong; each one is a deposit for the first person to run its bad row.
- **Deposits come back.** An honest builder takes the deposit back after three days, so claiming costs only gas, and a record of claims that stood keeps growing.
- **Learning turns into building.** Learn ends in the Lab, and the Lab ends with a tape-out and a claim.

## Why a market, and why TapeOut

Testing every row once is easy for a small circuit and impossible to keep doing for every circuit anyone might build on. Xnor makes checking someone else's job and pays them for it: a claim stands until someone proves a row wrong, the same optimistic idea rollups use for fraud proofs. TapeOut is what makes that possible. A circuit on TapeOut is a public object with an ID, an owner and a processor that will run any row for anyone, so a check is one `eval` call that nobody can fake, and the contract can settle it with no oracle and no judge.

## Who else does this, and where Xnor stands

Equivalence checkers and formal tools (Yosys, SymbiYosys) prove a design matches a reference, but off chain, for whoever runs them, with nothing at stake. Bug bounty platforms pay for found bugs through manual triage. Design contests rank by size or speed, but correctness is checked by the organizer. Xnor puts the reference (the answer sheet), the check (`eval`) and the payment in one contract on X Layer, where anyone can run them.

Stage, honestly: a working product that is not launched yet. Everything that reads TapeOut is live on X Layer mainnet. The contract, six specs, the demo circuits and their claims (some wrong on purpose, for judges to catch) and two demo bounties run on a fork of mainnet state, set up by the same scripts the launch will use. No outside sponsor yet, and no audit yet.

## Known limits

- Xnor's own contract is not on X Layer mainnet yet, so the market runs only on a fork until the launch. Everything that reads TapeOut is live on mainnet now.
- A claim and a settle each check one random row; the rest of the guarantee comes from people checking, which the deposit pays for.
- The random row comes from `prevrandao` and is not secret: a builder can simulate a claim and send it only when the row is one their circuit gets right. Catching stays open to everyone for that reason.
- A deposit can be taken back after 3 days, ending the claim. A wrong claim nobody caught in that time costs its builder nothing, though it can no longer win.
- Specs take 1 to 12 inputs and 1 to 32 outputs; circuits with memory are not accepted yet. A check gives a circuit 6,000,000 gas, about 175 gates built from REFs.
- Deposits and bounties are demo-sized at launch: the minimum deposit is 0.0002 OKB and the two launch bounties, funded by us, are 0.0005 OKB each. A caught deposit is the checker's pay, so the owner raises the minimum as real bounties arrive (the contract allows up to 10 OKB), and a builder can always put down more. The contract takes bounties of any size.
- There is no cap on claims per spec, so nobody can lock smaller circuits out. Settling reads every standing claim, at about 5,000 gas each: one X Layer block fits a settle over about 40,000 standing claims.
- The gas helper is run by us. It only sends row checks that catch a wrong row (its free dry run must say the row differs), so its tank is never spent on rows that match, and it stops before the tank runs dry.

## TapeOut and X Layer features used

| Feature | Use in Xnor |
| --- | --- |
| Processor `eval` | Every claim, check and settle runs the circuit on its own processor, with exactly 6,000,000 gas. Free checks in the browser use the same call. |
| TapeOut factory (`isCPU`, processor list) | Only listed processors can be claimed; the census counts every processor. |
| `circuitInfo`, `ownerOf`, `netlist`, `nextId` | Pins, memory, gate count and owner for claims; datasheets and the census for any circuit. |
| Tape-out (`tapeout`) | The Lab tapes out compiled circuits from the browser, built from REF records to the NAND cell (circuit #105), so no transistor tokens are needed. |
| TAP-10 names | Every circuit page shows the circuit's TapeOut name, like `#105@2.0` (`105.2.0.tape` on chain), with the processor's number read from the factory. The Lab and the Proof page use the same names. |
| TAP-02 | Xnor decodes and simulates TAP-02 netlists and runs the TAP's own test vectors, live, next to a sweep against `eval`. |
| X Layer | The Xnor contract, OKB deposits and bounties, Multicall3 reads, one-second blocks. |

Not used: FabX, TapeCode, TapeSend. DeWEB: the on-chain build is ready and passes the TapeKit gateway's checks, but is not stored yet.

## Processor and circuit IDs

- TapeOut factory on X Layer: `0x1f09DAeFA827f02CBb40967cc91b259763760761`. Xnor reads its processor list for the census and accepts only processors it lists.
- Processor: TapeOut processor 0 on X Layer, `0x839bdD6fa7A66416A609A735e11DE5411B98574e`.
- NAND cell: processor 0, circuit #105 (`#105@2.0`, `105.2.0.tape` on chain). Every gate Xnor compiles is a REF to it, and the Lab and Learn ask it live.
- Circuits checked live: the TAP-02 page decodes processor 0's newest circuits (#116 to #125 on 7 December) and has the processor run the same rows; the census reads every processor's circuit count.
- The Xnor contract is not on mainnet yet. At launch it tapes out the 6-gate majority, the 14-gate adult check and up to three 5-gate majorities that are wrong on purpose, and `npm run gen` writes their IDs into the README.

## Access links

- Web app: https://xnor-lemon.vercel.app
- Source code: https://github.com/Nailer/xnor
- Demo video: _added after recording_

## What was built during the event

All of it, started and finished inside the event window: the Xnor contract and its 33 tests (3 of them against live mainnet state), the logic language and NAND compiler, the TAP-02 decoder and simulator, the web app (Lab, specs, claims, bounties, circuit datasheets, census, conformance, Learn, Plans and Proof), the gas helper, and the launch scripts.

## Next 30, 60 and 90 days

| When | Milestone |
| --- | --- |
| 30 days | Xnor live on X Layer mainnet with the first specs, claims and bounties. A copy of the app stored on X Layer itself (TapeOut DeWEB). The gas helper funded. Ten specs with open bounties, chosen with X Layer app teams. |
| 60 days | Alerts when a claim breaks or a bounty is about to settle. Builder records: claims made, claims that stood, deposits caught. A command-line checker for a team's own build. Claims on more processors (the contract already accepts any processor the factory lists). A summary index, so the specs list stays quick with hundreds of specs and claims. |
| 90 days | Xnor Pro for teams. Specs for circuits with memory, checked beat by beat. Three X Layer apps using Xnor-checked circuits in production. |
