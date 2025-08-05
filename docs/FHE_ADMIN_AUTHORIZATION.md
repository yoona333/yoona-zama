# FHE 管理员授权系统使用说明

## 概述

这个系统实现了基于 FHE（全同态加密）的管理员授权机制，允许管理员解密储备变量并生成图表数据。

## 系统架构

### 链上存储
- `reserveA`, `reserveB` (密文)
- `admin` (管理员地址)

### 授权机制
- `FHE.allow(reserveA, admin)` - 授权管理员解密 reserveA
- `FHE.allow(reserveB, admin)` - 授权管理员解密 reserveB

### 链下流程
1. 管理员生成密钥对和 EIP-712 签名
2. 调用 `reencrypt` 获取明文储备值
3. 记录时间戳和数值
4. 生成 K 线图

## 合约修改

### ConfidentialUniswapV2Pair.sol

添加了以下功能：

```solidity
// 管理员地址
address public admin;

// 事件
event ReservesUpdated(euint64 reserveA, euint64 reserveB);
event AdminAuthorized(address admin, euint64 reserveA, euint64 reserveB);

// 设置管理员
function setAdmin(address _admin) external {
    require(msg.sender == admin, "Only admin can set new admin");
    admin = _admin;
}

// 授权管理员解密储备变量
function _authorizeAdminForReserves() internal {
    if (admin != address(0)) {
        FHE.allow(reserveA, admin);
        FHE.allow(reserveB, admin);
        emit AdminAuthorized(admin, reserveA, reserveB);
    }
}
```

在以下函数中调用了授权：
- `swapFromA()` - 交换后授权
- `swapFromB()` - 交换后授权
- `addLiquidity()` - 添加流动性后授权
- `burnLiquidity()` - 移除流动性后授权

## 使用方法

### 1. 部署合约

```bash
npx hardhat run deploy/deploy.ts --network sepolia
```

### 2. 设置管理员

```javascript
// 设置管理员地址
await pair.setAdmin(adminAddress);
```

### 3. 运行链下管理端

```bash
# 设置管理员私钥
export ADMIN_PRIVATE_KEY="your_admin_private_key"

# 运行管理端脚本
npx hardhat run scripts/admin-reencrypt.ts --network sepolia
```

### 4. 运行测试

```bash
# 运行授权测试
npx hardhat test test/admin-authorization-test.ts
```

## 链下管理端功能

### AdminReencryptManager 类

#### 主要方法：

1. **initialize()** - 初始化 FHEVM
2. **generateKeypairAndSign()** - 生成密钥对和 EIP-712 签名
3. **reencryptReserves()** - 执行 reencrypt 获取明文储备值
4. **monitorReserves()** - 监控储备变量变化
5. **generateChartData()** - 生成图表数据
6. **exportChartData()** - 导出 JSON 数据
7. **generateHTMLChart()** - 生成 HTML 图表

#### 使用示例：

```javascript
const manager = new AdminReencryptManager(contractAddress, adminPrivateKey);

// 初始化
await manager.initialize();

// 执行 reencrypt
const reserveData = await manager.reencryptReserves();

// 生成图表
manager.exportChartData("reserve_data.json");
manager.generateHTMLChart("reserve_chart.html");

// 开始监控
await manager.monitorReserves(60000); // 每分钟检查
```

## 权限控制

### 管理员权限
- ✅ 可以解密储备变量
- ✅ 可以设置新的管理员
- ✅ 可以调用 reencrypt

### 普通用户权限
- ❌ 无法解密储备变量
- ❌ 无法设置管理员
- ❌ 无法调用 reencrypt

### 验证权限

```javascript
// 验证管理员可以解密
try {
    const clearReserveA = await fhevm.userDecryptEuint(
        "euint64",
        ethersjs.hexlify(reserveA),
        pairAddress,
        admin
    );
    console.log("✅ Admin can decrypt");
} catch (error) {
    console.log("❌ Admin decryption failed");
}

// 验证普通用户无法解密
try {
    await fhevm.userDecryptEuint(
        "euint64",
        ethersjs.hexlify(reserveA),
        pairAddress,
        unauthorizedUser
    );
    console.log("❌ Unauthorized user should not decrypt");
} catch (error) {
    console.log("✅ Unauthorized user blocked");
}
```

## 图表功能

### 生成的数据
- **时间戳** - 记录数据的时间
- **ReserveA** - 储备 A 的明文值
- **ReserveB** - 储备 B 的明文值
- **价格** - ReserveB / ReserveA 的比率

### 图表类型
1. **JSON 数据** - 用于数据分析
2. **HTML 图表** - 使用 Plotly.js 的可视化图表

### 图表特性
- 实时更新
- 多轴显示（储备量和价格）
- 交互式图表
- 响应式设计

## 安全考虑

### 1. 私钥安全
- 管理员私钥必须安全存储
- 不要在代码中硬编码私钥
- 使用环境变量存储私钥

### 2. 权限控制
- 只有管理员可以解密储备变量
- 普通用户无法访问明文数据
- 管理员权限可以转移

### 3. 数据隐私
- 储备变量在链上始终是加密的
- 只有授权用户可以解密
- 明文数据只在链下处理

## 扩展功能

### 1. 多管理员支持
可以扩展为支持多个管理员：

```solidity
mapping(address => bool) public admins;

function addAdmin(address _admin) external {
    require(msg.sender == admin, "Only admin can add admin");
    admins[_admin] = true;
}
```

### 2. 时间限制授权
可以添加时间限制：

```solidity
mapping(address => uint256) public adminExpiry;

function setAdminWithExpiry(address _admin, uint256 _expiry) external {
    require(msg.sender == admin, "Only admin can set admin");
    admin = _admin;
    adminExpiry[_admin] = _expiry;
}
```

### 3. 更复杂的图表
可以添加更多图表类型：
- 蜡烛图
- 成交量图
- 技术指标

## 故障排除

### 常见问题

1. **FHEVM 初始化失败**
   - 确保在正确的网络环境中运行
   - 检查合约地址是否正确

2. **解密失败**
   - 验证管理员地址是否正确
   - 检查是否已授权

3. **图表生成失败**
   - 检查数据格式
   - 验证时间戳格式

### 调试命令

```bash
# 检查合约状态
npx hardhat run scripts/check-contract-status.ts --network sepolia

# 测试管理员权限
npx hardhat test test/admin-authorization-test.ts

# 运行管理端
npx hardhat run scripts/admin-reencrypt.ts --network sepolia
```

## 总结

这个系统实现了完整的 FHE 管理员授权机制，包括：

1. ✅ 链上储备变量加密存储
2. ✅ 管理员授权解密机制
3. ✅ 链下 reencrypt 处理
4. ✅ 实时图表生成
5. ✅ 权限控制验证
6. ✅ 事件监听和记录

通过这个系统，管理员可以安全地访问储备变量的明文数据，同时保持其他用户的隐私。 