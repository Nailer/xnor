// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ITapeCircuits, ITapeFactory} from "./interfaces/ITapeOut.sol";
import {SSTORE2} from "./lib/SSTORE2.sol";

/// @title Xnor: proves TapeOut circuits equal their spec, and pays the smallest one.
/// @notice A spec is an answer sheet stored on chain: for every input row, the exact outputs wanted.
/// Anyone who owns a TapeOut circuit on X Layer can claim it matches a spec by putting down a deposit.
/// Anyone can check any row of a claim: this contract runs the circuit through its own TapeOut processor (`eval`)
/// and compares the answer with the spec. A row that differs breaks the claim and pays its deposit to the checker.
/// A bounty on a spec goes to the smallest claim (fewest gates) still standing when its catch window ends.
contract Xnor is Ownable2Step, ReentrancyGuard {
    // ───────────── Limits ─────────────

    uint256 public constant MAX_IN = 12; // 4,096 rows
    uint256 public constant MAX_OUT = 32; // 4 bytes per row
    uint256 public constant MAX_NAME = 64;
    uint256 public constant MAX_SOURCE = 4096;
    uint256 public constant MAX_FEE_BPS = 1000;
    uint256 public constant MAX_MIN_DEPOSIT = 10 ether;
    /// @notice Gas given to every `eval`. A check always forwards exactly this much, so a caller cannot make a
    /// correct circuit look wrong by starving it, and a circuit that needs more cannot be claimed.
    uint256 public constant EVAL_GAS = 6_000_000;
    /// @notice Time after a bounty's deadline in which anyone can still catch a wrong claim before it is paid.
    uint256 public constant CATCH_WINDOW = 1 days;
    /// @notice A deposit stays at stake at least this long.
    uint256 public constant DEPOSIT_LOCK = 3 days;
    uint256 public constant MIN_BOUNTY_TIME = 1 hours;
    uint256 public constant MAX_BOUNTY_TIME = 90 days;
    /// @dev Gas for pushing OKB to a winner, sponsor or checker. Enough for smart-account wallets; a wallet that
    /// needs more (or refuses) is credited instead and pulls the money with `withdrawOwed`.
    uint256 internal constant PAY_GAS = 60_000;

    /// @notice TapeOut's processor factory: only processors it lists can be claimed.
    ITapeFactory public immutable factory;

    uint256 public feeBps;
    address public treasury;
    uint256 public minDeposit;

    enum Status {
        None,
        Active,
        Broken,
        Withdrawn
    }

    struct Spec {
        address table; // SSTORE2 pointer: 2^nIn rows of ceil(nOut/8) bytes, LSB first (TAP-02 §5)
        uint8 nIn;
        uint8 nOut;
        uint40 createdAt;
        uint32 blockNumber; // where it was posted: a one-block log query finds its transaction
        address author;
        address source; // SSTORE2 pointer to the readable logic the sheet was made from; zero when none
        bytes32 tableHash;
        string name;
    }

    struct Claim {
        uint256 specId;
        address cpu;
        uint64 circuitId;
        address claimant;
        uint96 deposit;
        uint32 gates;
        uint40 createdAt;
        Status status;
        uint32 checks; // rows checked on chain that matched
        uint32 blockNumber; // where it was made
        uint32 closedBlock; // where it broke or was withdrawn; 0 while it stands
        uint16 brokenRow; // the input row whose answer differed
    }

    struct Bounty {
        uint256 specId;
        address sponsor;
        uint96 reward;
        uint40 deadline;
        bool settled;
        uint32 blockNumber; // where it was funded
        uint32 settledBlock;
        uint64 winner; // claim id, 0 = none
    }

    uint256 public specCount;
    uint256 public claimCount;
    uint256 public bountyCount;

    /// @notice Running totals, so anyone can read the market's numbers without an indexer. (X Layer's public
    /// nodes answer log queries of at most 100 blocks; every record also keeps the block it was written in.)
    uint256 public rowsChecked; // rows this contract ran through TapeOut `eval`, spot checks included
    uint256 public claimsBroken;
    uint256 public paidToCheckers; // deposits of broken claims
    uint256 public paidToWinners; // bounty rewards paid to winning claims

    mapping(uint256 => Spec) internal _specs;
    mapping(uint256 => Claim) internal _claims;
    mapping(uint256 => Bounty) internal _bounties;
    /// @notice keccak256(nIn, nOut, tableHash) => spec id: one spec per answer sheet.
    mapping(bytes32 => uint256) public specIdOf;
    /// @notice keccak256(specId, cpu, circuitId) => claim id: one claim per circuit per spec.
    mapping(bytes32 => uint256) public claimIdOf;
    mapping(uint256 => uint256[]) internal _claimsOf; // every claim ever made on a spec
    /// @dev Standing claims only: broken and withdrawn claims leave it. There is no cap, so nobody can fill a spec
    /// and keep smaller circuits out. Settling scans this list (about 5,000 gas per claim; see `settle`).
    mapping(uint256 => uint256[]) internal _activeOf;
    mapping(uint256 => uint256) internal _activeIndex; // claim id => position in _activeOf + 1
    mapping(uint256 => uint256[]) internal _bountiesOf;
    /// @notice Payouts that could not be pushed, waiting to be pulled with `withdrawOwed`.
    mapping(address => uint256) public owed;

    // ───────────── Errors ─────────────

    error BadPins();
    error BadName();
    error SourceTooLong();
    error BadTable();
    error SpecExists(uint256 specId);
    error NoSpec();
    error NoClaim();
    error NoBounty();
    error BadDeadline();
    error NoReward();
    error TooMuch();
    error DepositTooLow(uint256 minDeposit);
    error AlreadyClaimed(uint256 claimId);
    error NotTapeOutProcessor();
    error PinMismatch(uint32 nIn, uint32 nOut);
    error HasState();
    error NotCircuitOwner();
    error RowDiffers(uint256 row);
    error BadRow();
    error NotActive();
    error NotClaimant();
    error Locked(uint256 until);
    error CatchWindowOpen(uint256 until);
    error Settled();
    error NotEnoughGas();
    error NothingOwed();
    error PaymentFailed();
    error FeeTooHigh();
    error ZeroAddress();

    // ───────────── Events ─────────────

    event SpecPosted(
        uint256 indexed specId,
        address indexed author,
        uint8 nIn,
        uint8 nOut,
        bytes32 tableHash,
        address table,
        string name,
        string source
    );
    event BountyFunded(
        uint256 indexed bountyId,
        uint256 indexed specId,
        address indexed sponsor,
        uint256 reward,
        uint256 fee,
        uint40 deadline
    );
    event Claimed(
        uint256 indexed claimId,
        uint256 indexed specId,
        address indexed claimant,
        address cpu,
        uint256 circuitId,
        uint256 deposit,
        uint32 gates,
        uint256 row
    );
    event RowChecked(uint256 indexed claimId, address indexed checker, uint256 row);
    event ClaimBroken(
        uint256 indexed claimId,
        address indexed checker,
        address beneficiary,
        uint256 row,
        bytes expected,
        bytes actual,
        uint256 amount
    );
    event DepositWithdrawn(uint256 indexed claimId, address indexed claimant, uint256 amount);
    event BountySettled(uint256 indexed bountyId, uint256 indexed winner, address recipient, uint256 amount);
    event PaymentOwed(address indexed to, uint256 amount);
    event OwedWithdrawn(address indexed to, uint256 amount);
    event FeeSet(uint256 bps);
    event TreasurySet(address treasury);
    event MinDepositSet(uint256 minDeposit);

    constructor(ITapeFactory factory_, address owner_, address treasury_, uint256 feeBps_, uint256 minDeposit_)
        Ownable(owner_)
    {
        if (address(factory_) == address(0) || treasury_ == address(0)) revert ZeroAddress();
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        if (minDeposit_ > MAX_MIN_DEPOSIT) revert TooMuch();
        factory = factory_;
        treasury = treasury_;
        feeBps = feeBps_;
        minDeposit = minDeposit_;
    }

    // ───────────── Specs ─────────────

    /// @notice Store an answer sheet on chain. `table` holds 2^nIn rows of ceil(nOut/8) bytes; row r is the output
    /// wanted when input bit i is (r >> i) & 1. Unused high bits of each row must be zero. `source` is the
    /// human-readable logic the sheet was made from; it is stored too (see `sourceOf`), so anyone can rebuild the
    /// sheet from it.
    function postSpec(string calldata name, string calldata source, uint8 nIn, uint8 nOut, bytes calldata table)
        external
        returns (uint256 specId)
    {
        bytes32 tableHash = _checkSheet(name, source, nIn, nOut, table);
        bytes32 key = keccak256(abi.encode(nIn, nOut, tableHash));
        uint256 existing = specIdOf[key];
        if (existing != 0) revert SpecExists(existing);

        specId = ++specCount;
        specIdOf[key] = specId;
        Spec storage s = _specs[specId];
        s.table = SSTORE2.write(table);
        s.nIn = nIn;
        s.nOut = nOut;
        s.createdAt = uint40(block.timestamp);
        s.blockNumber = _blockNumber();
        s.author = msg.sender;
        if (bytes(source).length != 0) s.source = SSTORE2.write(bytes(source));
        s.tableHash = tableHash;
        s.name = name;
        _emitPosted(specId, s, name, source);
    }

    // ───────────── Bounties ─────────────

    /// @notice Put OKB on a spec. After `deadline` plus the catch window, the smallest standing claim made by the
    /// deadline wins it; with none, it goes back to the sponsor. The platform fee is taken now.
    function fundBounty(uint256 specId, uint40 deadline) external payable nonReentrant returns (uint256 bountyId) {
        if (_specs[specId].table == address(0)) revert NoSpec();
        if (deadline < block.timestamp + MIN_BOUNTY_TIME || deadline > block.timestamp + MAX_BOUNTY_TIME) {
            revert BadDeadline();
        }
        uint256 fee = (msg.value * feeBps) / 10_000;
        uint256 reward = msg.value - fee;
        if (reward == 0) revert NoReward();
        if (reward > type(uint96).max) revert TooMuch();

        bountyId = ++bountyCount;
        _bounties[bountyId] = Bounty({
            specId: specId,
            sponsor: msg.sender,
            // forge-lint: disable-next-line(unsafe-typecast)
            reward: uint96(reward), // checked above
            deadline: deadline,
            settled: false,
            blockNumber: _blockNumber(),
            settledBlock: 0,
            winner: 0
        });
        _bountiesOf[specId].push(bountyId);
        emit BountyFunded(bountyId, specId, msg.sender, reward, fee, deadline);
        _pay(treasury, fee);
    }

    // ───────────── Claims ─────────────

    /// @notice Claim that circuit `circuitId` of TapeOut processor `cpu` gives exactly the answers of spec `specId`.
    /// The caller must own the circuit, and one random row is checked on chain right away.
    function claim(uint256 specId, address cpu, uint256 circuitId)
        external
        payable
        nonReentrant
        returns (uint256 claimId)
    {
        Spec storage s = _specs[specId];
        if (s.table == address(0)) revert NoSpec();
        if (msg.value < minDeposit) revert DepositTooLow(minDeposit);
        if (msg.value > type(uint96).max || circuitId > type(uint64).max) revert TooMuch();
        bytes32 key = keccak256(abi.encode(specId, cpu, circuitId));
        if (claimIdOf[key] != 0) revert AlreadyClaimed(claimIdOf[key]);
        if (!factory.isCPU(cpu)) revert NotTapeOutProcessor();

        (uint32 nIn, uint32 nOut, uint32 nState, uint32 gates) = ITapeCircuits(cpu).circuitInfo(circuitId);
        if (nIn != s.nIn || nOut != s.nOut) revert PinMismatch(nIn, nOut);
        if (nState != 0) revert HasState();
        if (ITapeCircuits(cpu).ownerOf(circuitId) != msg.sender) revert NotCircuitOwner();

        claimId = ++claimCount;
        uint256 row = _randomRow(s.nIn, claimId);
        (bool holds,,) = _rowMatches(s, cpu, circuitId, row);
        if (!holds) revert RowDiffers(row);
        ++rowsChecked;

        _claims[claimId] = Claim({
            specId: specId,
            cpu: cpu,
            // forge-lint: disable-next-line(unsafe-typecast)
            circuitId: uint64(circuitId), // checked above
            claimant: msg.sender,
            deposit: uint96(msg.value),
            gates: gates,
            createdAt: uint40(block.timestamp),
            status: Status.Active,
            checks: 1,
            blockNumber: _blockNumber(),
            closedBlock: 0,
            brokenRow: 0
        });
        claimIdOf[key] = claimId;
        _claimsOf[specId].push(claimId);
        _activeOf[specId].push(claimId);
        _activeIndex[claimId] = _activeOf[specId].length;
        emit Claimed(claimId, specId, msg.sender, cpu, circuitId, msg.value, gates, row);
    }

    /// @notice Check one row of a standing claim on chain. If the circuit's answer differs from the spec, the claim
    /// breaks and its deposit goes to `beneficiary` (the caller when zero). Returns whether the row matched.
    function check(uint256 claimId, uint256 row, address beneficiary) external nonReentrant returns (bool holds) {
        Claim storage c = _claims[claimId];
        if (c.status != Status.Active) revert NotActive();
        Spec storage s = _specs[c.specId];
        if (row >> s.nIn != 0) revert BadRow();

        bytes memory expected;
        bytes memory actual;
        (holds, expected, actual) = _rowMatches(s, c.cpu, c.circuitId, row);
        ++rowsChecked;
        if (holds) {
            unchecked {
                c.checks += 1;
            }
            emit RowChecked(claimId, msg.sender, row);
        } else {
            _break(claimId, row, beneficiary == address(0) ? msg.sender : beneficiary, expected, actual);
        }
    }

    /// @notice Take a deposit back once it has been at stake for `DEPOSIT_LOCK`. The claim stops standing, so it
    /// can no longer win bounties.
    function withdrawDeposit(uint256 claimId) external nonReentrant {
        Claim storage c = _claims[claimId];
        if (c.claimant != msg.sender) revert NotClaimant();
        if (c.status != Status.Active) revert NotActive();
        uint256 until = uint256(c.createdAt) + DEPOSIT_LOCK;
        if (block.timestamp < until) revert Locked(until);
        uint256 amount = c.deposit;
        c.deposit = 0;
        c.status = Status.Withdrawn;
        c.closedBlock = _blockNumber();
        _removeActive(c.specId, claimId);
        emit DepositWithdrawn(claimId, msg.sender, amount);
        _pay(msg.sender, amount);
    }

    // ───────────── Settling ─────────────

    /// @notice Pay a bounty once its catch window is over. The smallest standing claim made by the deadline wins
    /// (earliest on a tie). One random row of the winner is checked first; a wrong winner breaks, its deposit goes
    /// to the caller, and the next one is tried.
    /// @dev Finding the winner reads every standing claim on the spec, about 5,000 gas each (measured in
    /// `test_Settle_ManyClaimsStillSettle`). One of X Layer's 210,000,000-gas blocks fits a settle over about 40,000
    /// standing claims, and each one costs its maker a TapeOut fee and a locked deposit.
    function settle(uint256 bountyId) external nonReentrant returns (uint256 winner) {
        Bounty storage b = _bounties[bountyId];
        if (b.sponsor == address(0)) revert NoBounty();
        if (b.settled) revert Settled();
        uint256 until = uint256(b.deadline) + CATCH_WINDOW;
        if (block.timestamp < until) revert CatchWindowOpen(until);
        b.settled = true;

        Spec storage s = _specs[b.specId];
        while (true) {
            uint256 best = _leader(b.specId, b.deadline);
            if (best == 0) break;
            Claim storage c = _claims[best];
            uint256 row = _randomRow(s.nIn, bountyId ^ (best << 128));
            (bool holds, bytes memory expected, bytes memory actual) = _rowMatches(s, c.cpu, c.circuitId, row);
            ++rowsChecked;
            if (holds) {
                winner = best;
                break;
            }
            _break(best, row, msg.sender, expected, actual);
        }

        // forge-lint: disable-next-line(unsafe-typecast)
        b.winner = uint64(winner); // claim ids count up from 1
        b.settledBlock = _blockNumber();
        if (winner != 0) paidToWinners += b.reward;
        address to = winner == 0 ? b.sponsor : _claims[winner].claimant;
        emit BountySettled(bountyId, winner, to, b.reward);
        _pay(to, b.reward);
    }

    /// @notice Pull a payout that could not be pushed.
    function withdrawOwed() external nonReentrant {
        uint256 amount = owed[msg.sender];
        if (amount == 0) revert NothingOwed();
        owed[msg.sender] = 0;
        emit OwedWithdrawn(msg.sender, amount);
        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert PaymentFailed();
    }

    // ───────────── Views ─────────────

    function getSpec(uint256 specId) external view returns (Spec memory) {
        return _specs[specId];
    }

    function getClaim(uint256 claimId) external view returns (Claim memory) {
        return _claims[claimId];
    }

    function getBounty(uint256 bountyId) external view returns (Bounty memory) {
        return _bounties[bountyId];
    }

    /// @notice The answer sheet row the spec wants for input row `row`.
    function rowOf(uint256 specId, uint256 row) external view returns (bytes memory) {
        Spec storage s = _specs[specId];
        if (s.table == address(0)) revert NoSpec();
        if (row >> s.nIn != 0) revert BadRow();
        uint256 rb = (uint256(s.nOut) + 7) >> 3;
        return SSTORE2.readRange(s.table, row * rb, rb);
    }

    /// @notice The readable logic a spec was made from (empty when none was given).
    function sourceOf(uint256 specId) external view returns (string memory) {
        Spec storage s = _specs[specId];
        if (s.table == address(0)) revert NoSpec();
        return s.source == address(0) ? "" : string(SSTORE2.read(s.source));
    }

    /// @notice The whole answer sheet.
    function tableOf(uint256 specId) external view returns (bytes memory) {
        Spec storage s = _specs[specId];
        if (s.table == address(0)) revert NoSpec();
        return SSTORE2.read(s.table);
    }

    function claimsOf(uint256 specId) external view returns (uint256[] memory) {
        return _claimsOf[specId];
    }

    function activeClaimsOf(uint256 specId) external view returns (uint256[] memory) {
        return _activeOf[specId];
    }

    function bountiesOf(uint256 specId) external view returns (uint256[] memory) {
        return _bountiesOf[specId];
    }

    /// @notice Whether a standing claim says circuit (`cpu`, `circuitId`) matches spec `specId`. Apps can require
    /// this before they trust a circuit.
    function matches(uint256 specId, address cpu, uint256 circuitId) external view returns (bool, uint256 claimId) {
        claimId = claimIdOf[keccak256(abi.encode(specId, cpu, circuitId))];
        return (claimId != 0 && _claims[claimId].status == Status.Active, claimId);
    }

    /// @notice The claim that would win bounty `bountyId` if it settled now (before its random row check).
    function leaderOf(uint256 bountyId) external view returns (uint256) {
        Bounty storage b = _bounties[bountyId];
        if (b.sponsor == address(0)) revert NoBounty();
        if (b.settled) return b.winner;
        return _leader(b.specId, b.deadline);
    }

    /// @notice Input row `row` packed as TapeOut expects: input i is bit (i mod 8) of byte (i / 8).
    function packRow(uint256 nIn, uint256 row) public pure returns (bytes memory packed) {
        uint256 n = (nIn + 7) >> 3;
        packed = new bytes(n);
        for (uint256 i; i < n; ++i) {
            // forge-lint: disable-next-line(unsafe-typecast)
            packed[i] = bytes1(uint8(row >> (8 * i))); // byte i of the row, on purpose
        }
    }

    // ───────────── Owner ─────────────

    function setFee(uint256 bps) external onlyOwner {
        if (bps > MAX_FEE_BPS) revert FeeTooHigh();
        feeBps = bps;
        emit FeeSet(bps);
    }

    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
        emit TreasurySet(treasury_);
    }

    function setMinDeposit(uint256 minDeposit_) external onlyOwner {
        if (minDeposit_ > MAX_MIN_DEPOSIT) revert TooMuch();
        minDeposit = minDeposit_;
        emit MinDepositSet(minDeposit_);
    }

    // ───────────── Internals ─────────────

    /// @dev Checks pins, name, source and answer sheet shape; returns the sheet's hash.
    function _checkSheet(string calldata name, string calldata source, uint8 nIn, uint8 nOut, bytes calldata table)
        internal
        pure
        returns (bytes32)
    {
        if (nIn == 0 || nIn > MAX_IN || nOut == 0 || nOut > MAX_OUT) revert BadPins();
        if (bytes(name).length == 0 || bytes(name).length > MAX_NAME) revert BadName();
        if (bytes(source).length > MAX_SOURCE) revert SourceTooLong();
        uint256 rb = (uint256(nOut) + 7) >> 3;
        if (table.length != (uint256(1) << nIn) * rb) revert BadTable();
        uint256 spare = uint256(nOut) & 7;
        if (spare != 0) {
            // forge-lint: disable-next-line(unsafe-typecast,incorrect-shift)
            uint8 mask = uint8(0xff << spare); // the unused high bits of the last byte
            for (uint256 i = rb - 1; i < table.length; i += rb) {
                if (uint8(table[i]) & mask != 0) revert BadTable();
            }
        }
        return keccak256(table);
    }

    function _emitPosted(uint256 specId, Spec storage s, string calldata name, string calldata source) internal {
        emit SpecPosted(specId, s.author, s.nIn, s.nOut, s.tableHash, s.table, name, source);
    }

    /// @dev Runs the circuit on `row` through its own processor with exactly EVAL_GAS and compares the packed
    /// answer with the spec's row. Fails closed: a revert, a malformed answer or a wrong length counts as different.
    function _rowMatches(Spec storage s, address cpu, uint256 circuitId, uint256 row)
        internal
        view
        returns (bool holds, bytes memory expected, bytes memory actual)
    {
        uint256 rb = (uint256(s.nOut) + 7) >> 3;
        expected = SSTORE2.readRange(s.table, row * rb, rb);
        bytes memory input = packRow(s.nIn, row);
        // The callee gets min(EVAL_GAS, 63/64 of what is left): make sure that is all of EVAL_GAS.
        if (gasleft() < (EVAL_GAS * 64) / 63 + 30_000) revert NotEnoughGas();
        (bool ok, bytes memory ret) =
            cpu.staticcall{gas: EVAL_GAS}(abi.encodeCall(ITapeCircuits.eval, (circuitId, input)));
        if (!ok) return (false, expected, actual);
        bool valid;
        (valid, actual) = _decodeBytes(ret);
        holds = valid && actual.length == rb && keccak256(actual) == keccak256(expected);
    }

    /// @dev ABI-decodes a single `bytes` return value without reverting on malformed data.
    function _decodeBytes(bytes memory ret) internal pure returns (bool, bytes memory out) {
        if (ret.length < 64) return (false, out);
        uint256 offset;
        uint256 len;
        assembly ("memory-safe") {
            offset := mload(add(ret, 0x20))
            len := mload(add(ret, 0x40))
        }
        if (offset != 0x20 || len > ret.length - 64) return (false, out);
        out = new bytes(len);
        for (uint256 i; i < len; ++i) {
            out[i] = ret[64 + i];
        }
        return (true, out);
    }

    /// @dev The smallest standing claim on `specId` made by `deadline`; the earliest wins a tie. 0 when none.
    function _leader(uint256 specId, uint40 deadline) internal view returns (uint256 best) {
        uint256[] storage active = _activeOf[specId];
        uint256 bestGates = type(uint256).max;
        uint256 n = active.length;
        for (uint256 i; i < n; ++i) {
            uint256 id = active[i];
            Claim storage c = _claims[id];
            if (c.createdAt > deadline) continue;
            if (c.gates < bestGates || (c.gates == bestGates && id < best)) {
                best = id;
                bestGates = c.gates;
            }
        }
    }

    function _break(uint256 claimId, uint256 row, address to, bytes memory expected, bytes memory actual) internal {
        Claim storage c = _claims[claimId];
        uint256 amount = c.deposit;
        c.deposit = 0;
        c.status = Status.Broken;
        c.closedBlock = _blockNumber();
        // forge-lint: disable-next-line(unsafe-typecast)
        c.brokenRow = uint16(row); // row < 2^MAX_IN
        ++claimsBroken;
        paidToCheckers += amount;
        _removeActive(c.specId, claimId);
        emit ClaimBroken(claimId, msg.sender, to, row, expected, actual, amount);
        _pay(to, amount);
    }

    function _removeActive(uint256 specId, uint256 claimId) internal {
        uint256 pos = _activeIndex[claimId];
        if (pos == 0) return;
        uint256[] storage active = _activeOf[specId];
        uint256 last = active[active.length - 1];
        active[pos - 1] = last;
        _activeIndex[last] = pos;
        active.pop();
        delete _activeIndex[claimId];
    }

    /// @dev X Layer makes about one block a second, so a uint32 block number lasts over a century.
    function _blockNumber() internal view returns (uint32) {
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint32(block.number);
    }

    /// @dev A row picked from the beacon randomness, for spot checks the caller cannot choose.
    function _randomRow(uint256 nIn, uint256 salt) internal view returns (uint256) {
        return uint256(keccak256(abi.encode(block.prevrandao, block.number, salt, address(this)))) % (uint256(1) << nIn);
    }

    /// @dev Push OKB; a wallet that refuses (or needs more than PAY_GAS) is credited in `owed` instead.
    function _pay(address to, uint256 amount) internal {
        if (amount == 0) return;
        (bool ok,) = to.call{value: amount, gas: PAY_GAS}("");
        if (!ok) {
            owed[to] += amount;
            emit PaymentOwed(to, amount);
        }
    }
}
