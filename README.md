# MultiSourceOracle

多源价格预言机合约，兼容 Chainlink AggregatorV3 + V2 接口。

## 三种价格发现模式

- **Pool** - 从 Uniswap V2 类型池子读取 reserves 计算价格，多池取均值
- **Offline** - 链下 Bot 主动推送价格到合约
- **Oracle** - 聚合多个外部 Oracle 合约价格取均值

## 运行

```bash
npm install
npx hardhat compile
```

## 演示脚本

```bash
# 三种模式价格对比（需要 fork 主网）
npx hardhat run scripts/compare-all-modes.js

# Pool 模式单独查询
npx hardhat run scripts/query-pool-price.js

# Offline Bot 模拟推送
npx hardhat run scripts/offline-bot.js
```
