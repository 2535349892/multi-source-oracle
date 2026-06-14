/**
 * 三种模式价格对比脚本
 * Pool / Offline / Oracle 模式同时查询 BTC 价格
 */

const { ethers } = require("hardhat");

// 主网地址
const WBTC = "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599";
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const UNISWAP_V2_FACTORY = "0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f";

// Chainlink BTC/USD 主网 feed 地址
const CHAINLINK_BTC_USD = "0xF4030086522a5bEEa4988F8cA5B36dbC97BeE88c";

async function main() {
    const [deployer] = await ethers.getSigners();
    const Oracle = await ethers.getContractFactory("MultiSourceOracle");

    // ========== 1. Pool 模式 ==========
    const factory = await ethers.getContractAt(
        ["function getPair(address, address) view returns (address)"],
        UNISWAP_V2_FACTORY
    );
    const uniPair = await factory.getPair(WBTC, USDC);

    const poolOracle = await Oracle.deploy("BTC / USD", 8, 0, USDC); // POOL = 0
    await poolOracle.waitForDeployment();
    await poolOracle.addPool(uniPair);

    const poolPrice = await poolOracle.latestAnswer();
    const poolPriceUSD = Number(poolPrice) / 1e8;

    // ========== 2. Offline 模式 ==========
    // 模拟链下 bot 推送价格（使用刚搜索到的真实市价 ~$70766）
    const offlineOracle = await Oracle.deploy("BTC / USD", 8, 1, ethers.ZeroAddress); // OFFLINE = 1
    await offlineOracle.waitForDeployment();

    const offlinePrice = 7076650000000n; // $70,766.50 * 1e8
    await offlineOracle.pushPrice(offlinePrice);

    const offlineAnswer = await offlineOracle.latestAnswer();
    const offlinePriceUSD = Number(offlineAnswer) / 1e8;

    // ========== 3. Oracle 模式 ==========
    // 直接聚合 Chainlink 主网的 BTC/USD feed
    const oracleOracle = await Oracle.deploy("BTC / USD", 8, 2, ethers.ZeroAddress); // ORACLE = 2
    await oracleOracle.waitForDeployment();
    await oracleOracle.addOracle(CHAINLINK_BTC_USD);

    const oraclePrice = await oracleOracle.latestAnswer();
    const oraclePriceUSD = Number(oraclePrice) / 1e8;

    // ========== 输出对比表格 ==========
    console.log("\n╔══════════════════════════════════════════════════════════════════════╗");
    console.log("║              BTC/USD 三种价格模式对比                                ║");
    console.log("╠══════════════╦═══════════════════╦══════════════════════════════════╣");
    console.log("║ 模式         ║ 价格 (USD)        ║ 数据来源                         ║");
    console.log("╠══════════════╬═══════════════════╬══════════════════════════════════╣");
    console.log(`║ Pool         ║ $${poolPriceUSD.toFixed(2).padEnd(14)} ║ Uniswap V2 WBTC/USDC 池子      ║`);
    console.log(`║ Offline      ║ $${offlinePriceUSD.toFixed(2).padEnd(14)} ║ 链下 Bot 推送 (CoinDesk 市价)  ║`);
    console.log(`║ Oracle       ║ $${oraclePriceUSD.toFixed(2).padEnd(14)} ║ Chainlink BTC/USD Feed         ║`);
    console.log("╠══════════════╬═══════════════════╬══════════════════════════════════╣");

    // 计算偏差
    const basePrice = oraclePriceUSD; // 以 Chainlink 为基准
    const poolDiff = ((poolPriceUSD - basePrice) / basePrice * 100).toFixed(2);
    const offlineDiff = ((offlinePriceUSD - basePrice) / basePrice * 100).toFixed(2);

    console.log("╠══════════════╩═══════════════════╩══════════════════════════════════╣");
    console.log("║ 偏差分析（以 Chainlink Oracle 为基准）                              ║");
    console.log(`║ Pool   vs Oracle: ${poolDiff > 0 ? '+' : ''}${poolDiff}%                                          ║`);
    console.log(`║ Offline vs Oracle: ${offlineDiff > 0 ? '+' : ''}${offlineDiff}%                                          ║`);
    console.log("╚═════════════════════════════════════════════════════════════════════╝");

    console.log("\n说明:");
    console.log("• Pool 价格来自链上 DEX 实时 reserves，流动性低会有偏差");
    console.log("• Offline 价格是 bot 手动推送的，取决于推送频率和数据源");
    console.log("• Oracle 价格来自 Chainlink 专业预言机网络，最权威");
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
