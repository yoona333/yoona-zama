// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {
    ConfidentialFungibleToken,
    euint64
} from "@openzeppelin/confidential-contracts/token/ConfidentialFungibleToken.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {SepoliaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

contract ConfidentialLPToken is ConfidentialFungibleToken, Ownable, SepoliaConfig {
    constructor(
        string memory name_,
        string memory symbol_,
        string memory uri_
    ) ConfidentialFungibleToken(name_, symbol_, uri_) Ownable(msg.sender) {}

    function mint(address to, euint64 amount) external onlyOwner {
        _mint(to, amount);
        FHE.allowThis(amount);
        FHE.allow(amount, to);
    }

    function burn(address from, euint64 amount) external onlyOwner {
        _burn(from, amount);
    }
}
