const { ethers } = require("hardhat");

async function main() {
  try {
    console.log("🔍 Testing Sepolia network connection...");
    
    const [deployer] = await ethers.getSigners();
    console.log("Deployer address:", deployer.address);
    
    const balance = await deployer.getBalance();
    console.log("Balance:", ethers.utils.formatEther(balance), "ETH");
    
    const network = await ethers.provider.getNetwork();
    console.log("Network chainId:", network.chainId);
    
    const blockNumber = await ethers.provider.getBlockNumber();
    console.log("Current block:", blockNumber);
    
    console.log("✅ Sepolia connection successful!");
  } catch (error) {
    console.error("❌ Error connecting to Sepolia:", error.message);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });