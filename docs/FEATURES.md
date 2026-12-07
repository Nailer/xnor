# Xnor: what is built

Every feature below works today on a fork of X Layer mainnet. Xnor's own contract is not on mainnet yet, so the market features (specs, claims, catches, bounties and the gas helper) wait for the launch. Everything that only reads TapeOut also works live on X Layer mainnet now: the Lab and its checks against any circuit, datasheets and TapeOut names, the census, TAP-02 conformance, Learn, Plans and Proof. Each one sits under the part of the hackathon it serves, with where to find it. Nothing here is planned work; the roadmap is in [SUBMISSION.md](SUBMISSION.md).

The hackathon asks for products that use TapeOut circuits, contracts or on-chain data on X Layer, in one of six directions: apps, games, online services, developer tools, circuit design and PoD. Xnor is a developer tool and a PoD-style design market.

## Ecosystem integration: TapeOut and X Layer do the real work

1. **Every check runs on the circuit's own processor.** `check`, `claim` and `settle` call `eval(id, row)` on the TapeOut processor with exactly 6,000,000 gas and compare the bytes with the answer sheet. `contracts/src/Xnor.sol`
2. **Only real TapeOut processors count.** A claim must name a processor the TapeOut factory lists (`isCPU`). A look-alike contract that copies a processor's answers is refused, tested against live mainnet state. `contracts/test/XnorFork.t.sol`
3. **Pins, memory and ownership come from TapeOut.** `circuitInfo` must match the spec's inputs and outputs and show no state; `ownerOf` must be the caller.
4. **Gate counts come from TapeOut too.** Each claim records `circuitInfo`'s gate count, which counts through REFs: a circuit that is one REF to the 6-gate majority reports 6 gates, so "smallest" cannot be faked by wrapping.
5. **Tape out from the browser.** The Lab sends `tapeout` to processor 0 for the 0.0013 OKB fee, and the new circuit can be claimed straight away. `web/src/pages/Lab.tsx`
6. **No transistor tokens needed.** Compiled gates are REF records to processor 0's one-gate NAND circuit #105, so anyone with a little OKB can tape out.
7. **Nobody pays twice for the same circuit.** The Lab remembers this browser's tape-outs and confirms on chain that the stored netlist is byte for byte the same before saying "already taped out". `web/src/lib/chain/tapeouts.ts`
8. **A datasheet for any circuit on X Layer, under its TapeOut name.** `/chip/<processor>/<id>` shows the circuit's TAP-10 name, like `#105@2.0` to read and `105.2.0.tape` on chain (X Layer's area code 2, then the processor's number in the factory), with a button to copy it. It decodes the stored TAP-02 netlist (NAND, LATCH and REF records) and shows pins, memory, gates, depth, owner, the schematic, the truth table and the raw netlist. `web/src/pages/Chip.tsx`
9. **Xnor's decoder is checked against TapeOut on every datasheet.** The page compares its own gate count with `circuitInfo` and says whether they agree.
10. **Every circuit on X Layer, counted.** The census reads the factory's processor list and every processor's `nextId` with Multicall3, in slices with retries. A processor that does not answer is shown as "no answer", never as zero. `web/src/lib/chain/census.ts`
11. **TAP-02 conformance, live.** The TAP's own test vectors (valid, ill-formed and packing cases) run in the browser and in `npm test`, and a sweep compares Xnor's decoding with `eval` on the newest circuits of any processor. `web/src/pages/Conformance.tsx`
12. **A deviation from the TAP, found and shown.** On X Layer, `nextId()` returns the newest circuit id, not the next one. The conformance page reads it live and gives the `cast` commands to check it yourself.
13. **Two nodes, compared.** Every free row check asks two different X Layer nodes and says whether they agree, moving on to a third node when one cannot be reached. `web/src/lib/chain/client.ts`
14. **Tested against live mainnet state.** Three Foundry tests run on a fork of X Layer: a 7-input adult check holds on all 128 rows, a look-alike processor is refused, and a full tape-out, claim, catch and settle.
15. **Made for X Layer's public node.** It answers `eth_getLogs` for 100 blocks at most, so every record keeps its block number in contract state and the app finds each transaction with a one-block query.
16. **Ready for DeWEB.** `npm run build:deweb` makes a copy that talks only to X Layer's own nodes and passes the TapeKit gateway's path, size and purity rules (`web/scripts/preflight-deweb.mjs`). Storing it on X Layer is a later step; see [DEPLOY.md](DEPLOY.md).

## Developer tools: logic you can trust before you build on it

17. **Logic in plain words.** `in a, b, c`, `out yes = …`, buses (`in age[7]`), `let`, `and or xor not nand nor xnor`, `s ? x : y`, comparisons with numbers, `+`, `count()`, `any()`, `all()`. `web/src/lib/xnorlang/lang.ts`
18. **A real synthesizer.** An and-inverter graph with structural hashing and constant folding, then NAND mapping that tracks polarity. `web/src/lib/xnorlang/synth.ts`
19. **Textbook gate counts.** XOR takes the classic 4 NANDs and majority of three takes 6.
20. **Every compile checks itself.** The netlist is run against the language's own interpreter before it is shown: every row up to 16 inputs, a sample of rows above that.
21. **Two netlist formats.** REF records to the NAND cell (the default on X Layer) or raw NAND records, with a copy button for the hex.
22. **Gas told before you pay.** The Lab estimates what a row check of your circuit will cost (about 33,000 gas plus 34,000 per gate, measured on X Layer) and warns before you tape out a circuit too big to be checked.
23. **An editor that shows where it broke.** Syntax colouring, line numbers, and the line of a compile error marked, with the message in plain words. `web/src/components/Editor.tsx`
24. **A live schematic.** The compiled circuit is drawn gate by gate; click an input to flip it and watch yellow wires carry each 1 through the gates. `web/src/components/Schematic.tsx`
25. **The answer sheet in full.** Every row of the truth table, in pages, next to the schematic.
26. **Compare with any live circuit, row by row.** "Ask X Layer about every row" runs each row through a circuit already on X Layer and marks every row on a wafer map: equal, different, or not answered. When the source compiles to one of the launch circuits, the Lab finds it by its netlist and fills in the circuit itself, so nobody types a number. `web/src/components/ChainCheck.tsx`
27. **Shareable logic.** "Copy a link to this logic" puts the source in the address, so a link opens the Lab with it compiled.
28. **Six examples to start from, each with a home on chain:** majority of three, an adult check, counting four votes, adding two numbers, picking one of two, and comparing two numbers. The launch posted all six as specs.
29. **Answer sheets anyone can rebuild.** The plain-words source is stored on chain with the sheet (`sourceOf`), so anyone can recompile it and compare.
30. **Check it from a terminal.** The Proof page gives `cast` commands for the numbers it shows: specs, rows checked, whether a circuit matches a spec, a raw `eval`, and a row of an answer sheet.

## Circuit design and PoD: the smallest correct circuit wins

31. **One home per problem.** A spec is an answer sheet stored with SSTORE2: 1 to 12 inputs (up to 4,096 rows) and 1 to 32 outputs. An identical sheet is refused with the number of the one already posted.
32. **A claim is a promise with a deposit.** The circuit's owner puts down at least the minimum deposit (0.0002 OKB at launch).
33. **A random row is checked on the spot.** A claim whose circuit gets that row wrong is refused, and no deposit is taken.
34. **Catching pays at once.** Anyone can check any row; a row that differs breaks the claim and sends its deposit to the checker, or to any address they name.
35. **Bounties with a catch window.** A sponsor funds a spec for 1 hour to 90 days; after the deadline there is one more day to catch mistakes before anyone can settle.
36. **The smallest standing claim wins.** Ties go to the earliest claim, and settling checks one more random row of the winner first. A wrong winner is broken and the next one is tried.
37. **No winner, no loss.** With no standing claim, the reward goes back to the sponsor.
38. **Claims ranked smallest first.** Every spec page lists its claims by gate count, with who made them, the deposit at stake and how many rows have been checked on chain. `web/src/pages/SpecPage.tsx`
39. **Circuits know their claims.** A circuit's datasheet shows whether it matches a spec on Xnor and whether its claim is standing.
40. **Wrong claims, found for you.** The browser runs every claimed circuit's netlist against its spec, and the Specs page lists claims that are wrong but not yet caught, linked straight to the wrong row.
41. **Deposits come back.** After 3 days a builder may take the deposit back; doing so ends the claim, so it can no longer win.
42. **No cap on claims, and a settle that fits in a block.** Any number of claims can stand on a spec, so nobody can fill one with big circuits and lock smaller ones out. Settling costs about 5,000 gas per standing claim (measured with 301), so one X Layer block fits a settle over about 40,000.
43. **Payouts that cannot be blocked.** A wallet that refuses a payment is credited instead, and can collect it later with `withdrawOwed`.

## User value and business

44. **A fee only where value moves.** 2.5% of each bounty goes to the treasury when it is funded. The contract caps the fee at 10%. Compiling, checking, catching and posting specs carry no fee.
45. **The Plans page reads its numbers from the chain:** the fee, its cap, OKB paid to checkers and to winners, processors and circuits on X Layer, plus the revenue plan, what stays free, retention and the 30/60/90-day roadmap. `web/src/pages/Plans.tsx`
46. **Live numbers on the first page.** OKB paid to checkers, TapeOut processors, circuits on processor 0, rows run through `eval` and wrong claims caught, all read from X Layer.
47. **A market you can search.** The Specs page has search, filters (open bounties, wrong claims to catch, no claim yet) and three orders: newest, biggest bounty, smallest circuit. `web/src/pages/Specs.tsx`

## Readiness and UX: judges get in without a wallet

48. **No wallet until a step needs one.** Compiling, comparing with X Layer, reading every circuit and catching a wrong claim all work without one. A wallet is asked for only to tape out, claim, fund or post.
49. **A gas helper that only pays for catches.** It sends a row check for people with no wallet only when its free dry run says the row differs, so nobody can burn its tank on rows that match. It stops by itself before the tank runs dry, and when X Layer is slow to confirm it says the check was sent and links it. A caught deposit goes to an address the visitor gives, or refills the tank for the next person. `web/api/relay.ts`
50. **Any wallet, on the right network.** The wallet picker lists every installed browser wallet (EIP-6963) and switches to X Layer, adding it if the wallet does not know it.
51. **Every error said plainly.** Each contract error has a message saying what happened and what to do next, for example "Only the owner of a circuit can claim it. Connect the wallet that taped it out." `web/src/lib/errors.ts`
52. **Proof one click from every page.** The proof drawer shows the network, latest block, nodes, every contract, the market totals read just now, where each step happens, and this visit's transactions. `web/src/components/ProofDrawer.tsx`
53. **A Proof page for sceptics.** Contracts, live totals, the rules the contract enforces (read from its own constants), launch records, `cast` commands and the test suites. `web/src/pages/Proof.tsx`
54. **Learn, from zero.** Eight short chapters, from "A wire is on or off" to "The smallest circuit wins", written for a 10-year-old, with a NAND gate you can ask X Layer about. `web/src/pages/Learn.tsx`
55. **A catch-it game.** Eight dies, one wrong row: find it, with the mouse or the arrow keys, and the page counts your tries.
56. **One entrance, then calm.** The first page's circuit powers up in a wavefront from inputs to outputs, then flips one input every few seconds and asks X Layer about each new row. It stops while scrolled out of view, has a pause button, and respects reduced-motion settings. `web/src/components/LiveCircuit.tsx`
57. **Two themes.** "Cleanroom" (dark) and "datasheet" (light), set before the first paint, following the system until you choose.
58. **A colour code that means one thing.** Yellow is a wire carrying 1, dark blue is "equal" and actions, and a difference is a hatched band with ≠, never red, so no verdict depends on colour alone.
59. **Works on a phone.** Checked at 1440, 1280 and 390 pixels wide with nothing running off the screen; the header folds into a menu and small text buttons get a 24-pixel touch area.
60. **Accessible.** A skip link, visible focus on every control, labelled buttons and dialogs, keyboard-closable drawers, wafer maps you can move through with the arrow keys, answer-sheet rows you can pick from the keyboard, copy buttons that say whether the copy worked, and a screen reader that hears the first page's circuit only after you flip an input.
61. **Link previews.** A 1200 × 630 card drawn with the app's own schematic; the share tags are filled in at build time.
62. **Tested.** 33 Foundry tests (30 unit, 3 against live mainnet state) and 25 Vitest tests covering the compiler, the TAP-02 vectors, the conformance runner and TapeOut names.
63. **More than one catch to go around.** The launch makes up to three 5-gate claims that are each wrong on a different row, so several judges can each catch one. The Proof page lists them. `contracts/script/Seed.s.sol`
64. **Prices with a date.** Every dollar amount says it uses OKB's price on 6 Dec 2026, so no fixed number passes for live data.
