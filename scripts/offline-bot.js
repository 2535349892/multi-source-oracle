/**
 * Offline 模式模拟 Bot
 * 
 * 模拟链下 bot 定时从 CoinGecko API 获取 BTC 价格，推送到链上 Oracle 合约
 * 
 * 使用方式：
 * 1. 本地模拟（Hardhat 网络）：npx hardhat run scripts/offline-bot.js
 * 2. 真实网络：npx hardhat run scripts/offline-bot.js --network sepolia
 */

const { ethers } = require("hardhat");

// ===== 配置 =====
const CONFIG = {
    pushInterval: 1000,       // 推送间隔（毫秒），本地演示用 1 秒
    totalRounds: 5,           // 总共推送几轮（演示用，生产环境改为无限循环）
    priceDecimals: 8,         // 价格精度
    // 如果已经部署了合约，填合约地址；留空则脚本自动部署一个新的
    oracleAddress: "",
};

/**
 * 模拟从外部 API 获取 BTC 价格
 * 生产环境中替换为真实 API 调用（CoinGecko / Binance / CoinMarketCap）
 */
function fetchBTCPrice() {
    // 模拟价格在 $70,000 ~ $71,500 之间波动
    const basePrice = 70000;
    const fluctuation = Math.random() * 1500;
    const price = basePrice + fluctuation;
    return BigInt(Math.round(price * 10 ** CONFIG.priceDecimals));
}

/**
 * 格式化价格显示
 */
function formatPrice(priceRaw) {
    return `$${(Number(priceRaw) / 10 ** CONFIG.priceDecimals).toFixed(2)}`;
}

async function main() {
    const [deployer] = await ethers.getSigners();
    console.log("🤖 Offline Bot 启动");
    console.log(`   操作地址: ${deployer.address}`);
    console.log(`   推送间隔: ${CONFIG.pushInterval / 1000}s`);
    console.log(`   计划轮次: ${CONFIG.totalRounds}`);
    console.log("");

    // 部署或连接合约
    let oracle;
    if (CONFIG.oracleAddress) {
        oracle = await ethers.getContractAt("MultiSourceOracle", CONFIG.oracleAddress);
        console.log(`📋 连接已有合约: ${CONFIG.oracleAddress}`);
    } else {
        const Oracle = await ethers.getContractFactory("MultiSourceOracle");
        oracle = await Oracle.deploy("BTC / USD", 8, 1, ethers.ZeroAddress); // OFFLINE = 1
        await oracle.waitForDeployment();
        const addr = await oracle.getAddress();
        console.log(`📋 部署新合约: ${addr}`);
    }

    console.log("");
    console.log("═══════════════════════════════════════════════════════════");
    console.log(" Round │ 推送价格        │ 链上确认价格    │ 时间戳");
    console.log("═══════════════════════════════════════════════════════════");

    // 定时推送循环
    for (let i = 1; i <= CONFIG.totalRounds; i++) {
        // 1. 获取价格（模拟外部 API）
        const price = fetchBTCPrice();

        // 2. 推送到链上
        const tx = await oracle.pushPrice(price);
        await tx.wait();

        // 3. 从链上读取确认
        const onChainPrice = await oracle.latestAnswer();
        const timestamp = await oracle.latestTimestamp();
        const date = new Date(Number(timestamp) * 1000).toLocaleTimeString();

        console.log(
            ` #${String(i).padEnd(4)}│ ${formatPrice(price).padEnd(16)}│ ${formatPrice(onChainPrice).padEnd(16)}│ ${date}`
        );

        // 4. 等待下一轮（最后一轮不等）
        if (i < CONFIG.totalRounds) {
            await sleep(CONFIG.pushInterval);
        }
    }

    console.log("═══════════════════════════════════════════════════════════");
    console.log("");

    // 最终状态
    const roundData = await oracle.latestRoundData();
    console.log("📊 最终链上状态:");
    console.log(`   当前轮次: ${roundData[0]}`);
    console.log(`   最新价格: ${formatPrice(roundData[1])}`);
    console.log(`   更新时间: ${new Date(Number(roundData[3]) * 1000).toLocaleString()}`);
    console.log("");

    // 查询历史轮次
    console.log("📜 历史轮次记录:");
    const totalRounds = Number(await oracle.latestRound());
    for (let r = 1; r <= totalRounds; r++) {
        const answer = await oracle.getAnswer(r);
        const ts = await oracle.getTimestamp(r);
        console.log(`   Round #${r}: ${formatPrice(answer)} @ ${new Date(Number(ts) * 1000).toLocaleTimeString()}`);
    }

    console.log("\n✅ Bot 任务完成");
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error("❌ Bot 异常:", error.message);
        process.exit(1);
    });
