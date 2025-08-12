// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SafeERC20, IERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ConfidentialFungibleTokenMintableBurnable, euint64} from "./ConfidentialFungibleTokenMintableBurnable.sol";
import {FHE, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {SepoliaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

contract ERC20ToCFTWrapper is SepoliaConfig {
    using SafeERC20 for IERC20;

    IERC20 public immutable underlying;
    ConfidentialFungibleTokenMintableBurnable public immutable cftToken;
    uint64 public immutable rate;

    // 事件
    event Wrapped(address indexed from, address indexed to, uint256 erc20Amount, uint64 cftAmount);
    event Unwrapped(address indexed from, address indexed to, uint64 cftAmount, uint256 erc20Amount);

    // 🔧 新增: 调试事件
    event DebugWrapper(string step, uint256 value);
    event DebugWrapperError(string step, string error);

    constructor(IERC20 _underlying, ConfidentialFungibleTokenMintableBurnable _cftToken, uint64 _rate) {
        require(_rate > 0, "Rate must be greater than 0");
        underlying = _underlying;
        cftToken = _cftToken;
        rate = _rate;
    }

    function wrapFrom(
        address from, //Alice
        address to, //router
        uint256 amount, //代币数量
        externalEuint64 cftAmount, //wrapper 对 加密的amount 的授权数量
        bytes calldata proof // wrapper 对 加密的amount 的授权证明
    ) external {
        emit DebugWrapper("Step1_Start", 0);
        emit DebugWrapper("Step1a_from", uint256(uint160(from)));
        emit DebugWrapper("Step1b_to", uint256(uint160(to)));
        emit DebugWrapper("Step1c_amount", amount);
        emit DebugWrapper("Step1d_proof_length", proof.length);

        // 参数验证
        require(amount > 0, "Amount must be greater than 0");
        require(from != address(0), "Invalid from address");
        require(to != address(0), "Invalid to address");
        require(proof.length > 0, "Proof cannot be empty");
        require(underlying.balanceOf(from) >= amount, "Insufficient balance");
        require(underlying.allowance(from, address(this)) >= amount, "Insufficient allowance");

        emit DebugWrapper("Step2_Validation", 0);

        // 转移 ERC20 代币到 Wrapper
        underlying.safeTransferFrom(from, address(this), amount);
        emit DebugWrapper("Step3_Transfer", 0);

        // 铸造 CFT 代币，使用传入的加密数量
        emit DebugWrapper("Step4_Mint_start", 0);
        emit DebugWrapper("Step4a_cftToken_address", uint256(uint160(address(cftToken))));
        emit DebugWrapper("Step4b_to_address", uint256(uint160(to)));
        emit DebugWrapper("Step4c_proof_length", proof.length);

        try cftToken.mint(to, cftAmount, proof) {
            // 铸造成功
            emit DebugWrapper("Step5_Mint_success", 0);
        } catch Error(string memory reason) {
            emit DebugWrapperError("Step6_MintFailed", reason);
            revert(string(abi.encodePacked("Mint failed: ", reason)));
        } catch (bytes memory lowLevelData) {
            emit DebugWrapperError("Step6_MintFailed", "Unknown error with low level data");
            revert("Mint failed with unknown error");
        }

        emit Wrapped(from, to, amount, 0);
    }

    // 🔧 新增: 参考 OpenZeppelin 的简单 wrap 方法
    function wrap(address to, uint256 amount) public virtual {
        require(to != address(0), "Invalid to address");
        require(amount > 0, "Amount must be greater than 0");

        // 计算可转移的数量（去除余数）
        uint256 transferable = amount - (amount % rate);
        require(transferable > 0, "Transferable amount must be greater than 0");

        // 转移 ERC20 代币到 Wrapper
        underlying.safeTransferFrom(msg.sender, address(this), transferable);

        // 计算 CFT 数量
        uint64 cftAmount = uint64(transferable / rate);

        // 铸造 CFT 代币给接收者
        cftToken.mint(to, externalEuint64.wrap(bytes32(uint256(cftAmount))), "");

        emit Wrapped(msg.sender, to, transferable, cftAmount);
    }

    // 🔧 新增: 参考 OpenZeppelin 的简单 unwrap 方法
    function unwrap(address to, uint64 cftAmount) public virtual {
        require(to != address(0), "Invalid to address");
        require(cftAmount > 0, "CFT amount must be greater than 0");

        // 计算 ERC20 数量
        uint256 erc20Amount = uint256(cftAmount) * rate;

        // 销毁 CFT 代币
        cftToken.burn(msg.sender, externalEuint64.wrap(bytes32(uint256(cftAmount))), "");

        // 转移 ERC20 代币
        underlying.safeTransfer(to, erc20Amount);

        emit Unwrapped(msg.sender, to, cftAmount, erc20Amount);
    }
}
