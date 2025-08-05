// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./ConfidentialLPToken.sol";
import "./ConfidentialFungibleTokenMintableBurnable.sol";
import "./ERC20ToCFTWrapper.sol";

contract ConfidentialAMMFactory {
    address public feeTo;
    address public feeToSetter;

    // 交易对类型枚举
    enum PairType {
        ERC20_ERC20, // 普通币-普通币
        ERC20_CFT, // 普通币-隐私币
        CFT_CFT // 隐私币-隐私币
    }

    // 存储交易对信息
    mapping(address => mapping(address => address)) public getPair;
    address[] public allPairs;

    // 存储代币类型信息
    mapping(address => bool) public isCFT; // 是否为隐私币
    mapping(address => address) public tokenWrapper; // 普通币对应的wrapper地址

    event PairCreated(address indexed token0, address indexed token1, address pair, uint pairType, uint allPairsLength);

    event TokenTypeRegistered(address indexed token, bool isCFT, address wrapper);

    constructor(address _feeToSetter) {
        feeToSetter = _feeToSetter;
    }

    // 注册代币类型
    function registerToken(address token, bool _isCFT, address wrapper) external {
        require(msg.sender == feeToSetter, "FORBIDDEN");
        isCFT[token] = _isCFT;
        if (!_isCFT && wrapper != address(0)) {
            tokenWrapper[token] = wrapper;
        }
        emit TokenTypeRegistered(token, _isCFT, wrapper);
    }

    // 创建交易对
    function createPair(address tokenA, address tokenB) external returns (address pair) {
        require(tokenA != tokenB, "IDENTICAL_ADDRESSES");
        (address token0, address token1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        require(token0 != address(0), "ZERO_ADDRESS");
        require(getPair[token0][token1] == address(0), "PAIR_EXISTS");

        // 确定交易对类型
        PairType pairType = getPairType(token0, token1);

        // 创建LP代币
        string memory lpName = string(abi.encodePacked("LP-", getTokenSymbol(token0), "-", getTokenSymbol(token1)));
        string memory lpSymbol = string(abi.encodePacked("LP-", getTokenSymbol(token0), getTokenSymbol(token1)));

        ConfidentialLPToken lpToken = new ConfidentialLPToken(lpName, lpSymbol, "https://example.com/lp-metadata");

        // 创建交易对合约（这里需要根据实际需求调整）
        // 暂时返回LP代币地址作为占位符
        pair = address(lpToken);
        getPair[token0][token1] = pair;
        getPair[token1][token0] = pair;
        allPairs.push(pair);

        emit PairCreated(token0, token1, pair, uint(pairType), allPairs.length);
    }

    // 获取交易对类型
    function getPairType(address token0, address token1) public view returns (PairType) {
        bool token0IsCFT = isCFT[token0];
        bool token1IsCFT = isCFT[token1];

        if (!token0IsCFT && !token1IsCFT) {
            return PairType.ERC20_ERC20;
        } else if (token0IsCFT && token1IsCFT) {
            return PairType.CFT_CFT;
        } else {
            return PairType.ERC20_CFT;
        }
    }

    // 获取代币符号（简化版）
    function getTokenSymbol(address token) internal view returns (string memory) {
        if (isCFT[token]) {
            return "CFT";
        } else {
            return "ERC20";
        }
    }

    // 获取所有交易对数量
    function allPairsLength() external view returns (uint) {
        return allPairs.length;
    }

    // 设置费用接收地址
    function setFeeTo(address _feeTo) external {
        require(msg.sender == feeToSetter, "FORBIDDEN");
        feeTo = _feeTo;
    }

    // 设置费用设置者
    function setFeeToSetter(address _feeToSetter) external {
        require(msg.sender == feeToSetter, "FORBIDDEN");
        feeToSetter = _feeToSetter;
    }

    // 获取交易对的详细信息
    function getPairInfo(
        address tokenA,
        address tokenB
    ) external view returns (address pair, PairType pairType, address token0, address token1, address lpToken) {
        (token0, token1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        pair = getPair[token0][token1];
        pairType = getPairType(token0, token1);
        lpToken = pair; // 简化处理
    }
}
