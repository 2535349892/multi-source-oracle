// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "./interfaces/IAggregatorV3Interface.sol";
import "./interfaces/IUniswapV2Pair.sol";
import "./interfaces/IERC20Metadata.sol";

/**
 * @title MultiSourceOracle
 * @notice 多源价格预言机，兼容 Chainlink AggregatorV3 + V2 接口
 * @dev 支持三种价格发现类型：pool / offline / oracle
 */
contract MultiSourceOracle is IAggregatorV3Interface {

    enum PriceSourceType { POOL, OFFLINE, ORACLE }

    struct RoundData {
        int256 answer;
        uint256 startedAt;
        uint256 updatedAt;
    }

    // --- 状态变量 ---
    address public owner;
    string private _description;
    uint8 private _decimals;
    PriceSourceType public sourceType;

    // Pool 模式：Uniswap V2 类型的交易对地址列表
    address[] public pools;
    address public quoteToken; // 计价 token（如 USDC），用于确定价格方向

    // Offline 模式：授权的价格推送者
    mapping(address => bool) public feeders;

    // Oracle 模式：外部 oracle 合约地址列表
    address[] public oracles;

    // 轮次数据
    uint80 private currentRoundId;
    mapping(uint80 => RoundData) private rounds;

    // --- 事件 ---
    event PriceUpdated(uint80 indexed roundId, int256 price, uint256 timestamp);
    event PoolAdded(address indexed pool);
    event PoolRemoved(address indexed pool);
    event OracleAdded(address indexed oracle);
    event OracleRemoved(address indexed oracle);
    event FeederUpdated(address indexed feeder, bool status);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    // --- 修饰符 ---
    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlyFeeder() {
        require(feeders[msg.sender], "Not feeder");
        _;
    }

    // --- 构造函数 ---
    constructor(
        string memory desc,
        uint8 dec,
        PriceSourceType _sourceType,
        address _quoteToken
    ) {
        owner = msg.sender;
        _description = desc;
        _decimals = dec;
        sourceType = _sourceType;
        quoteToken = _quoteToken;
        feeders[msg.sender] = true;
    }

    // ========== 管理函数 ==========

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "Zero address");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    // --- Pool 管理 ---
    function addPool(address pool) external onlyOwner {
        require(pool != address(0), "Zero address");
        pools.push(pool);
        emit PoolAdded(pool);
    }

    function removePool(uint256 index) external onlyOwner {
        require(index < pools.length, "Invalid index");
        emit PoolRemoved(pools[index]);
        pools[index] = pools[pools.length - 1];
        pools.pop();
    }

    function getPoolCount() external view returns (uint256) {
        return pools.length;
    }

    // --- Feeder 管理 ---
    function setFeeder(address feeder, bool status) external onlyOwner {
        feeders[feeder] = status;
        emit FeederUpdated(feeder, status);
    }

    // --- Oracle 管理 ---
    function addOracle(address oracle) external onlyOwner {
        require(oracle != address(0), "Zero address");
        oracles.push(oracle);
        emit OracleAdded(oracle);
    }

    function removeOracle(uint256 index) external onlyOwner {
        require(index < oracles.length, "Invalid index");
        emit OracleRemoved(oracles[index]);
        oracles[index] = oracles[oracles.length - 1];
        oracles.pop();
    }

    function getOracleCount() external view returns (uint256) {
        return oracles.length;
    }

    // ========== Offline 模式：推送价格 ==========

    function pushPrice(int256 price) external onlyFeeder {
        require(sourceType == PriceSourceType.OFFLINE, "Not offline mode");
        require(price > 0, "Invalid price");

        currentRoundId++;
        rounds[currentRoundId] = RoundData({
            answer: price,
            startedAt: block.timestamp,
            updatedAt: block.timestamp
        });

        emit PriceUpdated(currentRoundId, price, block.timestamp);
    }

    // ========== 价格读取（核心逻辑） ==========

    function _getLatestPrice() internal view returns (int256) {
        if (sourceType == PriceSourceType.POOL) {
            return _getPriceFromPools();
        } else if (sourceType == PriceSourceType.OFFLINE) {
            require(currentRoundId > 0, "No price data");
            return rounds[currentRoundId].answer;
        } else {
            return _getPriceFromOracles();
        }
    }

    /**
     * @dev 从多个 Uniswap V2 池子获取价格并取平均值
     */
    function _getPriceFromPools() internal view returns (int256) {
        uint256 len = pools.length;
        require(len > 0, "No pools configured");

        uint256 totalPrice = 0;

        for (uint256 i = 0; i < len; i++) {
            IUniswapV2Pair pair = IUniswapV2Pair(pools[i]);
            (uint112 reserve0, uint112 reserve1, ) = pair.getReserves();
            require(reserve0 > 0 && reserve1 > 0, "Empty reserves");

            address token0 = pair.token0();
            address token1 = pair.token1();

            uint8 decimals0 = IERC20Metadata(token0).decimals();
            uint8 decimals1 = IERC20Metadata(token1).decimals();

            uint256 price;
            if (token1 == quoteToken) {
                // price = reserve1 / reserve0，标准化到 _decimals 精度
                price = (uint256(reserve1) * (10 ** _decimals) * (10 ** decimals0))
                    / (uint256(reserve0) * (10 ** decimals1));
            } else if (token0 == quoteToken) {
                // price = reserve0 / reserve1
                price = (uint256(reserve0) * (10 ** _decimals) * (10 ** decimals1))
                    / (uint256(reserve1) * (10 ** decimals0));
            } else {
                revert("Quote token not in pair");
            }

            totalPrice += price;
        }

        return int256(totalPrice / len);
    }

    /**
     * @dev 从多个外部 oracle 获取价格并取平均值
     */
    function _getPriceFromOracles() internal view returns (int256) {
        uint256 len = oracles.length;
        require(len > 0, "No oracles configured");

        int256 totalPrice = 0;

        for (uint256 i = 0; i < len; i++) {
            (, int256 price, , , ) = IAggregatorV3Interface(oracles[i]).latestRoundData();
            require(price > 0, "Invalid oracle price");
            totalPrice += price;
        }

        return totalPrice / int256(len);
    }

    // ========== AggregatorV3Interface 实现 ==========

    function decimals() external view override returns (uint8) {
        return _decimals;
    }

    function description() external view override returns (string memory) {
        return _description;
    }

    function version() external pure override returns (uint256) {
        return 1;
    }

    function latestRoundData()
        external
        view
        override
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        )
    {
        int256 price = _getLatestPrice();

        if (sourceType == PriceSourceType.OFFLINE && currentRoundId > 0) {
            RoundData memory rd = rounds[currentRoundId];
            return (currentRoundId, rd.answer, rd.startedAt, rd.updatedAt, currentRoundId);
        }

        return (currentRoundId + 1, price, block.timestamp, block.timestamp, currentRoundId + 1);
    }

    function getRoundData(uint80 _roundId)
        external
        view
        override
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        )
    {
        if (sourceType == PriceSourceType.OFFLINE) {
            require(_roundId > 0 && _roundId <= currentRoundId, "Round not available");
            RoundData memory rd = rounds[_roundId];
            return (_roundId, rd.answer, rd.startedAt, rd.updatedAt, _roundId);
        }

        // Pool 和 Oracle 模式没有历史轮次，返回当前价格
        int256 price = _getLatestPrice();
        return (_roundId, price, block.timestamp, block.timestamp, _roundId);
    }

    // ========== AggregatorV2 兼容接口 ==========

    function latestAnswer() external view override returns (int256) {
        return _getLatestPrice();
    }

    function latestTimestamp() external view override returns (uint256) {
        if (sourceType == PriceSourceType.OFFLINE && currentRoundId > 0) {
            return rounds[currentRoundId].updatedAt;
        }
        return block.timestamp;
    }

    function latestRound() external view override returns (uint256) {
        if (sourceType == PriceSourceType.OFFLINE) {
            return currentRoundId;
        }
        return block.timestamp; // Pool/Oracle 模式用时间戳作为伪轮次
    }

    function getAnswer(uint256 roundId) external view override returns (int256) {
        if (sourceType == PriceSourceType.OFFLINE) {
            require(roundId > 0 && roundId <= currentRoundId, "Round not available");
            return rounds[uint80(roundId)].answer;
        }
        return _getLatestPrice();
    }

    function getTimestamp(uint256 roundId) external view override returns (uint256) {
        if (sourceType == PriceSourceType.OFFLINE) {
            require(roundId > 0 && roundId <= currentRoundId, "Round not available");
            return rounds[uint80(roundId)].updatedAt;
        }
        return block.timestamp;
    }
}
