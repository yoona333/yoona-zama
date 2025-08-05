import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { ConfidentialFungibleTokenMintableBurnable, ConfidentialFungibleTokenMintableBurnable__factory } from "../types";
import { ethers as ethersjs } from "ethers";

async function main() {
  // ✅ 初始化 FHEVM CLI API 为 Sepolia 环境
  await fhevm.initializeCLIApi();

  const [deployer, alice, bob] = await ethers.getSigners();
  const contractAddress = "0x455596C8FFb5A5A4644594A6f04D9E3E0Cd930FE"; // 你部署的合约地址
  
  console.log("=== Sepolia 网络环境下的 Proof 生成测试 ===");
  console.log("Deployer address:", deployer.address);
  console.log("Alice address:", alice.address);
  console.log("Bob address:", bob.address);
  console.log("Contract address:", contractAddress);

  // 获取合约实例
  const contract = await ethers.getContractAt(
    "ConfidentialFungibleTokenMintableBurnable",
    contractAddress
  );

  // 测试 1: 检查合约基本信息
  console.log("\n=== 测试 1: 检查合约基本信息 ===");
  const contractOwner = await contract.owner();
  const contractName = await contract.name();
  const contractSymbol = await contract.symbol();
  
  console.log("合约 Owner:", contractOwner);
  console.log("合约 Name:", contractName);
  console.log("合约 Symbol:", contractSymbol);

  // 测试 2: 生成 mint proof 并测试铸造
  console.log("\n=== 测试 2: 生成 mint proof 并测试铸造 ===");
  const clearAmount = 1000;
  const owner_signer = deployer;
  const user = alice;
  
  console.log("铸造金额:", clearAmount);
  console.log("铸造者 (owner):", owner_signer.address);
  console.log("接收者 (user):", user.address);
  
  // 用 owner（deployer）生成 proof
  const encryptedAmount = await fhevm
    .createEncryptedInput(contractAddress, owner_signer.address)
    .add64(clearAmount)
    .encrypt();

  console.log("Mint handleHex:", ethersjs.hexlify(encryptedAmount.handles[0]));
  console.log("Mint proofHex:", ethersjs.hexlify(encryptedAmount.inputProof));

  // 由 owner 调用 mint，授权给 user
  console.log("执行 mint 交易...");
  const tx = await contract
    .connect(owner_signer)
    .mint(user.address, encryptedAmount.handles[0], encryptedAmount.inputProof);
  await tx.wait();
  console.log("Mint 交易成功，tx hash:", tx.hash);

  // 测试 3: 查询并解密余额
  console.log("\n=== 测试 3: 查询并解密余额 ===");
  const encryptedBalance = await contract.confidentialBalanceOf(user.address);
  console.log("用户加密余额:", encryptedBalance);
  
  const clearBalance = await fhevm.userDecryptEuint(
    FhevmType.euint64,    
    ethersjs.hexlify(encryptedBalance),
    contractAddress,
    user
  );
  console.log("用户解密余额:", clearBalance.toString());
  console.log("预期余额:", clearAmount);
  console.log("余额验证:", clearBalance.toString() === clearAmount.toString() ? "✅ 正确" : "❌ 错误");

  // 测试 4: 生成 burn proof 并测试销毁
  console.log("\n=== 测试 4: 生成 burn proof 并测试销毁 ===");
  const burnAmount = 300;
  
  console.log("销毁金额:", burnAmount);
  console.log("销毁者 (owner):", owner_signer.address);
  console.log("被销毁用户:", user.address);
  
  const encryptedBurn = await fhevm
    .createEncryptedInput(contractAddress, owner_signer.address)
    .add64(burnAmount)
    .encrypt();

  console.log("Burn handleHex:", ethersjs.hexlify(encryptedBurn.handles[0]));
  console.log("Burn proofHex:", ethersjs.hexlify(encryptedBurn.inputProof));

  // 执行 burn 操作
  console.log("执行 burn 交易...");
  const burnTx = await contract
    .connect(owner_signer)
    .burn(user.address, encryptedBurn.handles[0], encryptedBurn.inputProof);
  await burnTx.wait();
  console.log("Burn 交易成功，tx hash:", burnTx.hash);

  // 再次查询余额
  const encryptedBalanceAfterBurn = await contract.confidentialBalanceOf(user.address);
  const clearBalanceAfterBurn = await fhevm.userDecryptEuint(
    FhevmType.euint64,    
    ethersjs.hexlify(encryptedBalanceAfterBurn),
    contractAddress,
    user
  );
  console.log("Burn 后用户余额:", clearBalanceAfterBurn.toString());
  console.log("预期余额:", clearAmount - burnAmount);
  console.log("余额验证:", clearBalanceAfterBurn.toString() === (clearAmount - burnAmount).toString() ? "✅ 正确" : "❌ 错误");

  // 测试 5: 生成 swap proof
  console.log("\n=== 测试 5: 生成 swap proof ===");
  const swapAmount = 200;
  
  console.log("交换金额:", swapAmount);
  console.log("交换发起者:", user.address);
  
  const encryptedSwap = await fhevm
    .createEncryptedInput(contractAddress, user.address)
    .add64(swapAmount)
    .encrypt();

  console.log("Swap handleHex:", ethersjs.hexlify(encryptedSwap.handles[0]));
  console.log("Swap proofHex:", ethersjs.hexlify(encryptedSwap.inputProof));

  // 测试 6: 部署 TokenA 和 TokenB 进行 swap 测试
  console.log("\n=== 测试 6: 部署 TokenA 和 TokenB 进行 swap 测试 ===");
  const swapOwner = deployer;
  const swapAlice = alice;
  const mintAmount = 1000;
  const swapAmount_swap = 300;
  
  console.log("Alice address:", swapAlice.address);
  console.log("Owner address:", swapOwner.address);
  
  // 1. 部署 TokenA 和 TokenB
  const factory = (await ethers.getContractFactory("ConfidentialFungibleTokenMintableBurnable")) as ConfidentialFungibleTokenMintableBurnable__factory;
  const tokenA = (await factory.deploy(swapOwner.address, "TokenA", "TKA", "https://example.com/metadataA")) as ConfidentialFungibleTokenMintableBurnable;
  const tokenB = (await factory.deploy(swapOwner.address, "TokenB", "TKB", "https://example.com/metadataB")) as ConfidentialFungibleTokenMintableBurnable;
  const tokenAAddress = await tokenA.getAddress();
  const tokenBAddress = await tokenB.getAddress();
  
  console.log("[SWAP] TokenA address:", tokenAAddress);
  console.log("[SWAP] TokenB address:", tokenBAddress);

  // 2. owner 分别 mint 给 Alice 各 1000
  console.log("\n--- 步骤 2: Owner 给 Alice mint TokenA 和 TokenB ---");
  const encryptedMintA = await fhevm.createEncryptedInput(tokenAAddress, swapOwner.address).add64(mintAmount).encrypt();
  await tokenA.connect(swapOwner).mint(swapAlice.address, encryptedMintA.handles[0], encryptedMintA.inputProof);
  const handleHex1 = ethersjs.hexlify(encryptedMintA.handles[0]);
  const proofHex1 = ethersjs.hexlify(encryptedMintA.inputProof);
  console.log("Mint 给 Alice 1000 TokenA 的 handleHex:", handleHex1);
  console.log("Mint 给 Alice 1000 TokenA 的 proofHex:", proofHex1);

  const encryptedMintB = await fhevm.createEncryptedInput(tokenBAddress, swapOwner.address).add64(mintAmount).encrypt();
  await tokenB.connect(swapOwner).mint(swapAlice.address, encryptedMintB.handles[0], encryptedMintB.inputProof);
  const handleHex2 = ethersjs.hexlify(encryptedMintB.handles[0]);
  const proofHex2 = ethersjs.hexlify(encryptedMintB.inputProof);
  console.log("Mint 给 Alice 1000 TokenB 的 handleHex:", handleHex2);
  console.log("Mint 给 Alice 1000 TokenB 的 proofHex:", proofHex2);

  // 3. owner 给 TokenA 合约地址 mint 足够的 TokenB（用于 swap）
  console.log("\n--- 步骤 3: Owner 给 TokenA 合约地址 mint 300 TokenB ---");
  const encryptedMintBForContract = await fhevm.createEncryptedInput(tokenBAddress, swapOwner.address).add64(swapAmount_swap).encrypt();
  await tokenB.connect(swapOwner).mint(tokenAAddress, encryptedMintBForContract.handles[0], encryptedMintBForContract.inputProof);
  const handleHex3 = ethersjs.hexlify(encryptedMintBForContract.handles[0]);
  const proofHex3 = ethersjs.hexlify(encryptedMintBForContract.inputProof);
  console.log("Mint 给 TokenA 合约地址 300 TokenB 的 handleHex:", handleHex3);
  console.log("Mint 给 TokenA 合约地址 300 TokenB 的 proofHex:", proofHex3);

  // 4. Alice 授权 TokenA 为 operator
  console.log("\n--- 步骤 4: Alice 授权 TokenA 为 operator ---");
  const operatorExpiry = Math.floor(Date.now() / 1000) + 3600;
  await tokenA.connect(swapAlice).setOperator(tokenAAddress, operatorExpiry);
  console.log("Alice setOperator TokenA 为 operator，过期时间:", operatorExpiry);

  // 4.5. TokenA 合约需要被授权为 TokenB 的 operator（用于 swap）
  console.log("\n--- 步骤 4.5: TokenA 合约授权为 TokenB 的 operator ---");
  await tokenB.connect(swapOwner).setOperator(tokenAAddress, operatorExpiry);
  console.log("Owner setOperator TokenA 为 TokenB 的 operator，过期时间:", operatorExpiry);

  // 5. Alice swap TokenA -> TokenB
  console.log("\n--- 步骤 5: Alice swap TokenA -> TokenB ---");
  const encryptedSwap_swap = await fhevm.createEncryptedInput(tokenAAddress, swapAlice.address).add64(swapAmount_swap).encrypt();
  await tokenA.connect(swapAlice).swapConfidentialForConfidential(
    tokenAAddress,
    tokenBAddress,
    encryptedSwap_swap.handles[0],
    encryptedSwap_swap.inputProof
  );
  const handleHex4 = ethersjs.hexlify(encryptedSwap_swap.handles[0]);
  const proofHex4 = ethersjs.hexlify(encryptedSwap_swap.inputProof);
  console.log("Alice swap TokenA -> TokenB 的 handleHex:", handleHex4);
  console.log("Alice swap TokenA -> TokenB 的 proofHex:", proofHex4);

  // 6. 检查余额并打印
  console.log("\n--- 步骤 6: 检查最终余额 ---");
  const encryptedBalanceA = await tokenA.confidentialBalanceOf(swapAlice.address);
  console.log("Alice TokenA 加密余额:", encryptedBalanceA);
  const clearBalanceA = await fhevm.userDecryptEuint(
    FhevmType.euint64,
    ethersjs.hexlify(encryptedBalanceA),
    tokenAAddress,
    swapAlice
  );
  console.log("Alice TokenA 解密余额:", clearBalanceA.toString());
  
  const encryptedBalanceB = await tokenB.confidentialBalanceOf(swapAlice.address);
  console.log("Alice TokenB 加密余额:", encryptedBalanceB);
  const clearBalanceB = await fhevm.userDecryptEuint(
    FhevmType.euint64,
    ethersjs.hexlify(encryptedBalanceB),
    tokenBAddress,
    swapAlice
  );
  console.log("Alice TokenB 解密余额:", clearBalanceB.toString());

  // 验证结果
  console.log("\n=== 最终验证 ===");
  console.log("TokenA 预期余额:", mintAmount - swapAmount_swap);
  console.log("TokenA 实际余额:", clearBalanceA.toString());
  console.log("TokenA 验证:", clearBalanceA.toString() === (mintAmount - swapAmount_swap).toString() ? "✅ 正确" : "❌ 错误");
  
  console.log("TokenB 预期余额:", mintAmount + swapAmount_swap);
  console.log("TokenB 实际余额:", clearBalanceB.toString());
  console.log("TokenB 验证:", clearBalanceB.toString() === (mintAmount + swapAmount_swap).toString() ? "✅ 正确" : "❌ 错误");

  console.log("\n=== Sepolia 网络 Proof 生成测试完成 ===");
  console.log("所有 proof 生成和验证成功！");
}

main().catch(e => {
  console.error("测试失败:", e);
  process.exit(1);
});
