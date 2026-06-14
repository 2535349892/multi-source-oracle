/**
 * Pool 模式查询示例
 * 使用 Hardhat fork 以太坊主网，从 Uniswap V2 的 WBTC/USDC 池子获取 BTC 价格
 *
 * 运行方式：
 * npx hardhat run scripts/query-pool-price.js --network hardhat
 *
 * 需要先在 hardhat.config.js 中配置 forking（见下方说明）
 */

const { ethers } = require("hardhat");

// 以太坊主网地址
const WBTC = "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599";
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";

// Uniswap V2 Factory
const UNISWAP_V2_FACTORY = "0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f";
// Sushiswap Factory (也是 V2 兼容)
const SUSHISWAP_FACTORY = "0xC0AEe478e3658e2610c5F7A4A2E1777cE9e4f2Ac";

async function getPairAddress(factoryAddr, tokenA, tokenB) {
    const factory = await ethers.getContractAt(
        ["function getPair(address, address) view returns (address)"],
        factoryAddr
    );
    return await factory.getPair(tokenA, tokenB);
}

async function main() {
    const [deployer] = await ethers.getSigners();
    console.log("Deployer:", deployer.address);

    // 1. 获取 WBTC/USDC 的 Pair 地址
    const uniPair = await getPairAddress(UNISWAP_V2_FACTORY, WBTC, USDC);
    const sushiPair = await getPairAddress(SUSHISWAP_FACTORY, WBTC, USDC);

    console.log("\n--- Pair 地址 ---");
    console.log("Uniswap V2 WBTC/USDC:", uniPair);
    console.log("Sushiswap WBTC/USDC:", sushiPair);

    // 2. 部署 Oracle 合约（Pool 模式）
    const Oracle = await ethers.getContractFactory("MultiSourceOracle");
    const oracle = await Oracle.deploy(
        "BTC / USD",        // description
        8,                  // decimals (和 Chainlink 一致)
        0,                  // PriceSourceType.POOL = 0
        USDC                // quoteToken = USDC
    );
    await oracle.waitForDeployment();
    console.log("\nOracle 合约部署到:", await oracle.getAddress());

    // 3. 添加池子
    if (uniPair !== ethers.ZeroAddress) {
        await oracle.addPool(uniPair);
        console.log("✓ 添加 Uniswap V2 池子");
    }
    if (sushiPair !== ethers.ZeroAddress) {
        await oracle.addPool(sushiPair);
        console.log("✓ 添加 Sushiswap 池子");
    }

    // 4. 查询价格
    console.log("\n--- 查询 BTC 价格 ---");

    // V3 接口
    const roundData = await oracle.latestRoundData();
    const priceV3 = roundData[1]; // answer 字段
    console.log(`latestRoundData().answer = ${priceV3}`);
    console.log(`BTC 价格 (V3): $${Number(priceV3) / 1e8}`);

    // V2 接口
    const latestAnswer = await oracle.latestAnswer();
    console.log(`latestAnswer() = ${latestAnswer}`);
    console.log(`BTC 价格 (V2): $${Number(latestAnswer) / 1e8}`);

    // 额外信息
    const desc = await oracle.description();
    const dec = await oracle.decimals();
    console.log(`\n描述: ${desc}, 精度: ${dec}`);
    console.log(`池子数量: ${await oracle.getPoolCount()}`);
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
