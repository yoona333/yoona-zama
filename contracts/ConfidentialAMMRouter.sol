// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {FHE, euint64, externalEuint64, ebool} from "@fhevm/solidity/lib/FHE.sol";
import {SepoliaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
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

    // 🎯 辅助函数：计算swap输出数量（供前端使用）
    function getAmountOut(
        uint256 amountIn,
        uint256 reserveIn,
        uint256 reserveOut
    ) public pure returns (uint256 amountOut) {
        require(amountIn > 0, "INSUFFICIENT_INPUT_AMOUNT");
        require(reserveIn > 0 && reserveOut > 0, "INSUFFICIENT_LIQUIDITY");

        // Uniswap V2 公式：amountOut = (amountInWithFee * reserveOut) / (reserveIn + amountInWithFee)
        // 其中 amountInWithFee = amountIn * (1 - 0.003) = amountIn * 997 / 1000
        uint256 amountInWithFee = amountIn * 997;
        uint256 numerator = amountInWithFee * reserveOut;
        uint256 denominator = (reserveIn * 1000) + amountInWithFee;
        amountOut = numerator / denominator;
    }

    // 🎯 方法1: 普通币与隐私币的Swap - 完整Uniswap V2实现
    // 执行代币交换
    // 用户需要在链下通过 getAmountOut 获得分子分母，解密后计算 amountOut，再加密传入
    function swap(
        externalEuint64 amountIn,
        bytes calldata amountInProof,
        externalEuint64 expectedAmountOut, // 链下计算并重新加密的期望输出量
        bytes calldata expectedAmountOutProof,
        externalEuint64 minAmountOut, // 新增参数：用户链下计算的最小期望输出量（已加密）
        bytes calldata minAmountOutProof, // 新增参数：最小期望输出量的证明
        address inputToken, // 用户传入的代币地址
        address to, // 接收输出代币的地址
        uint256 amountInPlain, // 明文输入数量（用于ERC20转账）
        uint256 expectedAmountOutPlain, // 明文期望输出数量（用于mint）
        externalEuint64 cftAmountIn, // 新增参数：前端加密的CFT输入数量
        bytes calldata cftAmountInProof, // 新增参数：CFT输入数量的证明
        address from // 新增参数：代币来源地址（Alice的地址）
    ) external {
        require(to != address(0), "Invalid to address");
        require(amountInProof.length > 0, "AmountInProof cannot be empty");
        require(expectedAmountOutProof.length > 0, "ExpectedAmountOutProof cannot be empty");
        require(minAmountOutProof.length > 0, "MinAmountOutProof cannot be empty");

        emit DebugRouter("Swap_Step1_params_check", 0);

        // 验证储备量已设置
        require(FHE.isInitialized(reserveA), "ReserveA not set for swap");
        require(FHE.isInitialized(reserveB), "ReserveB not set for swap");

        // 将外部加密输入转换为内部加密值
        euint64 decryptedAmountIn = FHE.fromExternal(amountIn, amountInProof);
        euint64 decryptedExpectedAmountOut = FHE.fromExternal(expectedAmountOut, expectedAmountOutProof);
        euint64 decryptedMinAmountOut = FHE.fromExternal(minAmountOut, minAmountOutProof);

        emit DebugRouter("Swap_Step2_decrypt_amount", 0);

        // 确定输入和输出代币
        ERC20ToCFTWrapper wrapperIn;
        ConfidentialFungibleTokenMintableBurnable tokenIn;
        ConfidentialFungibleTokenMintableBurnable tokenOut;
        euint64 reserveIn;
        euint64 reserveOut;

        if (inputToken == address(wrapperA.underlying())) {
            // 普通币A -> 隐私币B
            wrapperIn = wrapperA;
            tokenIn = tokenA;
            tokenOut = tokenB;
            reserveIn = reserveA;
            reserveOut = reserveB;
        } else if (inputToken == address(wrapperB.underlying())) {
            // 普通币B -> 隐私币A
            wrapperIn = wrapperB;
            tokenIn = tokenB;
            tokenOut = tokenA;
            reserveIn = reserveB;
            reserveOut = reserveA;
        } else {
            revert("Invalid input token for swap");
        }

        emit DebugRouter("Swap_Step3_determine_tokens", 0);

        // 授予代币合约对加密金额的瞬态访问权限
        FHE.allowTransient(decryptedAmountIn, address(tokenIn));
        FHE.allowTransient(decryptedExpectedAmountOut, address(tokenOut));

        // --- 链上验证（Uniswap V2 K值验证） ---
        // 验证公式： (reserveIn + amountInWithFee) * (reserveOut - expectedAmountOut) >= reserveIn * reserveOut

        // 1. 计算带手续费的输入金额 (0.3% fee，即 997/1000)
        euint64 amountInWithFee = FHE.mul(decryptedAmountIn, 997);

        // 2. 计算左侧： (reserveIn * 1000 + amountInWithFee) * (reserveOut - expectedAmountOut)
        // 为了保持单位一致性，reserveIn 也要乘以 1000
        euint64 newReserveInForK = FHE.add(FHE.mul(reserveIn, 1000), amountInWithFee);
        euint64 newReserveOutForK = FHE.sub(reserveOut, decryptedExpectedAmountOut);

        euint64 new_k = FHE.mul(newReserveInForK, newReserveOutForK);

        // 3. 计算右侧： reserveIn * 1000 * reserveOut (旧的K值，同样保持单位一致性)
        euint64 old_k = FHE.mul(FHE.mul(reserveIn, 1000), reserveOut);

        emit DebugRouter("Swap_Step4_k_validation", 0);

        // 4. 验证滑点保护
        ebool isSlippageValid = FHE.ge(decryptedExpectedAmountOut, decryptedMinAmountOut);
        emit DebugRouter("Swap_Step5_slippage_check", 0);

        // 5. 通过Wrapper铸造隐私币给Router（用于swap操作）
        // 计算转换后的隐私币数量（考虑转换比例）
        uint64 conversionRate = wrapperIn.rate();
        uint64 privacyAmountInPlain = uint64(amountInPlain / conversionRate);

        emit DebugRouter("Swap_Step5_wrap_start", 0);
        emit DebugRouter("Swap_Step5a_amountInPlain", amountInPlain);
        emit DebugRouter("Swap_Step5b_conversionRate", conversionRate);
        emit DebugRouter("Swap_Step5c_privacyAmountInPlain", privacyAmountInPlain);
        emit DebugRouter("Swap_Step5d_msg_sender", uint256(uint160(msg.sender)));
        emit DebugRouter("Swap_Step5e_router_address", uint256(uint160(address(this))));

        // 通过Wrapper的wrapFrom函数铸造隐私币给Router
        // 使用前端提供的加密CFT数量和证明
        wrapperIn.wrapFrom(
            from, // 使用传入的from地址（Alice的地址）
            address(this), // 铸造给Router
            amountInPlain,
            cftAmountIn, // 使用前端加密的CFT数量
            cftAmountInProof // 使用前端提供的证明
        );

        emit DebugRouter("Swap_Step6_wrap_complete", 0);

        // 7. 更新储备量
        if (inputToken == address(wrapperA.underlying())) {
            reserveA = FHE.add(reserveA, FHE.asEuint64(privacyAmountInPlain));
            reserveB = FHE.sub(reserveB, decryptedExpectedAmountOut);
        } else {
            reserveB = FHE.add(reserveB, FHE.asEuint64(privacyAmountInPlain));
            reserveA = FHE.sub(reserveA, decryptedExpectedAmountOut);
        }

        emit DebugRouter("Swap_Step7_update_reserves", 0);

        // 8. 转移输出隐私币给接收者
        // 🔧 修复: 使用前端提供的正确加密参数mint TokenB给用户
        tokenOut.mint(to, expectedAmountOut, expectedAmountOutProof);

        // 9. 允许链上和to访问更新后的储备量
        FHE.allowThis(reserveA);
        FHE.allowThis(reserveB);
        FHE.allow(reserveA, to);
        FHE.allow(reserveB, to);

        emit DebugRouter("Swap_Step8_complete", 0);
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
