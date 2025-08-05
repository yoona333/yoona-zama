// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IConfidentialAMMFactory {
    enum PairType {
        ERC20_ERC20, // 普通币-普通币
        ERC20_CFT, // 普通币-隐私币
        CFT_CFT // 隐私币-隐私币
    }

    function feeTo() external view returns (address);

    function feeToSetter() external view returns (address);

    function getPair(address, address) external view returns (address);

    function allPairs(uint) external view returns (address);

    function allPairsLength() external view returns (uint);

    function registerToken(address token, bool isCFT, address wrapper) external;

    function createPair(address tokenA, address tokenB) external returns (address pair);

    function getPairType(address token0, address token1) external view returns (PairType);

    function getPairInfo(
        address tokenA,
        address tokenB
    ) external view returns (address pair, PairType pairType, address token0, address token1, address lpToken);

    function setFeeTo(address _feeTo) external;

    function setFeeToSetter(address _feeToSetter) external;

    event PairCreated(address indexed token0, address indexed token1, address pair, uint pairType, uint allPairsLength);

    event TokenTypeRegistered(address indexed token, bool isCFT, address wrapper);
}
