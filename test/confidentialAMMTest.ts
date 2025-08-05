import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { ethers as ethersjs } from "ethers";
import { expect } from "chai";

describe("Confidential AMM System", function () {
  let mockERC20A: any;
  let mockERC20B: any;
  let tokenA: any;
  let tokenB: any;
  let wrapperA: any;
  let wrapperB: any;
  let lpToken: any;
  let pair: any;
  let router: any;
  let deployer: any;
  let alice: any;
  let bob: any;

  beforeEach(async function () {
    [deployer, alice, bob] = await ethers.getSigners();

    // 1. 部署 Mock ERC20 代币
    const MockERC20 = await ethers.getContractFactory("MockERC20");
    mockERC20A = await MockERC20.deploy("Mock Token A", "MTKA");
    mockERC20B = await MockERC20.deploy("Mock Token B", "MTKB");

    // 2. 部署 Confidential Fungible Tokens
    const ConfidentialFungibleTokenFactory = await ethers.getContractFactory("ConfidentialFungibleTokenMintableBurnable");
    tokenA = await ConfidentialFungibleTokenFactory.deploy(deployer.address, "Confidential Token A", "CTKA", "https://example.com/metadataA");
    tokenB = await ConfidentialFungibleTokenFactory.deploy(deployer.address, "Confidential Token B", "CTKB", "https://example.com/metadataB");

    // 3. 部署 Wrapper 合约
    const ERC20ToCFTWrapper = await ethers.getContractFactory("ERC20ToCFTWrapper");
    wrapperA = await ERC20ToCFTWrapper.deploy(mockERC20A.address, tokenA.address, 1000); // 1000 ERC20 = 1 CFT
    wrapperB = await ERC20ToCFTWrapper.deploy(mockERC20B.address, tokenB.address, 1000); // 1000 ERC20 = 1 CFT

    // 4. 部署 LP Token
    const ConfidentialLPToken = await ethers.getContractFactory("ConfidentialLPToken");
    lpToken = await ConfidentialLPToken.deploy("Confidential LP Token", "CLPT", "https://example.com/lp-metadata");

    // 5. 部署 Pair 合约
    const ConfidentialUniswapV2Pair = await ethers.getContractFactory("ConfidentialUniswapV2Pair");
    pair = await ConfidentialUniswapV2Pair.deploy(tokenA.address, tokenB.address, lpToken.address);

    // 6. 部署 Router 合约
    const ConfidentialAMMRouter = await ethers.getContractFactory("ConfidentialAMMRouter");
    router = await ConfidentialAMMRouter.deploy(wrapperA.address, wrapperB.address, pair.address, lpToken.address);

    // 7. 初始化 FHEVM
    await fhevm.initializeCLIApi();

    // 8. 给用户一些初始 ERC20 代币
    await mockERC20A.transfer(alice.address, ethers.parseEther("10000")); // 10000 tokens
    await mockERC20B.transfer(alice.address, ethers.parseEther("10000")); // 10000 tokens
    await mockERC20A.transfer(bob.address, ethers.parseEther("5000")); // 5000 tokens
    await mockERC20B.transfer(bob.address, ethers.parseEther("5000")); // 5000 tokens
  });

  describe("ERC20 to Confidential Token Swap", function () {
    it("should swap ERC20 tokens for confidential tokens", async function () {
      const swapAmount = ethers.parseEther("2000"); // 2000 ERC20 tokens
      
      // Alice 授权 Router 使用她的 ERC20 代币
      await mockERC20A.connect(alice).approve(router.address, swapAmount);
      
      // 创建加密输入
      const encryptedAmount = await fhevm
        .createEncryptedInput(tokenA.address, alice.address)
        .add64(2) // 2 CFT tokens (2000 ERC20 / 1000)
        .encrypt();

      // 执行 swap
      await router.connect(alice).swapExactERC20ForCFT(
        swapAmount,
        encryptedAmount.handles[0],
        encryptedAmount.inputProof,
        0, // reserveA_plain (初始为0)
        alice.address
      );

      // 检查 Alice 的隐私代币余额
      const encryptedBalance = await tokenA.confidentialBalanceOf(alice.address);
      const clearBalance = await fhevm.userDecryptEuint(
        FhevmType.euint64,
        ethersjs.hexlify(encryptedBalance),
        tokenA.address,
        alice
      );

      expect(clearBalance.toString()).to.equal("2");
    });

    it("should swap ERC20 tokens for confidential tokens from token B", async function () {
      const swapAmount = ethers.parseEther("3000"); // 3000 ERC20 tokens
      
      // Alice 授权 Router 使用她的 ERC20 代币
      await mockERC20B.connect(alice).approve(router.address, swapAmount);
      
      // 创建加密输入
      const encryptedAmount = await fhevm
        .createEncryptedInput(tokenB.address, alice.address)
        .add64(3) // 3 CFT tokens (3000 ERC20 / 1000)
        .encrypt();

      // 执行 swap
      await router.connect(alice).swapExactERC20ForCFTFromB(
        swapAmount,
        encryptedAmount.handles[0],
        encryptedAmount.inputProof,
        0, // reserveB_plain (初始为0)
        alice.address
      );

      // 检查 Alice 的隐私代币余额
      const encryptedBalance = await tokenB.confidentialBalanceOf(alice.address);
      const clearBalance = await fhevm.userDecryptEuint(
        FhevmType.euint64,
        ethersjs.hexlify(encryptedBalance),
        tokenB.address,
        alice
      );

      expect(clearBalance.toString()).to.equal("3");
    });
  });

  describe("Add Liquidity", function () {
    it("should add liquidity and mint LP tokens", async function () {
      const amountERC20A = ethers.parseEther("5000"); // 5000 ERC20 A tokens
      const amountERC20B = ethers.parseEther("5000"); // 5000 ERC20 B tokens
      
      // Alice 授权 Router 使用她的 ERC20 代币
      await mockERC20A.connect(alice).approve(router.address, amountERC20A);
      await mockERC20B.connect(alice).approve(router.address, amountERC20B);
      
      // 创建加密输入
      const encryptedAmountA = await fhevm
        .createEncryptedInput(tokenA.address, alice.address)
        .add64(5) // 5 CFT A tokens (5000 ERC20 / 1000)
        .encrypt();

      const encryptedAmountB = await fhevm
        .createEncryptedInput(tokenB.address, alice.address)
        .add64(5) // 5 CFT B tokens (5000 ERC20 / 1000)
        .encrypt();

      // 添加流动性
      await router.connect(alice).addLiquidity(
        amountERC20A,
        amountERC20B,
        encryptedAmountA.handles[0],
        encryptedAmountA.inputProof,
        encryptedAmountB.handles[0],
        encryptedAmountB.inputProof,
        0, // reserveA_plain (初始为0)
        0, // reserveB_plain (初始为0)
        0, // totalSupply_plain (初始为0)
        5, // amountA_plain
        5, // amountB_plain
        alice.address
      );

      // 检查 Alice 的 LP token 余额
      const encryptedLPBalance = await lpToken.confidentialBalanceOf(alice.address);
      const clearLPBalance = await fhevm.userDecryptEuint(
        FhevmType.euint64,
        ethersjs.hexlify(encryptedLPBalance),
        lpToken.address,
        alice
      );

      // 应该获得一些 LP tokens (sqrt(5*5) - MINIMUM_LIQUIDITY)
      expect(clearLPBalance.toString()).to.be.gt("0");
    });
  });

  describe("Remove Liquidity", function () {
    it("should remove liquidity and burn LP tokens", async function () {
      // 首先添加流动性
      const amountERC20A = ethers.parseEther("3000");
      const amountERC20B = ethers.parseEther("3000");
      
      await mockERC20A.connect(alice).approve(router.address, amountERC20A);
      await mockERC20B.connect(alice).approve(router.address, amountERC20B);
      
      const encryptedAmountA = await fhevm
        .createEncryptedInput(tokenA.address, alice.address)
        .add64(3)
        .encrypt();

      const encryptedAmountB = await fhevm
        .createEncryptedInput(tokenB.address, alice.address)
        .add64(3)
        .encrypt();

      await router.connect(alice).addLiquidity(
        amountERC20A,
        amountERC20B,
        encryptedAmountA.handles[0],
        encryptedAmountA.inputProof,
        encryptedAmountB.handles[0],
        encryptedAmountB.inputProof,
        0, 0, 0, 3, 3, alice.address
      );

      // 获取 LP token 余额
      const encryptedLPBalance = await lpToken.confidentialBalanceOf(alice.address);
      const clearLPBalance = await fhevm.userDecryptEuint(
        FhevmType.euint64,
        ethersjs.hexlify(encryptedLPBalance),
        lpToken.address,
        alice
      );

      // 移除一半的流动性
      const removeAmount = clearLPBalance / 2n;
      const encryptedRemoveAmount = await fhevm
        .createEncryptedInput(lpToken.address, alice.address)
        .add64(removeAmount)
        .encrypt();

      // 移除流动性
      await router.connect(alice).removeLiquidity(
        encryptedRemoveAmount.handles[0],
        encryptedRemoveAmount.inputProof,
        3, // reserveA_plain
        3, // reserveB_plain
        clearLPBalance.toString(), // totalSupply_plain
        alice.address
      );

      // 检查 LP token 余额减少
      const newEncryptedLPBalance = await lpToken.confidentialBalanceOf(alice.address);
      const newClearLPBalance = await fhevm.userDecryptEuint(
        FhevmType.euint64,
        ethersjs.hexlify(newEncryptedLPBalance),
        lpToken.address,
        alice
      );

      expect(newClearLPBalance.toString()).to.equal(removeAmount.toString());
    });
  });

  describe("Complete AMM Flow", function () {
    it("should complete full AMM flow: add liquidity -> swap -> remove liquidity", async function () {
      console.log("=== 开始完整 AMM 流程测试 ===");
      
      // 步骤 1: 添加流动性
      console.log("步骤 1: 添加流动性");
      const amountERC20A = ethers.parseEther("4000");
      const amountERC20B = ethers.parseEther("4000");
      
      await mockERC20A.connect(alice).approve(router.address, amountERC20A);
      await mockERC20B.connect(alice).approve(router.address, amountERC20B);
      
      const encryptedAmountA = await fhevm
        .createEncryptedInput(tokenA.address, alice.address)
        .add64(4)
        .encrypt();

      const encryptedAmountB = await fhevm
        .createEncryptedInput(tokenB.address, alice.address)
        .add64(4)
        .encrypt();

      await router.connect(alice).addLiquidity(
        amountERC20A,
        amountERC20B,
        encryptedAmountA.handles[0],
        encryptedAmountA.inputProof,
        encryptedAmountB.handles[0],
        encryptedAmountB.inputProof,
        0, 0, 0, 4, 4, alice.address
      );

      console.log("✅ 流动性添加成功");

      // 步骤 2: Bob 进行 swap
      console.log("步骤 2: Bob 进行 swap");
      const swapAmount = ethers.parseEther("1000");
      
      await mockERC20A.connect(bob).approve(router.address, swapAmount);
      
      const encryptedSwapAmount = await fhevm
        .createEncryptedInput(tokenA.address, bob.address)
        .add64(1)
        .encrypt();

      await router.connect(bob).swapExactERC20ForCFT(
        swapAmount,
        encryptedSwapAmount.handles[0],
        encryptedSwapAmount.inputProof,
        4, // reserveA_plain
        bob.address
      );

      console.log("✅ Swap 成功");

      // 步骤 3: 移除流动性
      console.log("步骤 3: 移除流动性");
      const encryptedLPBalance = await lpToken.confidentialBalanceOf(alice.address);
      const clearLPBalance = await fhevm.userDecryptEuint(
        FhevmType.euint64,
        ethersjs.hexlify(encryptedLPBalance),
        lpToken.address,
        alice
      );

      const removeAmount = clearLPBalance / 2n;
      const encryptedRemoveAmount = await fhevm
        .createEncryptedInput(lpToken.address, alice.address)
        .add64(removeAmount)
        .encrypt();

      await router.connect(alice).removeLiquidity(
        encryptedRemoveAmount.handles[0],
        encryptedRemoveAmount.inputProof,
        5, // reserveA_plain (4 + 1 from swap)
        4, // reserveB_plain
        clearLPBalance.toString(),
        alice.address
      );

      console.log("✅ 流动性移除成功");
      console.log("=== 完整 AMM 流程测试完成 ===");
    });
  });
});