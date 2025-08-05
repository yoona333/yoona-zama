import { ethers } from "hardhat";

async function main() {
  // 获取 deployer（即 namedAccounts 中 deployer 对应的账户）
  const [deployer] = await ethers.getSigners();
  console.log("Deploying from account:", deployer.address);

  const name = "MyConfidentialToken";
  const symbol = "MCT";
  const uri = "https://example.com/metadata/";
  // 发布合约
  const Factory = await ethers.getContractFactory("ConfidentialFungibleTokenMintableBurnable");
  const contract = await Factory.deploy(deployer.address, name, symbol, uri);
  
  // 等待部署完成
  await contract.waitForDeployment();
  const contractAddress = await contract.getAddress();

  console.log("Contract deployed to:", contractAddress);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
