// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice A non-custodial invoice payment contract for one ERC-20 token.
/// @dev Prototype only. The merchant creates invoices on chain, and each invoice
///      can be paid at most once. All funds go directly from buyer to merchant.
contract StablePay is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status { None, Pending, Paid, Cancelled }

    struct Invoice {
        address merchant;
        uint256 amount;
        address payer;
        Status status;
    }

    address public immutable shop;
    IERC20 public immutable paymentToken;
    mapping(bytes32 => Invoice) public invoices;

    event InvoiceCreated(bytes32 indexed invoiceId, address indexed merchant, uint256 amount);
    event InvoicePaid(bytes32 indexed invoiceId, address indexed payer, address indexed merchant, uint256 amount);
    event InvoiceCancelled(bytes32 indexed invoiceId, address indexed merchant);

    constructor(address tokenAddress) {
        require(tokenAddress != address(0), "INVALID_TOKEN");
        shop = msg.sender;
        paymentToken = IERC20(tokenAddress);
    }

    function createInvoice(bytes32 invoiceId, uint256 amount) external {
        require(msg.sender == shop, "ONLY_SHOP");
        require(invoiceId != bytes32(0), "INVALID_ID");
        require(amount > 0, "INVALID_AMOUNT");
        require(invoices[invoiceId].status == Status.None, "INVOICE_EXISTS");

        invoices[invoiceId] = Invoice({
            merchant: msg.sender,
            amount: amount,
            payer: address(0),
            status: Status.Pending
        });

        emit InvoiceCreated(invoiceId, msg.sender, amount);
    }

    function payInvoice(bytes32 invoiceId) external nonReentrant {
        Invoice storage invoice = invoices[invoiceId];
        require(invoice.status == Status.Pending, "NOT_PENDING");

        require(msg.sender != invoice.merchant, "SELF_PAYMENT");

        // Checks-effects-interactions + guard: reentrant/double payment is blocked.
        invoice.status = Status.Paid;
        invoice.payer = msg.sender;
        paymentToken.safeTransferFrom(msg.sender, invoice.merchant, invoice.amount);

        emit InvoicePaid(invoiceId, msg.sender, invoice.merchant, invoice.amount);
    }

    function cancelInvoice(bytes32 invoiceId) external {
        Invoice storage invoice = invoices[invoiceId];
        require(invoice.status == Status.Pending, "NOT_PENDING");
        require(invoice.merchant == msg.sender, "NOT_MERCHANT");
        invoice.status = Status.Cancelled;
        emit InvoiceCancelled(invoiceId, msg.sender);
    }
}
