require("@nomicfoundation/hardhat-toolbox");

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: "0.8.19",
  networks: {
    hardhat: {
      forking: {
        // 使用公共 RPC（速率有限，生产环境请换成 Alchemy/Infura）
        url: "https://ethereum-rpc.publicnode.com",
        // 可选：固定区块号以获得稳定结果
        // blockNumber: 20000000,
      },
    },
  },
};
