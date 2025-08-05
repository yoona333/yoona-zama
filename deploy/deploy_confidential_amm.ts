import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  console.log("🚀 Deploying Confidential AMM System...");

  // 1. 部署ConfidentialFungibleToken合约
  const tokenA = await deploy("ConfidentialFungibleTokenMintableBurnable", {
    from: deployer,
    args: [deployer, "Confidential Token A", "CTKA", "https://example.com/metadataA"],
    log: true,
  });

  const tokenB = await deploy("ConfidentialFungibleTokenMintableBurnable", {
    from: deployer,
    args: [deployer, "Confidential Token B", "CTKB", "https://example.com/metadataB"],
    log: true,
  });

  // 2. 部署ERC20ToCFTWrapper合约
  // 注意：这里需要先部署或使用现有的ERC20代币
  const mockERC20A = await deploy("MockERC20", {
    from: deployer,
    args: ["Mock Token A", "MTKA"],
    log: true,
  });

  const mockERC20B = await deploy("MockERC20", {
    from: deployer,
    args: ["Mock Token B", "MTKB"],
    log: true,
  });

  const wrapperA = await deploy("ERC20ToCFTWrapper", {
    from: deployer,
    args: [mockERC20A.address, tokenA.address, 1000], // rate: 1000 ERC20 = 1 CFT
    log: true,
  });

  const wrapperB = await deploy("ERC20ToCFTWrapper", {
    from: deployer,
    args: [mockERC20B.address, tokenB.address, 1000], // rate: 1000 ERC20 = 1 CFT
    log: true,
  });

  // 3. 部署ConfidentialLPToken合约
  const lpToken = await deploy("ConfidentialLPToken", {
    from: deployer,
    args: ["Confidential LP Token", "CLPT", "https://example.com/lp-metadata"],
    log: true,
  });

  // 4. 部署ConfidentialUniswapV2Pair合约
  const pair = await deploy("ConfidentialUniswapV2Pair", {
    from: deployer,
    args: [tokenA.address, tokenB.address, lpToken.address],
    log: true,
  });

  // 5. 部署ConfidentialAMMRouter合约
  const router = await deploy("ConfidentialAMMRouter", {
    from: deployer,
    args: [wrapperA.address, wrapperB.address, pair.address, lpToken.address],
    log: true,
  });

  console.log("✅ Confidential AMM System deployed successfully!");
  console.log("📋 Deployment Summary:");
  console.log(`   Token A (CFT): ${tokenA.address}`);
  console.log(`   Token B (CFT): ${tokenB.address}`);
  console.log(`   Mock ERC20 A: ${mockERC20A.address}`);
  console.log(`   Mock ERC20 B: ${mockERC20B.address}`);
  console.log(`   Wrapper A: ${wrapperA.address}`);
  console.log(`   Wrapper B: ${wrapperB.address}`);
  console.log(`   Pair: ${pair.address}`);
  console.log(`   LP Token: ${lpToken.address}`);
  console.log(`   Router: ${router.address}`);

  console.log("\n🔧 Usage Instructions:");
  console.log("1. Users approve ERC20 tokens to Router");
  console.log("2. Router wraps ERC20 → CFT");
  console.log("3. Router calls Pair.swapFromA() with encrypted inputs");
  console.log("4. Pair performs FHE calculations and transfers encrypted tokens");
  console.log("5. Users can decrypt their received tokens");

  console.log("\n⚠️  Important Notes:");
  console.log("- All amounts are encrypted using FHE");
  console.log("- Frontend needs to provide plaintext reserves for calculations");
  console.log("- Users need proper FHE SDK to interact with the system");
  console.log("- This is a prototype - production use requires security audit");
};

export default func;
func.id = "deploy_confidential_amm";
func.tags = ["ConfidentialAMM"]; 