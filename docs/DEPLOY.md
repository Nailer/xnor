# Launch Xnor on X Layer mainnet

The whole launch, in order. Steps marked **You** are yours. Steps marked **Claude** are commands Claude runs on this computer, and only after you say go. Nothing is spent before that.

## The two wallets

Both were made on this computer for Xnor. Their keys are in `contracts/.env`, which only your user account can read and git never sees. `contracts/.env.example` lists the same settings with empty values, for anyone setting up their own copy.

| Wallet | Address | What it does |
| --- | --- | --- |
| Deployer | `0x0Fe2d56F7cC03832af1212c3922D8138df573495` | Owns the Xnor contract and receives its fee (it is also the treasury). Tapes out the demo circuits, posts the six demo specs, makes the demo claims and funds the two demo bounties. |
| Gas helper | `0xd4EB1C6121F891C4BFf662A38Ae4A5DA4C910462` | Sends row checks for people with no wallet, so judges can catch a wrong claim for free. |

You send OKB to the deployer only. The deployer passes 0.002 OKB on to the gas helper.

## What it costs

Two amounts work. The demo has 5-gate claims that are wrong on purpose, one for each judge who catches one. The seed script makes the second and third of them only while the deployer still holds 0.002 OKB, so the amount you send decides how many there are, and a launch never runs dry halfway.

| What | Send 0.015 OKB: three wrong claims | Send 0.01 OKB: two wrong claims |
| --- | --- | --- |
| TapeOut fee for the demo circuits (0.0013 each) | 5 circuits: 0.0065 | 4 circuits: 0.0052 |
| Deposits on the demo claims (0.0002 each) | 5 claims: 0.001 | 4 claims: 0.0008 |
| The two demo bounties (2 × 0.0005) | 0.001 | 0.001 |
| Gas tank for the gas helper | 0.002 | 0.002 |
| Gas for everything, measured in the rehearsal at 0.02 gwei | 9.9M gas: 0.0002 | 9.2M gas: 0.00018 |
| **Used** | **about 0.0107** | **about 0.0092** |
| **Left over** | about 0.0043 | about 0.0008 |

**Recommended: 0.015 OKB.** Three judges can each catch a claim, and the leftover covers a rise in gas price or a step that has to run twice. Whatever is left comes back to you after judging. Both prices were read from X Layer mainnet on 6 December 2026: `TAPEOUT_FEE` is 0.0013 OKB and gas is 0.02 gwei. Hosting the web app on Vercel is free.

Much of it comes back. Every demo claim belongs to the deployer, so whichever claim wins a bounty after 31 days, the 0.001 OKB returns to the deployer, and the honest claims' deposits can be taken back after that. A wrong claim's deposit goes to whoever catches it. What is truly spent is the tape-outs, the wrong claims' deposits and the gas: about 0.0073 OKB with 0.015, or 0.0058 with 0.01.

The gas tank of 0.002 OKB pays for about 240 catches (327,620 gas each, about 0.0000066 OKB). The helper only pays for a check that catches a wrong row, so nobody can spend the tank on rows that match. It stops by itself at 0.0004 OKB, and anyone can top it up. Every deposit a judge catches without giving an address goes back into the tank.

## 1. You: send the OKB to the deployer

- Address: `0x0Fe2d56F7cC03832af1212c3922D8138df573495`
- Network: **X Layer**. Not Ethereum, not BNB Chain, not OKTC.
- Amount: **0.015 OKB** (or 0.01 OKB for two wrong claims instead of three)

**From the OKX app** (your exchange account):

1. Tap **Assets**, then **Withdraw**.
2. Pick **OKB**, then **On-chain withdrawal**.
3. Paste the address. Check that it starts with `0x0Fe2d56F` and ends with `573495`.
4. Network: pick **X Layer**.
5. Amount: type `0.015`. OKX shows its fee before you confirm.
6. Confirm with your security codes. If OKX asks you to approve a new address, follow its prompts.

**From OKX Wallet** (or any wallet holding OKB on X Layer): open OKB on X Layer, tap **Send**, paste the address, check its start and end, type the amount, confirm.

**Check that it arrived** (about a minute): open
[the deployer on the OKX explorer](https://web3.okx.com/explorer/xlayer/address/0x0Fe2d56F7cC03832af1212c3922D8138df573495). The balance should read the amount you sent.

## 2. You: tell Claude to go

Write: **"Funded. Launch Xnor."**

That one message approves everything in step 3: the OKB spend in the table above, a first commit and the public GitHub repo `jayplume/xnor`, and the public Vercel deploy. To leave any of them out, say which.

## 3. Claude: the launch

Run from `xnor/`. Each step checks the one before it.

| | Step | Command | Spends |
| --- | --- | --- | --- |
| 1 | Check the network is X Layer (chain 196) and the balance arrived | `cast chain-id`, `cast balance` | nothing |
| 2 | Fill the gas helper's tank | `cast send <gas helper> --value 0.002ether` | 0.002 OKB |
| 3 | Deploy Xnor and verify its source on Sourcify | `forge script script/Deploy.s.sol --rpc-url xlayer --broadcast --verify --verifier sourcify` | gas |
| 4 | Tape out the demo circuits, post the six specs, make the claims and fund the two bounties. The extra wrong claims are made only while 0.002 OKB is left | `forge script script/Seed.s.sol --rpc-url xlayer --broadcast --slow` | 0.0085 OKB (three wrong claims) or 0.007 OKB (two) + gas |
| 5 | Write the addresses into the app, the gas helper and the README. The fork rehearsal's `deployments/local*.json` move out of the repo first, so only mainnet addresses are written | `npm run gen` in `web/` | nothing |
| 6 | Run every test and build | `forge test`, `npm test`, `npm run build`, `npm run build:deweb` | nothing |
| 7 | Commit and publish the code. The two contract libraries become git submodules pinned to the versions the contract was built with (OpenZeppelin 5.1.0, forge-std 1.17.0), checked file for file against the copies used | `git init`, `git commit`, `gh repo create jayplume/xnor --public --source . --push` | nothing |
| 8 | Deploy the web app and the gas helper, then set `VITE_APP_URL` and `VITE_REPO_URL` and deploy again, so link previews and the source link work | `vercel deploy --prod` in `web/` | nothing |
| 9 | Fill in the links in the README and SUBMISSION, push, and check every page on mainnet | | nothing |

Steps 3 to 6 were rehearsed on a fork of X Layer mainnet on 6 December 2026, with the same scripts and keys and at mainnet gas prices: first with 0.01 OKB (two wrong claims), then with 0.005 OKB more, when the rerun skipped everything already done and added the third.

Each 5-gate demo claim is wrong on one row out of eight on purpose, and the contract checks one random row when it is made. One time in eight that row is the wrong one and the claim is refused (`RowDiffers`): at most a little gas is spent. With three wrong claims this happens about one launch in three. Claude runs step 4 again: it skips everything already done and tries the claim in a new block.

## 4. You: give the gas helper its key on Vercel

The gas helper signs with its own key, and that key goes into Vercel by your hand only.

1. Open Terminal. Type `cd` and a space, drag the `xnor` folder from Finder into the Terminal window, and press Enter.
2. Paste this line and press Enter. Nothing appears: the key is now copied, without being shown.
   ```bash
   grep '^RELAYER_PRIVATE_KEY=' contracts/.env | cut -d= -f2- | tr -d '\n' | pbcopy
   ```
3. Go to [vercel.com](https://vercel.com), open the project Claude names in step 8, then **Settings**, then **Environment Variables**.
4. Key: `RELAYER_PRIVATE_KEY`. Value: press Cmd + V. Environment: **Production** only. If there is a **Sensitive** switch, turn it on.
5. Press **Save**.
6. Clear your clipboard, so the key does not stay there:
   ```bash
   pbcopy < /dev/null
   ```
7. Tell Claude **"Key added."** Claude deploys again (a deployment only sees the keys that existed when it was built) and checks that `/api/relay` on the app answers `"ok": true`.

## 5. You: try it like a judge

Open the web app in a private window and follow "Try it in one minute" in the [README](../README.md). Leave the 5-gate claims for the judges: catching one is the best part of their minute. If you want to see a catch before then, use the catch-it game in **Learn**.

## 6. You: record the video and send the form

- Video: follow [DEMO.md](DEMO.md) and upload it to YouTube as **Unlisted**.
- Form: paste the answers from [SUBMISSION.md](SUBMISSION.md). Its links and IDs are filled in by the last launch step.
- Deadline: **December 7, 2026, 23:59 UTC.**

## After judging

- **Settle the demo bounties.** They close 30 days after launch, and can be settled one day later. Ask Claude "Settle the Xnor bounties": anyone may send `settle`, and since every demo claim is the deployer's, the 0.001 OKB comes back to it.
- **Take the deposits back** after that: two `withdrawDeposit` calls from the deployer for the honest claims (0.0004 OKB), and one for each wrong claim nobody caught.
- **Get the leftover OKB back.** Give Claude your own X Layer address, and it sends back what is left in both wallets.
- **Optional: store the app on X Layer (DeWEB).** The on-chain build is ready (`npm run build:deweb` passes the gateway's checks). Opening a site container costs 0.08 OKB plus gas, so it waits until you decide it is worth it.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| The OKB has not arrived after 10 minutes | Check the network was X Layer. In the OKX app, **Assets**, then **History**, shows the withdrawal's status. |
| You sent it on another network | Tell Claude which one. The deployer key controls the same address on every EVM network, so the OKB is not lost, but moving it costs gas on that network. |
| Step 4 stopped with `RowDiffers` | Expected one time in eight for each wrong claim. Claude runs step 4 again. |
| Step 4 says "Not enough OKB left for another wrong claim: skipped." | Fine: the launch has one wrong claim fewer. To add it later, send 0.002 OKB more to the deployer and ask Claude to run step 4 again. |
| A Foundry step stopped halfway | Claude runs it again. The seed script looks on chain for each of its earlier results and does only what is missing. The deploy script refuses to run a second time (`REDEPLOY=true` overrides that on purpose). |
| Vercel's command line cannot connect | On this network `api.vercel.com`'s usual address (76.76.21.21) times out while Vercel's other edge addresses answer. Claude runs the CLI with a small Node preload that connects to one of those; TLS is still checked against api.vercel.com. |
| `/api/relay` says "The gas helper is not configured." | The key is missing from Production, or the deployment is older than the key. Redo step 4. |
| `/api/relay` says "The gas helper’s tank is empty." | Send 0.002 OKB or more on X Layer to the gas helper, `0xd4EB1C6121F891C4BFf662A38Ae4A5DA4C910462`. |
