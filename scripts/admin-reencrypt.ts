import { ethers } from "hardhat";
import { fhevm } from "hardhat";
import { ConfidentialUniswapV2Pair__factory } from "../types";

interface ReserveData {
  timestamp: number;
  reserveA: number;
  reserveB: number;
  price: number;
}

class AdminReencryptManager {
  private contract: any;
  private admin: any;
  private reserveHistory: ReserveData[] = [];
  private pairAddress: string;

  constructor(contractAddress: string, adminPrivateKey: string) {
    this.pairAddress = contractAddress;
    this.admin = new ethers.Wallet(adminPrivateKey, ethers.provider);
    this.contract = ConfidentialUniswapV2Pair__factory.connect(contractAddress, this.admin);
  }

  // 初始化 FHEVM
  async initialize() {
    console.log("🔧 Initializing FHEVM...");
    await fhevm.initializeCLIApi();
    await fhevm.assertCoprocessorInitialized(this.contract, "ConfidentialUniswapV2Pair");
    console.log("✅ FHEVM initialized");
  }

  // 生成密钥对和签名
  async generateKeypairAndSign() {
    console.log("🔑 Generating keypair and signing...");
    
    // 生成密钥对
    const keypair = await fhevm.generateKeypair();
    
    // 创建 EIP-712 签名
    const domain = {
      name: "FHEVM",
      version: "1",
      chainId: await ethers.provider.getNetwork().then(n => n.chainId),
      verifyingContract: this.pairAddress
    };

    const types = {
      ReencryptRequest: [
        { name: "admin", type: "address" },
        { name: "timestamp", type: "uint256" }
      ]
    };

    const message = {
      admin: this.admin.address,
      timestamp: Math.floor(Date.now() / 1000)
    };

    const signature = await this.admin._signTypedData(domain, types, message);
    
    console.log("✅ Keypair and signature generated");
    return { keypair, signature, message };
  }

  // 执行 reencrypt 获取储备变量明文
  async reencryptReserves() {
    console.log("🔍 Reencrypting reserves...");
    
    try {
      // 获取储备变量
      const reserveA = await this.contract.reserveA();
      const reserveB = await this.contract.reserveB();
      
      console.log(`   Encrypted ReserveA: ${reserveA}`);
      console.log(`   Encrypted ReserveB: ${reserveB}`);

      // 生成密钥对和签名
      const { keypair, signature, message } = await this.generateKeypairAndSign();

      // 执行 reencrypt
      const reencryptedReserveA = await fhevm.reencrypt(
        reserveA,
        keypair.publicKey,
        this.pairAddress,
        this.admin
      );

      const reencryptedReserveB = await fhevm.reencrypt(
        reserveB,
        keypair.publicKey,
        this.pairAddress,
        this.admin
      );

      // 解密储备变量
      const clearReserveA = await fhevm.userDecryptEuint(
        "euint64",
        reencryptedReserveA,
        this.pairAddress,
        this.admin
      );

      const clearReserveB = await fhevm.userDecryptEuint(
        "euint64",
        reencryptedReserveB,
        this.pairAddress,
        this.admin
      );

      console.log(`   Decrypted ReserveA: ${clearReserveA}`);
      console.log(`   Decrypted ReserveB: ${clearReserveB}`);

      // 计算价格 (reserveB / reserveA)
      const price = clearReserveB > 0 ? Number(clearReserveB) / Number(clearReserveA) : 0;

      // 记录数据
      const reserveData: ReserveData = {
        timestamp: message.timestamp,
        reserveA: Number(clearReserveA),
        reserveB: Number(clearReserveB),
        price: price
      };

      this.reserveHistory.push(reserveData);
      
      console.log(`   Price: ${price.toFixed(6)}`);
      console.log("✅ Reencrypt completed");

      return reserveData;

    } catch (error) {
      console.error("❌ Reencrypt failed:", error);
      throw error;
    }
  }

  // 生成图表数据
  generateChartData() {
    console.log("📊 Generating chart data...");
    
    const chartData = {
      timestamps: this.reserveHistory.map(d => d.timestamp),
      reserveA: this.reserveHistory.map(d => d.reserveA),
      reserveB: this.reserveHistory.map(d => d.reserveB),
      prices: this.reserveHistory.map(d => d.price)
    };

    console.log(`   Data points: ${this.reserveHistory.length}`);
    console.log("✅ Chart data generated");

    return chartData;
  }

  // 导出图表数据为 JSON
  exportChartData(filename: string = "reserve_data.json") {
    const fs = require("fs");
    const chartData = this.generateChartData();
    
    fs.writeFileSync(filename, JSON.stringify(chartData, null, 2));
    console.log(`📁 Chart data exported to ${filename}`);
  }

  // 生成 HTML 图表
  generateHTMLChart(filename: string = "reserve_chart.html") {
    const chartData = this.generateChartData();
    
    const html = `
<!DOCTYPE html>
<html>
<head>
    <title>Reserve Chart</title>
    <script src="https://cdn.plot.ly/plotly-latest.min.js"></script>
</head>
<body>
    <h1>Confidential AMM Reserve Chart</h1>
    <div id="chart"></div>
    
    <script>
        const data = ${JSON.stringify(chartData)};
        
        const trace1 = {
            x: data.timestamps,
            y: data.reserveA,
            type: 'scatter',
            name: 'Reserve A',
            line: {color: 'red'}
        };
        
        const trace2 = {
            x: data.timestamps,
            y: data.reserveB,
            type: 'scatter',
            name: 'Reserve B',
            line: {color: 'blue'}
        };
        
        const trace3 = {
            x: data.timestamps,
            y: data.prices,
            type: 'scatter',
            name: 'Price (B/A)',
            line: {color: 'green'},
            yaxis: 'y2'
        };
        
        const layout = {
            title: 'Confidential AMM Reserves and Price',
            xaxis: {title: 'Timestamp'},
            yaxis: {title: 'Reserve Amount'},
            yaxis2: {
                title: 'Price',
                overlaying: 'y',
                side: 'right'
            }
        };
        
        Plotly.newPlot('chart', [trace1, trace2, trace3], layout);
    </script>
</body>
</html>`;

    const fs = require("fs");
    fs.writeFileSync(filename, html);
    console.log(`📊 HTML chart generated: ${filename}`);
  }

  // 监控储备变量变化
  async monitorReserves(intervalMs: number = 30000) {
    console.log(`🔍 Starting reserve monitoring (interval: ${intervalMs}ms)...`);
    
    // 监听储备更新事件
    this.contract.on("ReservesUpdated", async (reserveA: any, reserveB: any) => {
      console.log("📡 Reserves updated event detected");
      await this.reencryptReserves();
    });

    // 定期检查
    setInterval(async () => {
      console.log("⏰ Periodic reserve check...");
      await this.reencryptReserves();
    }, intervalMs);

    console.log("✅ Reserve monitoring started");
  }
}

async function main() {
  // 配置参数
  const CONTRACT_ADDRESS = "0x455596C8FFb5A5A4644594A6f04D9E3E0Cd930FE"; // 你的合约地址
  const ADMIN_PRIVATE_KEY = process.env.ADMIN_PRIVATE_KEY || "your_admin_private_key_here";
  
  console.log("🚀 Starting Admin Reencrypt Manager...");
  console.log(`Contract Address: ${CONTRACT_ADDRESS}`);
  console.log(`Admin Address: ${new ethers.Wallet(ADMIN_PRIVATE_KEY).address}`);

  // 创建管理器实例
  const manager = new AdminReencryptManager(CONTRACT_ADDRESS, ADMIN_PRIVATE_KEY);
  
  // 初始化
  await manager.initialize();

  // 执行一次 reencrypt
  console.log("\n🔄 Performing initial reencrypt...");
  await manager.reencryptReserves();

  // 生成图表数据
  console.log("\n📊 Generating chart data...");
  manager.exportChartData();
  manager.generateHTMLChart();

  // 开始监控
  console.log("\n🔍 Starting monitoring...");
  await manager.monitorReserves(60000); // 每分钟检查一次

  // 保持脚本运行
  console.log("⏳ Monitoring active. Press Ctrl+C to stop.");
  process.on('SIGINT', () => {
    console.log("\n🛑 Monitoring stopped");
    process.exit(0);
  });
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  }); 