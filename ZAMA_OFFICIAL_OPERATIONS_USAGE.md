# Zama官方操作使用指南

根据[Zama官方文档](https://docs.zama.ai/protocol/solidity-guides/smart-contract/operations)，以下操作都可以直接在合约中使用：

## 🎯 **支持的算术运算**

```solidity
// 基本算术运算
FHE.add(a, b)    // 加法
FHE.sub(a, b)    // 减法  
FHE.mul(a, b)    // 乘法
FHE.div(a, b)    // 除法（仅支持明文除数）
FHE.rem(a, b)    // 取余（仅支持明文除数）
FHE.neg(a)       // 取负

// 比较运算
FHE.min(a, b)    // 最小值
FHE.max(a, b)    // 最大值
```

## 🎯 **支持的比较运算**

```solidity
// 比较运算（返回ebool）
FHE.eq(a, b)     // 等于
FHE.ne(a, b)     // 不等于
FHE.ge(a, b)     // 大于等于
FHE.gt(a, b)     // 大于
FHE.le(a, b)     // 小于等于
FHE.lt(a, b)     // 小于
```

## 🎯 **支持的三元运算**

```solidity
FHE.select(condition, a, b)  // 条件选择
```

## 🎯 **在您的合约中的应用**

### 1. 验证乘积正确性
```solidity
// 验证：product = amountA * amountB
euint64 calculatedProduct = FHE.mul(amountA, amountB);
ebool isProductValid = FHE.eq(calculatedProduct, product);
```

### 2. 验证滑点保护
```solidity
// 验证：amountA >= amountAMin 和 amountB >= amountBMin
ebool isAmountAValid = FHE.ge(amountA, amountAMin);
ebool isAmountBValid = FHE.ge(amountB, amountBMin);
```

### 3. 验证数量范围
```solidity
// 验证：amountA <= amountADesired 和 amountB <= amountBDesired
ebool isAmountADesiredValid = FHE.le(amountA, amountADesired);
ebool isAmountBDesiredValid = FHE.le(amountB, amountBDesired);
```

### 4. 验证流动性计算
```solidity
if (totalSupply == 0) {
    // 首次添加流动性验证
    euint64 expectedLiquidity = FHE.sub(sqrtProduct, MINIMUM_LIQUIDITY);
    ebool isLiquidityValid = FHE.eq(expectedLiquidity, liquidity);
} else {
    // 后续添加流动性验证
    euint64 expectedLiquidity = FHE.min(liquidityA, liquidityB);
    ebool isLiquidityValid = FHE.eq(expectedLiquidity, liquidity);
}
```

## 🎯 **关键优势**

1. **官方支持**：这些都是Zama官方支持的操作
2. **类型安全**：所有操作都有明确的类型定义
3. **Gas优化**：使用标量操作数可以节省Gas
4. **功能完整**：支持所有必要的算术和比较运算

## 🎯 **注意事项**

### 1. 除法限制
```solidity
// ❌ 不支持：分母为密文的除法
// FHE.div(encryptedA, encryptedB)

// ✅ 支持：分母为明文的除法
FHE.div(encryptedA, plaintextB)
```

### 2. 比较运算限制
```solidity
// ❌ 不能在require中直接使用ebool
// require(FHE.ge(amountA, amountAMin), "Invalid amount");

// ✅ 需要特殊处理ebool结果
ebool isValid = FHE.ge(amountA, amountAMin);
// 注意：需要特殊机制来处理ebool验证
```

### 3. Gas优化建议
```solidity
// ❌ 避免使用过大的类型
euint256 smallNumber = FHE.asEuint256(25);

// ✅ 使用适当大小的类型
euint8 smallNumber = FHE.asEuint8(25);
```

### 4. 溢出处理
```solidity
// ✅ 使用FHE.select处理溢出
euint64 tempResult = FHE.add(originalValue, newValue);
ebool isOverflow = FHE.lt(tempResult, originalValue);
finalResult = FHE.select(isOverflow, originalValue, tempResult);
```

## 🎯 **最佳实践**

1. **使用最小类型**：选择最小的加密类型来优化Gas成本
2. **标量操作**：尽可能使用标量操作数来节省Gas
3. **溢出检查**：始终考虑FHE算术运算符的溢出可能性
4. **错误处理**：设计适当的错误处理机制来处理ebool验证

这些官方操作为您的隐私AMM合约提供了强大的基础，既保证了安全性，又提供了良好的性能。 