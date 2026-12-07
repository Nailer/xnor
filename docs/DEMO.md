# Demo video: script and shot list (2:50)

The judges ask for at most 3 minutes covering four things: the problem, the core features working live, the target users and business model, and the use of TapeOut. Xnor's own contract is not on mainnet yet, so this script shows two things and says which is which:

- **Live on X Layer mainnet** (the public web app): the Lab, circuit datasheets, the census and TAP-02 conformance. No setup.
- **The market on a fork of mainnet** (a copy of X Layer running on this computer, with Xnor deployed on it): specs, claims, a free catch and bounties. The app's top bar says **Fork** the whole time, so nobody mistakes it for mainnet. Claude starts the fork before you record.

Read the lines in quotes; do what the lines in italics say.

## Before you record

- Browser window about 1440 × 900, zoom 100%, dark theme. Close other tabs.
- Open two tabs: the public web app and the fork app (`http://localhost:5198`).
- On the fork, transaction links lead to the OKX explorer, which cannot see the fork. Don't click them on camera. If a fork page says the gas helper is offline, reload it once.
- Record the screen with your voice (macOS: press Cmd + Shift + 5, choose "Record Entire Screen", Options, Microphone: your mic).
- Speak slowly. If you stumble, keep going: you can cut it later.

## 0:00 – 0:20 The problem

_Public web app, home page. Click input b on the drawing._

"TapeOut lets anyone put a logic circuit on X Layer. But when a circuit says it computes something, does it? Today nobody checks. If you build on it and it is wrong on one row, you find out too late. Xnor checks."

## 0:20 – 1:05 Live on X Layer mainnet, with no wallet

_Open the **Lab**. Type `in a, b`, Enter, `out y = not (a and b)`._

"I write logic in plain words. Xnor compiles it to TapeOut's NAND gates as I type, and checks every row in my browser."

_Scroll to **3. Ask X Layer**, enter circuit **105**, press **Ask X Layer about every row**._

"Now I ask X Layer. Processor 0 runs its real NAND cell, circuit 105, on every row. All four agree with my source. No wallet, no gas."

_Load **Majority of three**, enter circuit **124**, ask again._

"Here is someone else's circuit, number 124. X Layer itself shows three rows where it is not a majority. That is the check Xnor turns into a market."

_Open **Circuits**, then a circuit, then **TAP-02 conformance** for two seconds each._

"Xnor reads all of TapeOut live: about five hundred processors and twelve thousand circuits, a datasheet for each one with its TapeOut name, and a decoder checked against the processors themselves."

## 1:05 – 1:50 The market, on a fork of mainnet

_Switch to the fork tab. Point at **Fork** in the top bar._

"Xnor's contract isn't on mainnet yet, so here it runs on a copy of X Layer mainnet on my computer, with the real TapeOut processors in it."

_Press **See the bounties**, open **Majority of three**, point at the claims._

"A spec is an answer sheet. Builders claim their circuits match it, with a deposit. Claims are ranked smallest first, and my browser already found the row where these 5-gate ones are wrong."

_Press **Catch it**, then **Ask the processor**, then **Catch it for free**. Wait for "Caught: the claim is broken"._

"Asking is free. Sending the check makes it count: a gas helper pays, X Layer runs the row inside the Xnor contract, and the claim breaks, all in one transaction. Its deposit refills the gas helper's tank, so the next catch is free too."

## 1:50 – 2:25 Who pays, and why it stays honest

_Scroll to **Bounties** on the spec page, then open **Plans and roadmap** from the footer._

"Teams that need logic on chain, like an age gate or a vote rule, put a bounty on a spec. When it closes, the smallest circuit still standing wins, and the gate count comes from TapeOut itself. Xnor takes 2.5% when a bounty is funded, capped at 10% in the contract. Checking, catching and learning stay free."

## 2:25 – 2:50 Where it stands

_Back to the public web app. Press **Proof** in the top bar._

"Everything you saw on mainnet is live now. The contract has 33 tests, three of them against live mainnet state, and it launches with about 0.015 OKB. Every address and node is one click away here."

"Xnor. Every answer, checked on X Layer."

_Stop recording._

## After recording

- Trim the start and end. Keep it under 3:00.
- Upload to YouTube as **Unlisted** (or Loom), and paste the link into the form and into the README.
