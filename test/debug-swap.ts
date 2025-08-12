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

describe("🎯 隐私AMM - 普通币与隐私币Swap测试", function () {
  let signers: Signers;
  let contracts: Contracts;

  before(async function () {
    const ethSigners: HardhatEthersSigner[] = await ethers.getSigners();
    signers = { deployer: ethSigners[0], alice: ethSigners[1], bob: ethSigners[2] };
  });

  beforeEach(async () => {
    contracts = await deployFixture();
  });

  it("🎯 测试完整流程：添加流动性 + Swap", async function () {
    console.log("🎯 开始测试完整流程：添加流动性 + Swap");
    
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

    // 🔧 给Alice分配代币（在权限转移之前）
    console.log("💰 给Alice分配代币...");
    const erc20Amount = ethers.parseEther("100000"); // 100,000 ERC20代币
    await contracts.mockERC20A.connect(signers.deployer).transfer(signers.alice.address, erc20Amount);
    await contracts.mockERC20B.connect(signers.deployer).transfer(signers.alice.address, erc20Amount);
    console.log("✅ Alice获得普通代币");

    // 给Alice铸造隐私币TokenB（在权限转移之前）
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

    // 🔧 设置权限
    console.log("🔧 设置合约权限...");
    
    // 转移CFT代币所有权给Wrapper（参考debug-addliquidity.ts）
    await contracts.tokenA.connect(signers.deployer).transferOwnership(await contracts.wrapperA.getAddress());
    
    // Swap特有：Router需要mint TokenB作为输出代币，所以把TokenB的owner也转移给Router
    await contracts.tokenB.connect(signers.deployer).transferOwnership(await contracts.router.getAddress());
    console.log("✅ CFT代币权限设置完成");

    // 设置Router为LP Token的owner（包含所有权限）
    await contracts.lpToken.connect(signers.deployer).transferOwnership(await contracts.router.getAddress());
    console.log("✅ LP Token权限设置完成");

    // 🔧 步骤1: 添加流动性
    console.log("🔄 步骤1: 添加流动性...");
    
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

    // 🔧 步骤1.1: 普通代币包装成隐私币
    console.log("🔄 步骤1.1: 普通代币包装成隐私币...");
    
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

    // 🔧 步骤1.2: 计算流动性
    console.log("🧮 步骤1.2: 计算流动性...");
    
    const amountA = amountERC20A;
    const amountB = amountPrivacyB;
    const product = amountA * amountB;
    const sqrtProduct = Math.floor(Math.sqrt(product));
    const MINIMUM_LIQUIDITY = 1000;
    const liquidityAmount = sqrtProduct - MINIMUM_LIQUIDITY;
    
    console.log("  - 最优TokenA数量:", amountA, "CFT"); 
    console.log("  - 最优TokenB数量:", amountB, "CFT");
    console.log("  - 乘积:", product);
    console.log("  - 平方根:", sqrtProduct);
    console.log("  - 流动性数量:", liquidityAmount, "LP");

    // 🔧 步骤1.3: 加密前端计算结果
    console.log("🔐 步骤1.3: 加密前端计算结果...");
    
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
      .add64(Math.floor(amountERC20A * 0.95))
      .encrypt();
    
    const encryptedAmountBMin = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(Math.floor(amountPrivacyB * 0.95))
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

    // 🔧 步骤1.4: 调用Router添加流动性
    console.log("🚀 步骤1.4: 调用Router添加流动性...");
    
    try {
      const deadline = Math.floor(Date.now() / 1000) + 3600;
      
      const tx = await contracts.router.connect(signers.alice).addLiquidity(
        encryptedAmountADesired.handles[0],
        encryptedAmountBDesired.handles[0],
        encryptedAmountAMin.handles[0],
        encryptedAmountBMin.handles[0],
        encryptedAmountA.handles[0],
        encryptedAmountB.handles[0],
        encryptedLiquidity.handles[0],
        encryptedProduct.handles[0],
        encryptedSqrtProduct.handles[0],
        encryptedLiquidityA.handles[0],
        encryptedLiquidityB.handles[0],
        liquidityAmount,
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
        signers.alice.address,
        deadline,
        false
      );
      
      const receipt = await tx.wait();
      console.log("✅ 流动性添加成功！");
      console.log("  - 交易哈希:", tx.hash);
      console.log("  - Gas使用:", receipt?.gasUsed?.toString());
      
    } catch (error: any) {
      console.log("❌ 流动性添加失败:");
      console.log("  - 错误信息:", error.message);
      throw error;
    }

    // 🔧 步骤2: 执行Swap
    console.log("🔄 步骤2: 执行Swap...");
    
    const swapAmountIn = 1000; // 1000个普通代币
    const reserveA = amountA; // 储备A
    const reserveB = amountB; // 储备B
    
    // 计算期望输出数量（使用前端计算）
    // Uniswap V2 公式：amountOut = (amountInWithFee * reserveB) / (reserveA + amountInWithFee)
    const amountInWithFee = swapAmountIn * 997;
    const numerator = amountInWithFee * reserveB;
    const denominator = (reserveA * 1000) + amountInWithFee;
    const expectedAmountOut = Math.floor(numerator / denominator);
    console.log("  - 输入数量:", swapAmountIn, "ERC20");
    console.log("  - 期望输出:", expectedAmountOut, "CFT");
    
    // 🔧 步骤2.1: 为Swap准备授权
    console.log("🔐 步骤2.1: 为Swap准备授权...");
    
    // 检查当前授权余额，确保有足够的授权
    const currentAllowanceRouter = await contracts.mockERC20A.allowance(signers.alice.address, routerAddress);
    const currentAllowanceWrapper = await contracts.mockERC20A.allowance(signers.alice.address, wrapperAAddress);
    
    console.log("  - 当前Router授权余额:", currentAllowanceRouter.toString());
    console.log("  - 当前Wrapper授权余额:", currentAllowanceWrapper.toString());
    console.log("  - Swap需要数量:", swapAmountIn);
    
    // 确保Alice直接授权给Wrapper足够的代币
    // 注意：Wrapper的wrapFrom函数需要Alice直接授权给Wrapper
    if (currentAllowanceWrapper < swapAmountIn) {
      await contracts.mockERC20A.connect(signers.alice).approve(wrapperAAddress, swapAmountIn);
      console.log("  - 重新授权Wrapper:", swapAmountIn);
    }
    
    // 确保Router也有足够的授权（虽然Router不直接使用，但为了安全）
    if (currentAllowanceRouter < swapAmountIn) {
      await contracts.mockERC20A.connect(signers.alice).approve(routerAddress, swapAmountIn);
      console.log("  - 重新授权Router:", swapAmountIn);
    }
    
    console.log("✅ Swap授权完成");
    
    // 🔧 步骤2.2: 为Swap准备加密参数
    console.log("🔄 步骤2.2: 为Swap准备加密参数...");
    
    // 注意：不需要手动调用Wrapper.wrapFrom，Router.swap会内部调用
    console.log("✅ Swap加密参数准备完成");
    
    // 🔧 步骤2.3: 加密Swap参数
    console.log("🔐 步骤2.3: 加密Swap参数...");
    
    // 为Router创建加密输入（第一个参数amountIn是在Router中解密的）
    const swapAmountInEncrypted = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(swapAmountIn)
      .encrypt();
    
    // 为Router创建加密输入（用于Router内部计算）
    const encryptedExpectedAmountOutForRouter = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(expectedAmountOut)
      .encrypt();
    
    const encryptedMinAmountOut = await fhevm
      .createEncryptedInput(routerAddress, signers.alice.address)
      .add64(Math.floor(expectedAmountOut * 0.95)) // 5%滑点保护
      .encrypt();
    
    // 🔧 新增：计算并加密CFT输入数量
    console.log("🔐 步骤2.3.1: 计算并加密CFT输入数量...");
    const conversionRate = 1000; // 1000 ERC20 = 1 CFT
    const cftAmountIn = Math.floor(swapAmountIn / conversionRate);
    console.log("  - ERC20输入数量:", swapAmountIn);
    console.log("  - 转换比例:", conversionRate);
    console.log("  - CFT输入数量:", cftAmountIn);
    
    // 为Wrapper创建加密输入（Wrapper会调用TokenA的mint函数）
    // 第一个参数是TokenA地址（目标合约），第二个参数是Wrapper地址（签名方）
    const encryptedCftAmountIn = await fhevm
      .createEncryptedInput(await contracts.tokenA.getAddress(), wrapperAAddress)
      .add64(cftAmountIn)
      .encrypt();

    // 🔧 步骤2.4: 执行Swap
    console.log("🚀 步骤2.4: 执行Swap...");
    
    try {
      await contracts.router.connect(signers.alice).swap(
        swapAmountInEncrypted.handles[0],
        swapAmountInEncrypted.inputProof,
        encryptedExpectedAmountOutForRouter.handles[0],
        encryptedExpectedAmountOutForRouter.inputProof,
        encryptedMinAmountOut.handles[0],
        encryptedMinAmountOut.inputProof,
        await contracts.mockERC20A.getAddress(),
        signers.alice.address,
        swapAmountIn,
        expectedAmountOut,
        encryptedCftAmountIn.handles[0],
        encryptedCftAmountIn.inputProof,
        signers.alice.address
      );
      console.log("✅ Swap执行完成");
    } catch (error: any) {
      console.log("❌ Swap执行失败:");
      console.log("  - 错误信息:", error.message);
      throw error;
    }

    // 🔧 验证结果
    console.log("🔍 验证Swap结果...");
    
    const encryptedAliceTokenBBalance = await contracts.tokenB.confidentialBalanceOf(signers.alice.address);
    const clearAliceTokenBBalance = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      encryptedAliceTokenBBalance,
      await contracts.tokenB.getAddress(),
      signers.alice,
    );
    
    console.log("  - Alice TokenB余额:", clearAliceTokenBBalance.toString(), "CFT");
    console.log("  - 预期余额:", privacyAmount + expectedAmountOut, "CFT");
    
    // 验证成功
    expect(clearAliceTokenBBalance.toString()).to.equal((privacyAmount + expectedAmountOut).toString());
    console.log("🎉 测试成功！普通币与隐私币Swap完成！");
  });
}); 