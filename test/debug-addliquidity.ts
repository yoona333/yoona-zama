import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { 
  ConfidentialFungibleTokenMintableBurnable,
  ConfidentialFungibleTokenMintableBurnable__factory,
  ConfidentialAMMRouter,
  ConfidentialAMMRouter__factory,
  ConfidentialLPToken,
  ConfidentialLPToken__factory,
  ERC20ToCFTWrapper,
  ERC20ToCFTWrapper__factory,
  MockERC20,
  MockERC20__factory
} from "../types";

type Signers = {
  deployer: HardhatEthersSigner;
  alice: HardhatEthersSigner;
  bob: HardhatEthersSigner;
};

type Contracts = {
  tokenA: ConfidentialFungibleTokenMintableBurnable;
  tokenB: ConfidentialFungibleTokenMintableBurnable;
  lpToken: ConfidentialLPToken;
  mockERC20A: MockERC20;
  mockERC20B: MockERC20;
  wrapperA: ERC20ToCFTWrapper;
  wrapperB: ERC20ToCFTWrapper;
  router: ConfidentialAMMRouter;
};

async function deployFixture(): Promise<Contracts> {
  const [deployer, alice, bob] = await ethers.getSigners();
  
  // 部署 TokenA (隐私币)
  const tokenAFactory = (await ethers.getContractFactory("ConfidentialFungibleTokenMintableBurnable")) as ConfidentialFungibleTokenMintableBurnable__factory;
  const tokenA = (await tokenAFactory.deploy(
    deployer.address,
    "TokenA",
    "TKA",
    "https://example.com/metadataA"
  )) as ConfidentialFungibleTokenMintableBurnable;
  await tokenA.waitForDeployment();

  // 部署 TokenB (隐私币)
  const tokenBFactory = (await ethers.getContractFactory("ConfidentialFungibleTokenMintableBurnable")) as ConfidentialFungibleTokenMintableBurnable__factory;
  const tokenB = (await tokenBFactory.deploy(
    deployer.address,
    "TokenB",
    "TKB",
    "https://example.com/metadataB"
  )) as ConfidentialFungibleTokenMintableBurnable;
  await tokenB.waitForDeployment();

  // 部署 LP Token
  const lpTokenFactory = (await ethers.getContractFactory("ConfidentialLPToken")) as ConfidentialLPToken__factory;
  const lpToken = (await lpTokenFactory.deploy("LP Token", "LP", "https://example.com/lp-metadata")) as ConfidentialLPToken;
  await lpToken.waitForDeployment();

  // 部署 Mock ERC20 (普通代币)
  const mockERC20AFactory = (await ethers.getContractFactory("MockERC20")) as MockERC20__factory;
  const mockERC20A = (await mockERC20AFactory.deploy("Mock Token A", "MTKA")) as MockERC20;
  await mockERC20A.waitForDeployment();

  const mockERC20BFactory = (await ethers.getContractFactory("MockERC20")) as MockERC20__factory;
  const mockERC20B = (await mockERC20BFactory.deploy("Mock Token B", "MTKB")) as MockERC20;
  await mockERC20B.waitForDeployment();

  // 部署 Wrapper
  const wrapperAFactory = (await ethers.getContractFactory("ERC20ToCFTWrapper")) as ERC20ToCFTWrapper__factory;
  const wrapperA = (await wrapperAFactory.deploy(
    await mockERC20A.getAddress(),
    await tokenA.getAddress(),
    1000 // 转换比例：1000 ERC20 = 1 CFT
  )) as ERC20ToCFTWrapper;
  await wrapperA.waitForDeployment();

  const wrapperBFactory = (await ethers.getContractFactory("ERC20ToCFTWrapper")) as ERC20ToCFTWrapper__factory;
  const wrapperB = (await wrapperBFactory.deploy(
    await mockERC20B.getAddress(),
    await tokenB.getAddress(),
    1000 // 转换比例：1000 ERC20 = 1 CFT
  )) as ERC20ToCFTWrapper;
  await wrapperB.waitForDeployment();

  // 部署 Router
  const routerFactory = (await ethers.getContractFactory("ConfidentialAMMRouter")) as ConfidentialAMMRouter__factory;
  const router = (await routerFactory.deploy(
    await wrapperA.getAddress(),
    await wrapperB.getAddress(),
    await tokenA.getAddress(),
    await tokenB.getAddress(),
    await lpToken.getAddress()
  )) as ConfidentialAMMRouter;
  await router.waitForDeployment();

  return {
    tokenA,
    tokenB,
    lpToken,
    mockERC20A,
    mockERC20B,
    wrapperA,
    wrapperB,
    router
  };
}

describe("🎯 隐私AMM - 添加流动性测试", function () {
  let signers: Signers;
  let contracts: Contracts;

  before(async function () {
    const ethSigners: HardhatEthersSigner[] = await ethers.getSigners();
    signers = { deployer: ethSigners[0], alice: ethSigners[1], bob: ethSigners[2] };
  });

  beforeEach(async () => {
    contracts = await deployFixture();
  });

  it("🎯 测试完整流程：Swap + 添加流动性", async function () {
    console.log("🎯 开始测试完整流程：Swap + 添加流动性");
    
    // 🔧 初始化FHEVM
    console.log("🔧 初始化FHEVM环境...");
    await fhevm.initializeCLIApi();
    
    // 初始化合约
    await fhevm.assertCoprocessorInitialized(contracts.tokenA, "ConfidentialFungibleTokenMintableBurnable");
    await fhevm.assertCoprocessorInitialized(contracts.tokenB, "ConfidentialFungibleTokenMintableBurnable");
    await fhevm.assertCoprocessorInitialized(contracts.lpToken, "ConfidentialLPToken");
    await fhevm.assertCoprocessorInitialized(contracts.wrapperA, "ERC20ToCFTWrapper");
    await fhevm.assertCoprocessorInitialized(contracts.wrapperB, "ERC20ToCFTWrapper");
    await fhevm.assertCoprocessorInitialized(contracts.router, "ConfidentialAMMRouter");
    console.log("✅ FHEVM初始化完成");

    // 🔧 设置权限
    console.log("🔧 设置合约权限...");
    
    // 转移CFT代币所有权给Wrapper
    await contracts.tokenA.connect(signers.deployer).transferOwnership(await contracts.wrapperA.getAddress());
    const lpTokenOperatorExpiry = Math.floor(Date.now() / 1000) + 3600;
    await contracts.tokenB.connect(signers.deployer)["setOperator(address,uint256)"](await contracts.wrapperB.getAddress(), lpTokenOperatorExpiry);
    console.log("✅ CFT代币权限设置完成");

    // 设置Router为LP Token的owner（包含所有权限）
    await contracts.lpToken.connect(signers.deployer).transferOwnership(await contracts.router.getAddress());
    console.log("✅ LP Token权限设置完成");

    // 🔧 给Alice分配代币
    console.log("💰 给Alice分配代币...");
    const erc20Amount = ethers.parseEther("100000"); // 100,000 ERC20代币
    await contracts.mockERC20A.connect(signers.deployer).transfer(signers.alice.address, erc20Amount);
    await contracts.mockERC20B.connect(signers.deployer).transfer(signers.alice.address, erc20Amount);
    console.log("✅ Alice获得普通代币");

    // 给Alice铸造隐私币TokenB
    const privacyAmount = 10001; // 10001个隐私币TokenB
    const encryptedPrivacyAmount = await fhevm
      .createEncryptedInput(await contracts.tokenB.getAddress(), signers.deployer.address)
      .add64(privacyAmount)
      .encrypt();
    
    await contracts.tokenB.connect(signers.deployer).mint(
      signers.alice.address,
      encryptedPrivacyAmount.handles[0],
      encryptedPrivacyAmount.inputProof
    );
    console.log("✅ Alice获得隐私币TokenB:", privacyAmount);

    // 🔧 准备添加流动性数据
    console.log("📋 准备添加流动性数据...");
    const amountERC20A = 10001; // 10001个普通代币TokenA
    const amountPrivacyB = 10001; // 10001个隐私币TokenB
    
    console.log("  - 普通代币TokenA数量:", amountERC20A, "ERC20");
    console.log("  - 隐私币TokenB数量:", amountPrivacyB, "CFT");

    // 🔧 Alice授权给Router和Wrapper
    console.log("🔐 Alice授权代币...");
    const routerAddress = await contracts.router.getAddress();
    const wrapperAAddress = await contracts.wrapperA.getAddress();
    
    await contracts.mockERC20A.connect(signers.alice).approve(routerAddress, amountERC20A);
    await contracts.mockERC20A.connect(signers.alice).approve(wrapperAAddress, amountERC20A);
    console.log("✅ 授权完成");

    // 🔧 步骤1: 普通代币包装成隐私币
    console.log("🔄 步骤1: 普通代币包装成隐私币...");
    
    const wrapperEncryptedAmount = await fhevm
      .createEncryptedInput(await contracts.tokenA.getAddress(), wrapperAAddress)
      .add64(amountERC20A)
      .encrypt();
    
    try {
      await contracts.wrapperA.connect(signers.alice).wrapFrom(
        signers.alice.address,
        await contracts.router.getAddress(),
        amountERC20A,
        wrapperEncryptedAmount.handles[0],
        wrapperEncryptedAmount.inputProof
      );
      console.log("✅ 普通代币包装完成");
    } catch (error: any) {
      console.log("❌ 普通代币包装失败:", error.message);
      throw error;
    }

    // 🔧 步骤2: 前端计算流动性
    console.log("🧮 步骤2: 前端计算流动性...");
    
    // 计算最优数量（首次添加流动性）
    const amountA = amountERC20A;
    const amountB = amountPrivacyB;
    
    // 计算乘积和平方根
    const product = amountA * amountB;
    const sqrtProduct = Math.floor(Math.sqrt(product)); //等于10001*10001=100020001 开根号等于10001
    
    // 计算流动性（首次添加流动性）
    const MINIMUM_LIQUIDITY = 1000;
    const liquidityAmount = sqrtProduct - MINIMUM_LIQUIDITY; //10001-1000=9001
    
    // 计算滑点保护
    const amountAMin = Math.floor(amountERC20A * 0.95); // 5%滑点保护  1001*0.95=950.95 向下取整950
    const amountBMin = Math.floor(amountPrivacyB * 0.95); // 5%滑点保护 1001*0.95=950.95 向下取整950
    
    console.log("  - 最优TokenA数量:", amountA, "CFT"); 
    console.log("  - 最优TokenB数量:", amountB, "CFT");
    console.log("  - 乘积:", product);
    console.log("  - 平方根:", sqrtProduct);
    console.log("  - 流动性数量:", liquidityAmount, "LP");

    // 🔧 步骤3: 加密前端计算结果
    console.log("🔐 步骤3: 加密前端计算结果...");
    
    const encryptedAmountADesired = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(amountERC20A)
      .encrypt();
    
    const encryptedAmountBDesired = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(amountPrivacyB)
      .encrypt();
    
    const encryptedAmountAMin = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(amountAMin)
      .encrypt();
    
    const encryptedAmountBMin = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(amountBMin)
      .encrypt();
    
    const encryptedAmountA = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(amountA)
      .encrypt();
    
    const encryptedAmountB = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(amountB)
      .encrypt();
    
    const encryptedLiquidity = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(liquidityAmount)
      .encrypt();
    
    const encryptedProduct = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(product)
      .encrypt();
    
    const encryptedSqrtProduct = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(sqrtProduct)
      .encrypt();
    
    const encryptedLiquidityA = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(liquidityAmount)
      .encrypt();
    
    const encryptedLiquidityB = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(liquidityAmount)
      .encrypt();
    
    console.log("✅ 前端计算完成");

    // 🔧 步骤4: 调用Router添加流动性
    console.log("🚀 步骤4: 调用Router添加流动性...");
    
    try {
      // 设置deadline（当前时间 + 1小时）
      const deadline = Math.floor(Date.now() / 1000) + 3600;
      
      // 按照合约函数签名的正确参数顺序调用
      const tx = await contracts.router.connect(signers.alice).addLiquidity(
        // 用户输入参数
        encryptedAmountADesired.handles[0],
        encryptedAmountBDesired.handles[0],
        encryptedAmountAMin.handles[0],
        encryptedAmountBMin.handles[0],
        // 前端计算结果
        encryptedAmountA.handles[0],
        encryptedAmountB.handles[0],
        encryptedLiquidity.handles[0],
        // 前端计算的验证数据
        encryptedProduct.handles[0],
        encryptedSqrtProduct.handles[0],
        encryptedLiquidityA.handles[0],
        encryptedLiquidityB.handles[0],
        // 解密后的流动性值（用于明文mint）
        liquidityAmount,
        // 证明
        encryptedAmountADesired.inputProof,
        encryptedAmountBDesired.inputProof,
        encryptedAmountAMin.inputProof,
        encryptedAmountBMin.inputProof,
        encryptedAmountA.inputProof,
        encryptedAmountB.inputProof,
        encryptedLiquidity.inputProof,
        encryptedProduct.inputProof,
        encryptedSqrtProduct.inputProof,
        encryptedLiquidityA.inputProof,
        encryptedLiquidityB.inputProof,
        // 其他参数
        signers.alice.address,
        deadline,
        false
      );
      
      const receipt = await tx.wait();
      console.log("✅ 流动性添加成功！");
      console.log("  - 交易哈希:", tx.hash);
      console.log("  - Gas使用:", receipt?.gasUsed?.toString());
      
      // 🔧 验证结果
      console.log("🔍 验证添加流动性结果...");
      
      const encryptedAliceLPBalance = await contracts.lpToken.confidentialBalanceOf(signers.alice.address);
      const clearAliceLPBalance = await fhevm.userDecryptEuint(
        FhevmType.euint64,
        encryptedAliceLPBalance,
        await contracts.lpToken.getAddress(),
        signers.alice,
      );
      console.log("  - Alice LP Token余额:", clearAliceLPBalance.toString(), "LP");
      
      const expectedLiquidity = liquidityAmount;
      console.log("  - 预期流动性:", expectedLiquidity, "LP");
      console.log("  - 实际流动性:", clearAliceLPBalance.toString(), "LP");
      console.log("  - 流动性验证:", clearAliceLPBalance.toString() === expectedLiquidity.toString() ? "✅ 正确" : "❌ 错误");
      
      // 验证成功
      expect(clearAliceLPBalance.toString()).to.equal(expectedLiquidity.toString());
      console.log("🎉 测试成功！添加流动性完成！");
      
    } catch (error: any) {
      console.log("❌ 流动性添加失败:");
      console.log("  - 错误信息:", error.message);
      
      if (error.data) {
        console.log("  - 错误数据:", error.data);
      }
      
      throw error;
    }
  });
}); 