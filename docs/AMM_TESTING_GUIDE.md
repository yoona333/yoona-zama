# 机密 AMM 系统测试指南

## 系统架构概览

这个机密 AMM 系统包含以下核心组件：

### 1. 代币层
- **MockERC20**: 模拟的 ERC20 代币，用于测试
- **ConfidentialFungibleTokenMintableBurnable**: 机密代币，支持铸造和销毁

### 2. 包装层
- **ERC20ToCFTWrapper**: 将 ERC20 代币包装成机密代币的桥接合约

### 3. AMM 核心层
- **ConfidentialUniswapV2Pair**: 核心 AMM 池合约，管理机密储备
- **ConfidentialLPToken**: 流动性提供者代币

### 4. 路由层
- **ConfidentialAMMRouter**: 路由器，简化用户交互

## 完整测试流程

### 步骤 1: 部署合约
```typescript
// 部署 MockERC20 代币
const MockERC20 = await ethers.getContractFactory("MockERC20");
mockERC20A = await MockERC20.deploy("Mock Token A", "MTA");
mockERC20B = await MockERC20.deploy("Mock Token B", "MTB");

// 部署机密代币
const ConfidentialFungibleTokenMintableBurnable = await ethers.getContractFactory("ConfidentialFungibleTokenMintableBurnable");
tokenA = await ConfidentialFungibleTokenMintableBurnable.deploy(deployer.address, "CTA", "CTA", "https://example.com/");
tokenB = await ConfidentialFungibleTokenMintableBurnable.deploy(deployer.address, "CTB", "CTB", "https://example.com/");

// 部署 Wrapper 合约
const ERC20ToCFTWrapper = await ethers.getContractFactory("ERC20ToCFTWrapper");
wrapperA = await ERC20ToCFTWrapper.deploy(mockERC20A.address, tokenA.address, 1);
wrapperB = await ERC20ToCFTWrapper.deploy(mockERC20B.address, tokenB.address, 1);

// 部署 LP Token
const ConfidentialLPToken = await ethers.getContractFactory("ConfidentialLPToken");
lpToken = await ConfidentialLPToken.deploy("CLPT", "CLPT", "https://example.com/");

// 部署 Pair 合约
const ConfidentialUniswapV2Pair = await ethers.getContractFactory("ConfidentialUniswapV2Pair");
pair = await ConfidentialUniswapV2Pair.deploy(tokenA.address, tokenB.address, lpToken.address);

// 部署 Router 合约
const ConfidentialAMMRouter = await ethers.getContractFactory("ConfidentialAMMRouter");
router = await ConfidentialAMMRouter.deploy(wrapperA.address, wrapperB.address, pair.address, lpToken.address);
```

### 步骤 2: 设置权限
```typescript
// 设置管理员（用于解密储备值）
await pair.connect(deployer).setAdmin(admin.address);

// 转移 LP Token 所有权给 Pair 合约
await lpToken.connect(deployer).transferOwnership(await pair.getAddress());
```

### 步骤 3: 分配 ERC20 代币
```typescript
// 给用户分配 ERC20 代币
await mockERC20A.connect(deployer).transfer(alice.address, ethersjs.parseEther("1000"));
await mockERC20B.connect(deployer).transfer(alice.address, ethersjs.parseEther("1000"));
```

### 步骤 4: 包装 ERC20 为机密代币
```typescript
// 包装 TokenA
const wrapProofA = await fhevm.createEncryptedInput(await wrapperA.getAddress(), alice.address).add64(100).encrypt();
await wrapperA.connect(alice).wrapFrom(
  alice.address,
  alice.address,
  ethersjs.parseEther("100"),
  wrapProofA.inputProof
);

// 包装 TokenB
const wrapProofB = await fhevm.createEncryptedInput(await wrapperB.getAddress(), alice.address).add64(100).encrypt();
await wrapperB.connect(alice).wrapFrom(
  alice.address,
  alice.address,
  ethersjs.parseEther("100"),
  wrapProofB.inputProof
);
```

### 步骤 5: 授权 Pair 合约
```typescript
// 授权 Pair 合约操作机密代币
const operatorExpiry = Math.floor(Date.now() / 1000) + 3600;
await tokenA.connect(alice).setOperator(await pair.getAddress(), operatorExpiry);
await tokenB.connect(alice).setOperator(await pair.getAddress(), operatorExpiry);
```

### 步骤 6: 添加流动性
```typescript
// 创建加密输入
const encryptedLiquidityA = await fhevm.createEncryptedInput(await pair.getAddress(), alice.address).add64(50).encrypt();
const encryptedLiquidityB = await fhevm.createEncryptedInput(await pair.getAddress(), alice.address).add64(50).encrypt();

// 通过 Router 添加流动性
await router.connect(alice).addLiquidity(
  ethersjs.parseEther("50"), // amountERC20A
  ethersjs.parseEther("50"), // amountERC20B
  encryptedLiquidityA.handles[0], // amountAInput
  encryptedLiquidityA.inputProof, // proofA
  encryptedLiquidityB.handles[0], // amountBInput
  encryptedLiquidityB.inputProof, // proofB
  0, // reserveA_plain (初始为0)
  0, // reserveB_plain (初始为0)
  0, // totalSupply_plain (初始为0)
  50, // amountA_plain
  50, // amountB_plain
  alice.address, // to
  wrapProofA.inputProof, // wrapProofA
  wrapProofB.inputProof // wrapProofB
);
```

### 步骤 7: 验证结果
```typescript
// 检查储备值
const reserveA = await pair.reserveA();
const reserveB = await pair.reserveB();

// 管理员解密储备值
const decryptedReserveA = await fhevm.userDecryptEuint(
  FhevmType.euint64,
  ethersjs.hexlify(reserveA),
  await pair.getAddress(),
  admin
);
const decryptedReserveB = await fhevm.userDecryptEuint(
  FhevmType.euint64,
  ethersjs.hexlify(reserveB),
  await pair.getAddress(),
  admin
);
```

## 关键注意事项

### 1. Signer 一致性
**重要**: 必须使用同一个 signer 来创建 proof 和发送交易：
```typescript
// ✅ 正确：使用同一个 signer
const encryptedInput = await fhevm.createEncryptedInput(contractAddress, alice.address).add64(amount).encrypt();
await contract.connect(alice).function(encryptedInput.handles[0], encryptedInput.inputProof);

// ❌ 错误：使用不同的 signer
const encryptedInput = await fhevm.createEncryptedInput(contractAddress, deployer.address).add64(amount).encrypt();
await contract.connect(alice).function(encryptedInput.handles[0], encryptedInput.inputProof);
```

### 2. 权限设置
- Pair 合约需要被授权操作机密代币
- LP Token 所有权需要转移给 Pair 合约
- 管理员需要被设置以解密储备值

### 3. 加密输入创建
- 使用正确的合约地址创建加密输入
- 确保 proof 和交易使用相同的 signer

### 4. 管理员解密
- 只有被授权的管理员可以解密储备值
- 使用 `FHE.allow()` 授权管理员访问密文

## 运行测试

### 简化测试
```bash
npx hardhat test test/simple-amm-test.ts
```

### 完整流程测试
```bash
npx hardhat test test/complete-amm-flow.ts
```

### 管理员解密测试
```bash
npx hardhat test test/admin-decrypt-nonzero-reserves.ts
```

## 常见问题

### 1. InvalidSigner 错误
**原因**: 创建 proof 的 signer 与发送交易的 signer 不一致
**解决**: 确保使用同一个账户创建 proof 和发送交易

### 2. 权限不足错误
**原因**: 合约没有被授权操作机密代币
**解决**: 调用 `setOperator()` 授权合约

### 3. 解密失败
**原因**: 管理员没有被授权解密该密文
**解决**: 确保在合约中调用了 `FHE.allow(ciphertext, admin)`

## 测试验证点

1. **合约部署**: 所有合约成功部署
2. **代币包装**: ERC20 成功包装为机密代币
3. **权限设置**: 管理员和操作员权限正确设置
4. **流动性添加**: 流动性成功添加到池子
5. **储备值加密**: 储备值以加密形式存储
6. **管理员解密**: 管理员可以解密储备值
7. **权限控制**: 非管理员无法解密储备值
8. **交换功能**: 代币交换功能正常工作
9. **流动性移除**: 流动性移除功能正常工作

## 扩展测试

### 1. 多用户测试
- 测试多个用户同时添加流动性
- 测试不同用户的交换操作

### 2. 边界条件测试
- 测试最小流动性要求
- 测试最大交换量限制

### 3. 错误处理测试
- 测试无效的 proof
- 测试权限不足的情况
- 测试余额不足的情况

### 4. 性能测试
- 测试大量交易的性能
- 测试 gas 消耗

这个测试指南涵盖了机密 AMM 系统的核心功能和关键测试点。通过遵循这些步骤，你可以全面验证系统的正确性和安全性。 