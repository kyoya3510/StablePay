// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Educational mock token with a six-decimal USD-like denomination.
/// @dev NOT backed by dollars, NOT a real stablecoin, and NOT for production.
contract MockUSD is ERC20 {
    address public immutable minter;

    constructor() ERC20("Demo USD", "dUSD") {
        minter = msg.sender;
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        require(msg.sender == minter, "ONLY_MINTER");
        _mint(to, amount);
    }
}
