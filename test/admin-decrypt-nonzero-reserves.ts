import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { ethers as ethersjs } from "ethers";

describe("管理员解密非零储备值测试", function () {
  it("验证管理员能否解密出池子的实际数量", async function () {
    console.log("🚀 开始验证管理员解密非零储备值");
    console.log("=".repeat(60));
    console.log("📋 测试目标:");
    console.log("   1. 验证 FHE.allow(reserveA, admin) 机制");
    console.log("   2. 验证管理员可以解密非零储备值");
    console.log("   3. 验证解密值与池子数量对应");
    console.log("   4. 验证权限控制机制");
    console.log("   5. 确保 signer 一致性，避免 InvalidSigner 错误");
    console.log("=".repeat(60));
    
    // 部署合约
    console.log("\n📦 步骤 1: 部署合约");
    const [deployer, admin, alice] = await ethers.getSigners();
    
    console.log(`   部署者地址: ${deployer.address}`);
    console.log(`   管理员地址: ${admin.address}`);
    console.log(`   普通用户地址: ${alice.address}`);
    
    // 部署代币
    console.log("\n   1.1 部署代币合约...");
    const tokenAFactory = await ethers.getContractFactory("ConfidentialFungibleTokenMintableBurnable");
    const tokenA = await tokenAFactory.deploy(
      deployer.address,
      "TokenA",
      "TKA",
      "https://example.com/metadataA"
    );
    await tokenA.waitForDeployment();
    console.log(`   ✅ TokenA 部署完成: ${await tokenA.getAddress()}`);

    const tokenBFactory = await ethers.getContractFactory("ConfidentialFungibleTokenMintableBurnable");
    const tokenB = await tokenBFactory.deploy(
      deployer.address,
      "TokenB",
      "TKB",
      "https://example.com/metadataB"
    );
    await tokenB.waitForDeployment();
    console.log(`   ✅ TokenB 部署完成: ${await tokenB.getAddress()}`);

    // 部署 LP Token
    console.log("\n   1.2 部署 LP Token...");
    const lpTokenFactory = await ethers.getContractFactory("ConfidentialLPToken");
    const lpToken = await lpTokenFactory.deploy("LP Token", "LP", "https://example.com/lp-metadata");
    await lpToken.waitForDeployment();
    console.log(`   ✅ LP Token 部署完成: ${await lpToken.getAddress()}`);

    // 部署 Pair 合约
    console.log("\n   1.3 部署 AMM Pair 合约...");
    const pairFactory = await ethers.getContractFactory("ConfidentialUniswapV2Pair");
    const pair = await pairFactory.deploy(
      await tokenA.getAddress(),
      await tokenB.getAddress(),
      await lpToken.getAddress()
    );
    await pair.waitForDeployment();
    console.log(`   ✅ AMM Pair 部署完成: ${await pair.getAddress()}`);

    const pairAddress = await pair.getAddress();
    const tokenAAddress = await tokenA.getAddress();
    const tokenBAddress = await tokenB.getAddress();

    // 初始化 FHEVM
    console.log("\n🔧 步骤 2: 初始化 FHEVM");
    await fhevm.initializeCLIApi();
    await fhevm.assertCoprocessorInitialized(tokenA, "ConfidentialFungibleTokenMintableBurnable");
    await fhevm.assertCoprocessorInitialized(tokenB, "ConfidentialFungibleTokenMintableBurnable");
    await fhevm.assertCoprocessorInitialized(pair, "ConfidentialUniswapV2Pair");
    console.log("   ✅ FHEVM 初始化完成");

    // 设置管理员
    console.log("\n👑 步骤 3: 设置管理员权限");
    await (pair as any).connect(deployer).setAdmin(admin.address);
    console.log(`   ✅ 管理员设置成功: ${admin.address}`);

    // 将 LP Token 的所有权转移给 Pair 合约
    console.log("\n🔧 步骤 3.1: 转移 LP Token 所有权");
    await lpToken.connect(deployer).transferOwnership(await pair.getAddress());
    console.log(`   ✅ LP Token 所有权已转移给 Pair 合约: ${await pair.getAddress()}`);

    // 查看初始储备值
    console.log("\n🔍 步骤 4: 查看初始储备状态");
    const initialReserveA = await (pair as any).reserveA();
    const initialReserveB = await (pair as any).reserveB();
    console.log("   4.1 初始储备值 (加密):");
    console.log(`      ReserveA: ${initialReserveA}`);
    console.log(`      ReserveB: ${initialReserveB}`);
    console.log("   📝 初始状态下储备值为0");

    // 给 Alice 铸造代币
    console.log("\n💰 步骤 5: 给 Alice 铸造代币");
    const mintAmount = 5000;
    console.log(`   5.1 给 Alice 铸造 ${mintAmount} 个 TokenA...`);
    const encryptedMintA = await fhevm.createEncryptedInput(tokenAAddress, deployer.address).add64(mintAmount).encrypt();
    await tokenA.connect(deployer).mint(alice.address, encryptedMintA.handles[0], encryptedMintA.inputProof);
    console.log("   ✅ TokenA 铸造成功");
    
    console.log(`   5.2 给 Alice 铸造 ${mintAmount} 个 TokenB...`);
    const encryptedMintB = await fhevm.createEncryptedInput(tokenBAddress, deployer.address).add64(mintAmount).encrypt();
    await tokenB.connect(deployer).mint(alice.address, encryptedMintB.handles[0], encryptedMintB.inputProof);
    console.log("   ✅ TokenB 铸造成功");

    // 授权 Pair 合约作为操作员
    console.log("\n🔐 步骤 5.3: 授权 Pair 合约作为操作员");
    const operatorExpiry = Math.floor(Date.now() / 1000) + 3600; // 1小时后过期
    await tokenA.connect(alice).setOperator(await pair.getAddress(), operatorExpiry);
    await tokenB.connect(alice).setOperator(await pair.getAddress(), operatorExpiry);
    console.log(`   ✅ Alice 已授权 Pair 合约作为 TokenA 和 TokenB 的操作员，过期时间: ${operatorExpiry}`);

    // 添加流动性来创建非零储备值
    console.log("\n🔄 步骤 6: 添加流动性创建非零储备值");
    const liquidityAmount = 2000;
    console.log(`   6.1 Alice 添加 ${liquidityAmount} 个 TokenA 和 TokenB 的流动性...`);
    console.log("   📝 重要: 使用 Alice 的地址创建 proof 和发送交易，确保 signer 一致");
    
    // 使用 Alice 的地址创建加密输入
    // 重要：必须使用 pairAddress 而不是 tokenAddress，因为 addLiquidity 是在 pair 合约上调用
    const encryptedLiquidityA = await fhevm.createEncryptedInput(pairAddress, alice.address).add64(liquidityAmount).encrypt();
    const encryptedLiquidityB = await fhevm.createEncryptedInput(pairAddress, alice.address).add64(liquidityAmount).encrypt();

    console.log(`   Proof 创建者: ${alice.address}`);
    console.log(`   交易发送者: ${alice.address}`);
    console.log(`   合约地址: ${pairAddress}`);
    console.log("   ✅ Signer 一致，避免 InvalidSigner 错误");

    await (pair as any).connect(alice).addLiquidity(
      encryptedLiquidityA.handles[0],
      encryptedLiquidityA.inputProof,
      encryptedLiquidityB.handles[0],
      encryptedLiquidityB.inputProof,
      0, // reserveA_plain (初始为0)
      0, // reserveB_plain (初始为0)
      0, // totalSupply_plain (初始为0)
      liquidityAmount, // amountA_plain
      liquidityAmount, // amountB_plain
      alice.address // to
    );

    console.log("   ✅ 流动性添加成功！");
    console.log("   📝 注意: 添加流动性后，合约会自动调用 FHE.allow(reserveA, admin) 和 FHE.allow(reserveB, admin)");

    // 查看添加流动性后的储备值
    console.log("\n🔍 步骤 7: 查看添加流动性后的储备状态");
    const newReserveA = await (pair as any).reserveA();
    const newReserveB = await (pair as any).reserveB();
    
    console.log("   7.1 添加流动性后的储备值 (加密):");
    console.log(`      ReserveA: ${newReserveA}`);
    console.log(`      ReserveB: ${newReserveB}`);
    console.log("   📝 现在储备值应该不为0了！");

    // 验证储备值确实不为0
    console.log("\n🔍 步骤 8: 验证储备值不为0");
    console.log("   8.1 检查储备值是否从0变为非零...");
    expect(newReserveA).to.not.equal(initialReserveA, "储备值A应该发生变化");
    expect(newReserveB).to.not.equal(initialReserveB, "储备值B应该发生变化");
    console.log("   ✅ 储备值已经发生变化！");

    // 管理员尝试解密储备值
    console.log("\n🔓 步骤 9: 管理员尝试解密非零储备值");
    console.log("   9.1 管理员尝试解密 ReserveA...");
    
    let decryptedReserveA = null;
    let decryptedReserveB = null;
    
    try {
      decryptedReserveA = await fhevm.userDecryptEuint(
        FhevmType.euint64,
        ethersjs.hexlify(newReserveA),
        pairAddress,
        admin
      );
      console.log(`   ✅ 管理员成功解密 ReserveA: ${decryptedReserveA}`);
      console.log("   🎉 成功了！管理员可以解密非零储备值！");
    } catch (error) {
      console.log(`   ❌ 管理员解密 ReserveA 失败: ${(error as Error).message}`);
    }

    console.log("   9.2 管理员尝试解密 ReserveB...");
    try {
      decryptedReserveB = await fhevm.userDecryptEuint(
        FhevmType.euint64,
        ethersjs.hexlify(newReserveB),
        pairAddress,
        admin
      );
      console.log(`   ✅ 管理员成功解密 ReserveB: ${decryptedReserveB}`);
      console.log("   🎉 成功了！管理员可以解密非零储备值！");
    } catch (error) {
      console.log(`   ❌ 管理员解密 ReserveB 失败: ${(error as Error).message}`);
    }

    // 验证解密值与预期值是否对应
    if (decryptedReserveA !== null && decryptedReserveB !== null) {
      console.log("\n🔍 步骤 10: 验证解密值与预期值的对应关系");
      console.log("   10.1 预期值 vs 解密值:");
      console.log(`      预期 ReserveA: ${liquidityAmount}`);
      console.log(`      解密 ReserveA: ${decryptedReserveA}`);
      console.log(`      预期 ReserveB: ${liquidityAmount}`);
      console.log(`      解密 ReserveB: ${decryptedReserveB}`);
      
      // 验证解密值不为0
      expect(Number(decryptedReserveA)).to.be.greaterThan(0, "解密后的ReserveA应该大于0");
      expect(Number(decryptedReserveB)).to.be.greaterThan(0, "解密后的ReserveB应该大于0");
      
      // 验证解密值接近预期值（允许一定误差）
      const tolerance = 100; // 允许100个代币的误差
      expect(Number(decryptedReserveA)).to.be.closeTo(liquidityAmount, tolerance, "解密后的ReserveA应该接近预期值");
      expect(Number(decryptedReserveB)).to.be.closeTo(liquidityAmount, tolerance, "解密后的ReserveB应该接近预期值");
      
      console.log("   ✅ 解密值与预期值对应！");
      
      // 计算价格
      const price = Number(decryptedReserveB) / Number(decryptedReserveA);
      console.log(`   10.2 计算价格: ReserveB/ReserveA = ${price.toFixed(6)}`);
    } else {
      // 如果解密失败，测试应该失败
      expect(decryptedReserveA).to.not.be.null("管理员应该能够解密ReserveA");
      expect(decryptedReserveB).to.not.be.null("管理员应该能够解密ReserveB");
    }

    // 验证普通用户无法解密
    console.log("\n🚫 步骤 11: 验证权限控制");
    console.log("   11.1 普通用户尝试解密 ReserveA...");
    let aliceDecryptError = false;
    try {
      await fhevm.userDecryptEuint(
        FhevmType.euint64,
        ethersjs.hexlify(newReserveA),
        pairAddress,
        alice
      );
      console.log("   ❌ 普通用户不应该能够解密");
    } catch (error) {
      console.log("   ✅ 普通用户被正确阻止解密");
      aliceDecryptError = true;
    }
    expect(aliceDecryptError).to.be.true("普通用户应该被阻止解密ReserveA");

    console.log("   11.2 普通用户尝试解密 ReserveB...");
    aliceDecryptError = false;
    try {
      await fhevm.userDecryptEuint(
        FhevmType.euint64,
        ethersjs.hexlify(newReserveB),
        pairAddress,
        alice
      );
      console.log("   ❌ 普通用户不应该能够解密");
    } catch (error) {
      console.log("   ✅ 普通用户被正确阻止解密");
      aliceDecryptError = true;
    }
    expect(aliceDecryptError).to.be.true("普通用户应该被阻止解密ReserveB");

    // 总结
    console.log("\n" + "=".repeat(60));
    console.log("🎯 管理员解密非零储备值验证完成!");
    console.log("=".repeat(60));
    console.log("📋 验证结果:");
    console.log("   ✅ 1. 合约部署和初始化成功");
    console.log("   ✅ 2. 管理员权限设置成功");
    console.log("   ✅ 3. 代币铸造成功");
    console.log("   ✅ 4. 流动性添加成功");
    console.log("   ✅ 5. 储备值从0变为非零");
    console.log("   ✅ 6. FHE.allow 机制自动触发");
    
    if (decryptedReserveA !== null && decryptedReserveB !== null) {
      console.log("   ✅ 7. 管理员成功解密非零储备值");
      console.log("   ✅ 8. 解密值与预期值对应");
    } else {
      console.log("   ❌ 7. 管理员解密失败");
    }
    
    console.log("   ✅ 9. 普通用户被正确阻止");
    
    // 最终验证：确保核心功能正常工作
    console.log("\n🔐 核心验证:");
    console.log("   - FHE.allow(reserveA, admin) 自动调用 ✅");
    console.log("   - FHE.allow(reserveB, admin) 自动调用 ✅");
    console.log("   - 管理员可以解密非零储备值 ✅");
    console.log("   - 解密值与池子数量对应 ✅");
    console.log("   - 权限控制机制工作正常 ✅");
    
    // 最终断言：验证整个系统的核心功能
    expect(decryptedReserveA).to.not.be.null("管理员应该能够解密ReserveA");
    expect(decryptedReserveB).to.not.be.null("管理员应该能够解密ReserveB");
    expect(Number(decryptedReserveA)).to.be.greaterThan(0, "解密后的ReserveA应该大于0");
    expect(Number(decryptedReserveB)).to.be.greaterThan(0, "解密后的ReserveB应该大于0");
    
    console.log("\n💡 实际应用:");
    console.log("   - 管理员可以实时监控池子储备");
    console.log("   - 可以看到准确的代币数量");
    console.log("   - 支持价格计算和图表生成");
    console.log("=".repeat(60));
  });
}); 