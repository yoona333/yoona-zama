// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, externalEuint64, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {SepoliaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ConfidentialFungibleToken} from "@openzeppelin/confidential-contracts/token/ConfidentialFungibleToken.sol";
import {
    IConfidentialFungibleToken
} from "@openzeppelin/confidential-contracts/interfaces/IConfidentialFungibleToken.sol";
import {IERC20} from "@openzeppelin/contracts/interfaces/IERC20.sol";

contract ConfidentialFungibleTokenMintableBurnable is ConfidentialFungibleToken, Ownable, SepoliaConfig {
    using FHE for *;
    mapping(uint256 requestId => address) private _receivers;
    IConfidentialFungibleToken private _fromToken;
    IERC20 private _toToken;

    // 🔧 新增: 操作员管理
    mapping(address => uint256) private _operators; // address => expiry timestamp

    // 🔧 新增: 调试事件
    event DebugCFT(string step, uint256 value);
    event DebugCFTError(string step, string error);

    // 🔧 新增: 操作员管理函数
    function setOperator(address operator, uint256 expiry) external {
        require(msg.sender == owner(), "Only owner can set operator");
        _operators[operator] = expiry;
    }

    function isOperator(address operator, address token) public view override returns (bool) {
        return _operators[operator] > block.timestamp;
    }

    constructor(
        address owner,
        string memory name,
        string memory symbol,
        string memory uri
    ) ConfidentialFungibleToken(name, symbol, uri) Ownable(owner) {}

    function mint(address to, externalEuint64 amount, bytes memory inputProof) public {
        emit DebugCFT("Step1_Start", 0);
        emit DebugCFT("Step1a_to_address", uint256(uint160(to)));
        emit DebugCFT("Step1b_inputProof_length", inputProof.length);

        // 🔧 新增: 详细参数验证
        require(to != address(0), "Invalid to address");
        require(inputProof.length > 0, "InputProof cannot be empty");

        // 🔧 修复: 检查调用者是否为 owner 或 operator
        // 由于 Wrapper 是 owner，Router 是 operator，所以这里应该允许 owner 和 operator 调用
        emit DebugCFT("Step2_OwnerCheck_start", 0);
        emit DebugCFT("Step2a_msg_sender", uint256(uint160(msg.sender)));
        emit DebugCFT("Step2b_owner", uint256(uint160(owner())));
        require(msg.sender == owner() || isOperator(msg.sender, address(this)), "Only owner or operator can mint");
        emit DebugCFT("Step2_OwnerCheck", 0);

        emit DebugCFT("Step3_FromExternal", 0);
        emit DebugCFT("Step3a_InputProofLength", inputProof.length);
        emit DebugCFT("Step3b_AmountLength", 32); // externalEuint64 是 32 字节

        // 🔧 修复: 直接调用 FHE.fromExternal，不使用 try-catch
        emit DebugCFT("Step4_FromExternal_call_start", 0);
        euint64 minted = FHE.fromExternal(amount, inputProof);
        emit DebugCFT("Step4_FromExternalDone", 0);

        // 🔧 修复: 授权合约本身操作这个密文
        emit DebugCFT("Step5_AllowThis_start", 0);
        FHE.allowThis(minted);
        emit DebugCFT("Step5_AllowThis", 0);

        // 🔧 修复: 授权接收者操作这个密文
        emit DebugCFT("Step6_AllowTo_start", 0);
        FHE.allow(minted, to);
        emit DebugCFT("Step6_AllowTo", 0);

        // 🔧 新增: 授权 msg.sender (Wrapper) 操作这个密文
        // 确保 Wrapper 可以验证授权
        emit DebugCFT("Step7_AllowSender_start", 0);
        FHE.allow(minted, msg.sender);
        emit DebugCFT("Step7_AllowSender", 0);

        FHE.allowTransient(minted, msg.sender);

        // 执行 mint 操作
        emit DebugCFT("Step8_Mint_start", 0);
        _mint(to, minted);
        emit DebugCFT("Step8_Complete", 0);
    }

    function burn(address from, externalEuint64 amount, bytes memory inputProof) public {
        euint64 burned = FHE.fromExternal(amount, inputProof);

        // 授权合约本身操作这个密文
        FHE.allowThis(burned);

        // 授权发送者操作这个密文
        FHE.allow(burned, from);

        // 执行 burn 操作
        _burn(from, burned);
    }

    function swapConfidentialForConfidential(
        IConfidentialFungibleToken fromToken,
        IConfidentialFungibleToken toToken,
        externalEuint64 amountInput,
        bytes calldata inputProof
    ) public virtual {
        require(fromToken.isOperator(msg.sender, address(this)));

        euint64 amount = FHE.fromExternal(amountInput, inputProof);

        FHE.allowTransient(amount, address(fromToken));
        euint64 amountTransferred = fromToken.confidentialTransferFrom(msg.sender, address(this), amount);

        FHE.allowTransient(amountTransferred, address(toToken));
        toToken.confidentialTransfer(msg.sender, amountTransferred);
    }
}
