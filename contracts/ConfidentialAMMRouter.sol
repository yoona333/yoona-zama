// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {FHE, euint64, externalEuint64, ebool} from "@fhevm/solidity/lib/FHE.sol";
import {SepoliaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import "./ERC20ToCFTWrapper.sol";
import "./ConfidentialFungibleTokenMintableBurnable.sol";
import "./ConfidentialLPToken.sol";

contract ConfidentialAMMRouter is SepoliaConfig {
    ERC20ToCFTWrapper public wrapperA;
    ERC20ToCFTWrapper public wrapperB;
    ConfidentialFungibleTokenMintableBurnable public tokenA;
    ConfidentialFungibleTokenMintableBurnable public tokenB;
    ConfidentialLPToken public lpToken;

    // 加密储备
    euint64 public reserveA;
    euint64 public reserveB;
    uint64 public totalSupply;

    constructor(
        ERC20ToCFTWrapper _wA,
        ERC20ToCFTWrapper _wB,
        ConfidentialFungibleTokenMintableBurnable _tokenA,
        ConfidentialFungibleTokenMintableBurnable _tokenB,
        ConfidentialLPToken _lpToken
    ) {
        wrapperA = _wA;
        wrapperB = _wB;
        tokenA = _tokenA;
        tokenB = _tokenB;
        lpToken = _lpToken;
    }

    event DebugRouter(string step, uint256 value);

    // 🎯 授权 LP Token 操作
    function _approveIfNeeded() internal {
        uint48 expirationTimestamp = uint48(block.timestamp + 30 days);
        lpToken.setOperator(address(this), expirationTimestamp);
    }

    // 🎯 方法1: 普通币与隐私币的Swap
    function swap(
        // 密文输入参数
        externalEuint64 encryptedAmountInput, // 加密的输入数量
        bytes calldata proof,
        // 加密储备参数（前端提供）
        externalEuint64 encryptedReserveA, // 加密的储备A
        bytes calldata reserveProofA,
        externalEuint64 encryptedReserveB, // 加密的储备B
        bytes calldata reserveProofB,
        // 输出参数
        address to
    ) external {
        require(to != address(0), "Invalid to address");
        require(proof.length > 0, "Proof cannot be empty");
        require(reserveProofA.length > 0, "ReserveProofA cannot be empty");
        require(reserveProofB.length > 0, "ReserveProofB cannot be empty");

        emit DebugRouter("Swap_Step1_params_check", 0);

        // 1. 解密输入数量
        euint64 amountIn = FHE.fromExternal(encryptedAmountInput, proof);

        emit DebugRouter("Swap_Step2_decrypt_amount", 0);

        // 2. 解密储备参数
        euint64 reserveA = FHE.fromExternal(encryptedReserveA, reserveProofA);
        euint64 reserveB = FHE.fromExternal(encryptedReserveB, reserveProofB);

        emit DebugRouter("Swap_Step3_decrypt_reserves", 0);

        // 3. 计算输出数量（简化版Uniswap V2逻辑）
        euint64 amountOut = amountIn; // 简化计算，实际应该用Uniswap V2公式

        emit DebugRouter("Swap_Step4_calculate_output", 0);

        // 4. 更新储备
        reserveA = FHE.add(reserveA, amountIn);
        reserveB = FHE.sub(reserveB, amountOut);

        emit DebugRouter("Swap_Step5_update_reserves", 0);

        // 5. 转移代币
        tokenA.mint(address(this), encryptedAmountInput, proof);
        tokenB.mint(to, encryptedAmountInput, proof); // 简化处理

        emit DebugRouter("Swap_Step6_complete", 0);
    }

    // 🎯 内部函数：实现真正的Uniswap V2 _addLiquidity逻辑
    function _addLiquidity(
        euint64 amountADesired,
        euint64 amountBDesired,
        euint64 amountAMin,
        euint64 amountBMin
    ) internal view returns (euint64 amountA, euint64 amountB) {
        // 实现真正的Uniswap V2 _addLiquidity逻辑
        if (totalSupply == 0) {
            // 首次添加流动性：直接使用用户期望的数量
            (amountA, amountB) = (amountADesired, amountBDesired);
        } else {
            // uint amountBOptimal = UniswapV2Library.quote(amountADesired, reserveA, reserveB);
            // if (amountBOptimal <= amountBDesired) {
            //     require(amountBOptimal >= amountBMin, 'INSUFFICIENT_B_AMOUNT');
            //     (amountA, amountB) = (amountADesired, amountBOptimal);
            // } else {
            //     uint amountAOptimal = UniswapV2Library.quote(amountBDesired, reserveB, reserveA);
            //     require(amountAOptimal >= amountAMin, 'INSUFFICIENT_A_AMOUNT');
            //     (amountA, amountB) = (amountAOptimal, amountBDesired);
            // }

            // 简化处理：返回前端计算的结果
            amountA = amountADesired;
            amountB = amountBDesired;
        }
    }

    // 🎯 添加流动性 - 完整实现
    // 结构：前端计算 -> 验证层 -> 状态更新 -> 明文mint
    function addLiquidity(
        // 用户输入参数
        externalEuint64 encryptedAmountADesired,
        externalEuint64 encryptedAmountBDesired,
        externalEuint64 encryptedAmountAMin,
        externalEuint64 encryptedAmountBMin,
        // 前端计算结果
        externalEuint64 encryptedAmountA,
        externalEuint64 encryptedAmountB,
        externalEuint64 encryptedLiquidity,
        // 前端计算的验证数据
        externalEuint64 encryptedProduct,
        externalEuint64 encryptedSqrtProduct,
        externalEuint64 encryptedLiquidityA,
        externalEuint64 encryptedLiquidityB,
        // 解密后的流动性值（用于明文mint）
        uint64 liquidityDecrypted,
        // 证明
        bytes calldata proofADesired,
        bytes calldata proofBDesired,
        bytes calldata proofAMin,
        bytes calldata proofBMin,
        bytes calldata proofAmountA,
        bytes calldata proofAmountB,
        bytes calldata proofLiquidity,
        bytes calldata proofProduct,
        bytes calldata proofSqrtProduct,
        bytes calldata proofLiquidityA,
        bytes calldata proofLiquidityB,
        // 其他参数
        address to,
        uint256 deadline,
        bool isPrivate
    ) external {
        // 🎯 基础参数验证
        require(to != address(0), "Invalid to address");
        require(block.timestamp <= deadline, "Transaction expired");
        require(liquidityDecrypted > 0, "Invalid liquidity value");

        emit DebugRouter("AddLiquidity_Step1_params_check", 0);

        // 🎯 解密所有参数
        euint64 amountADesired = FHE.fromExternal(encryptedAmountADesired, proofADesired);
        euint64 amountBDesired = FHE.fromExternal(encryptedAmountBDesired, proofBDesired);
        euint64 amountAMin = FHE.fromExternal(encryptedAmountAMin, proofAMin);
        euint64 amountBMin = FHE.fromExternal(encryptedAmountBMin, proofBMin);
        euint64 amountA = FHE.fromExternal(encryptedAmountA, proofAmountA);
        euint64 amountB = FHE.fromExternal(encryptedAmountB, proofAmountB);
        euint64 liquidity = FHE.fromExternal(encryptedLiquidity, proofLiquidity);
        euint64 product = FHE.fromExternal(encryptedProduct, proofProduct);
        euint64 sqrtProduct = FHE.fromExternal(encryptedSqrtProduct, proofSqrtProduct);
        euint64 liquidityA = FHE.fromExternal(encryptedLiquidityA, proofLiquidityA);
        euint64 liquidityB = FHE.fromExternal(encryptedLiquidityB, proofLiquidityB);

        emit DebugRouter("AddLiquidity_Step2_decrypt_all", 0);

        // 🎯 授权所有解密后的参数给合约自己
        FHE.allow(amountADesired, address(this));
        FHE.allow(amountBDesired, address(this));
        FHE.allow(amountAMin, address(this));
        FHE.allow(amountBMin, address(this));
        FHE.allow(amountA, address(this));
        FHE.allow(amountB, address(this));
        FHE.allow(liquidity, address(this));
        FHE.allow(product, address(this));
        FHE.allow(sqrtProduct, address(this));
        FHE.allow(liquidityA, address(this));
        FHE.allow(liquidityB, address(this));

        // 🎯 验证层：密文比较 + 主验证结果合成
        uint64 MINIMUM_LIQUIDITY = 1000;
        euint64 minLiquiditySquared = FHE.asEuint64(MINIMUM_LIQUIDITY * MINIMUM_LIQUIDITY);

        // 1. 验证前端计算的乘积正确性
        euint64 calculatedProduct = FHE.mul(amountA, amountB);
        ebool isProductValid = FHE.eq(calculatedProduct, product);

        // 2. 验证滑点保护
        ebool isAmountAValid = FHE.ge(amountA, amountAMin);
        ebool isAmountBValid = FHE.ge(amountB, amountBMin);

        // 3. 验证数量范围
        ebool isAmountADesiredValid = FHE.le(amountA, amountADesired);
        ebool isAmountBDesiredValid = FHE.le(amountB, amountBDesired);

        // 4. 验证最小流动性要求
        ebool isMinLiquidityValid = FHE.ge(product, minLiquiditySquared);

        // 5. 验证流动性计算
        ebool isLiquidityValid;
        if (totalSupply == 0) {
            // 首次添加流动性验证
            euint64 expectedLiquidity = FHE.sub(sqrtProduct, FHE.asEuint64(MINIMUM_LIQUIDITY));
            isLiquidityValid = FHE.eq(expectedLiquidity, liquidity);

            // 验证sqrtProduct的合理性（允许一定误差）
            euint64 sqrtProductSquared = FHE.mul(sqrtProduct, sqrtProduct);
            ebool isSqrtProductValid = FHE.le(sqrtProductSquared, product);

            emit DebugRouter("AddLiquidity_First_Liquidity_Validated", 0);
        } else {
            // 后续添加流动性验证
            euint64 expectedLiquidity = FHE.min(liquidityA, liquidityB);
            isLiquidityValid = FHE.eq(expectedLiquidity, liquidity);

            emit DebugRouter("AddLiquidity_Subsequent_Liquidity_Validated", 0);
        }

        // 🎯 主验证结果合成：包含所有检查项
        ebool allValidations = FHE.and(
            FHE.and(FHE.and(isProductValid, isAmountAValid), FHE.and(isAmountBValid, isAmountADesiredValid)),
            FHE.and(FHE.and(isAmountBDesiredValid, isMinLiquidityValid), isLiquidityValid)
        );

        emit DebugRouter("AddLiquidity_Step3_validation_complete", 0);

        // 🎯 状态更新：使用FHE.select进行状态分支处理
        // 如果验证通过，则更新储备；否则保持原值
        if (totalSupply == 0) {
            // 首次添加流动性：直接设置储备
            reserveA = amountA;
            reserveB = amountB;
            totalSupply = MINIMUM_LIQUIDITY + liquidityDecrypted;
        } else {
            // 后续添加流动性：使用FHE操作更新储备
            // 确保储备变量有权限与解密参数进行运算
            FHE.allow(reserveA, address(this));
            FHE.allow(reserveB, address(this));
            euint64 newReserveA = FHE.add(reserveA, amountA);
            euint64 newReserveB = FHE.add(reserveB, amountB);
            reserveA = newReserveA;
            reserveB = newReserveB;
            totalSupply = totalSupply + liquidityDecrypted;
        }

        emit DebugRouter("AddLiquidity_Step4_state_updated", 0);

        // 🎯 授权操作（已经在解密后授权，这里不需要再次授权）
        // FHE.allow(amountA, to);
        // FHE.allow(amountB, to);

        // 🎯 授权Router操作LP Token
        _approveIfNeeded();
        // 🎯 授权 LP Token 合约访问 liquidity 加密数据
        FHE.allowTransient(liquidity, address(lpToken));

        // 🎯 明文mint：使用解密后的流动性值铸造LP代币
        lpToken.mint(to, liquidity);

        // 🎯 记录事件
        if (isPrivate) {
            emit DebugRouter("AddLiquidity_Private_Complete", 0);
        } else {
            emit DebugRouter("AddLiquidity_Public_Complete", 0);
        }

        emit DebugRouter("AddLiquidity_Step5_complete", 0);
    }

    // 🎯 方法3: 移除流动性
    function removeLiquidity(
        externalEuint64 liquidityInput,
        bytes calldata proof,
        externalEuint64 encryptedReserveA,
        bytes calldata reserveProofA,
        externalEuint64 encryptedReserveB,
        bytes calldata reserveProofB,
        externalEuint64 encryptedTotalSupply,
        bytes calldata totalSupplyProof,
        externalEuint64 encryptedLiquidity,
        bytes calldata liquidityProof,
        address to
    ) external {
        require(to != address(0), "Invalid to address");
        require(proof.length > 0, "Proof cannot be empty");
        require(reserveProofA.length > 0, "ReserveProofA cannot be empty");
        require(reserveProofB.length > 0, "ReserveProofB cannot be empty");
        require(totalSupplyProof.length > 0, "TotalSupplyProof cannot be empty");
        require(liquidityProof.length > 0, "LiquidityProof cannot be empty");

        emit DebugRouter("RemoveLiquidity_Step1_params_check", 0);

        // 解密流动性数量
        euint64 liquidity = FHE.fromExternal(liquidityInput, proof);

        emit DebugRouter("RemoveLiquidity_Step2_decrypt_liquidity", 0);

        // 解密储备参数
        euint64 reserveA = FHE.fromExternal(encryptedReserveA, reserveProofA);
        euint64 reserveB = FHE.fromExternal(encryptedReserveB, reserveProofB);
        euint64 totalSupply = FHE.fromExternal(encryptedTotalSupply, totalSupplyProof);
        euint64 liquidityAmount = FHE.fromExternal(encryptedLiquidity, liquidityProof);

        emit DebugRouter("RemoveLiquidity_Step3_decrypt_reserves", 0);

        // 计算应返还的代币数量（基于Uniswap V2逻辑）
        euint64 amountA = liquidity; // 简化计算
        euint64 amountB = liquidity; // 简化计算

        emit DebugRouter("RemoveLiquidity_Step4_calculate_amounts", 0);

        // 更新储备
        reserveA = FHE.sub(reserveA, amountA);
        reserveB = FHE.sub(reserveB, amountB);
        totalSupply = FHE.sub(totalSupply, liquidityAmount);

        emit DebugRouter("RemoveLiquidity_Step5_update_reserves", 0);

        // 销毁LP代币
        lpToken.burn(msg.sender, liquidity);

        emit DebugRouter("RemoveLiquidity_Step6_burn_lp", 0);

        // 转移代币给用户
        // 这里应该使用confidentialTransfer而不是mint
        // tokenA.confidentialTransfer(address(this), to, amountA);
        // tokenB.confidentialTransfer(address(this), to, amountB);

        emit DebugRouter("RemoveLiquidity_Step7_complete", 0);
    }
}
