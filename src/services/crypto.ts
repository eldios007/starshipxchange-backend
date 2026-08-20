import { ethers } from 'ethers';
import Web3 from 'web3';
import { query } from '../database';
import { v4 as uuidv4 } from 'uuid';

const web3 = new Web3(process.env.WEB3_PROVIDER_URL || 'http://localhost:8545');
const ethProvider = new ethers.JsonRpcProvider(process.env.WEB3_PROVIDER_URL);

export class CryptoWalletService {
  // Generate new wallet for user
  static async generateWallet(userId: string) {
    try {
      const wallet = ethers.Wallet.createRandom();

      // In production, encrypt this with a key management service
      // DO NOT store plain private keys!
      const encryptedKey = Buffer.from(wallet.privateKey).toString('base64');

      await query(
        `UPDATE users SET encrypted_wallet_key = $1 WHERE id = $2`,
        [encryptedKey, userId]
      );

      return {
        address: wallet.address,
        publicKey: wallet.publicKey,
      };
    } catch (error) {
      console.error('Wallet generation error:', error);
      throw error;
    }
  }

  // Send crypto
  static async sendCrypto(
    userId: string,
    recipientAddress: string,
    amount: number,
    tokenSymbol: string
  ) {
    try {
      // Verify wallet exists
      const userResult = await query(
        'SELECT encrypted_wallet_key FROM users WHERE id = $1',
        [userId]
      );

      if (userResult.rows.length === 0 || !userResult.rows[0].encrypted_wallet_key) {
        throw new Error('User wallet not found');
      }

      // Decrypt wallet (this is simplified - use proper KMS in production)
      const encryptedKey = userResult.rows[0].encrypted_wallet_key;
      const privateKey = Buffer.from(encryptedKey, 'base64').toString();
      const signer = new ethers.Wallet(privateKey, ethProvider);

      let tx;

      if (tokenSymbol === 'ETH') {
        // Send ETH
        tx = await signer.sendTransaction({
          to: recipientAddress,
          value: ethers.parseEther(amount.toString()),
        });
      } else {
        // Send ERC-20 token
        const tokenAddress = this.getTokenAddress(tokenSymbol);
        const contract = new ethers.Contract(
          tokenAddress,
          [
            'function transfer(address to, uint256 amount) public returns (bool)',
            'function decimals() public view returns (uint8)',
          ],
          signer
        );

        const decimals = await contract.decimals();
        const amountWithDecimals = ethers.parseUnits(amount.toString(), decimals);
        tx = await contract.transfer(recipientAddress, amountWithDecimals);
      }

      // Record transaction
      const walletResult = await query(
        'SELECT id FROM wallets WHERE user_id = $1 AND asset_type = $2',
        [userId, tokenSymbol]
      );

      if (walletResult.rows.length > 0) {
        await query(
          `INSERT INTO wallet_transactions (id, wallet_id, tx_type, amount, status, reference_id)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [uuidv4(), walletResult.rows[0].id, 'crypto_send', amount, 'pending', tx.hash]
        );
      }

      return { txHash: tx.hash, status: 'pending' };
    } catch (error) {
      console.error('Crypto send error:', error);
      throw error;
    }
  }

  // Monitor incoming crypto
  static async monitorIncomingTransaction(
    userId: string,
    tokenSymbol: string,
    txHash: string
  ) {
    try {
      const receipt = await ethProvider.getTransactionReceipt(txHash);

      if (receipt && receipt.status === 1) {
        const amount = Number(ethers.formatUnits(receipt.value || '0', 18));

        // Credit wallet
        await query(
          `UPDATE wallets SET balance = balance + $1, available_balance = available_balance + $1
           WHERE user_id = $2 AND asset_type = $3`,
          [amount, userId, tokenSymbol]
        );

        // Update transaction
        await query(
          `UPDATE wallet_transactions SET status = $1, completed_at = NOW()
           WHERE reference_id = $2`,
          ['completed', txHash]
        );

        return { confirmed: true, amount };
      }

      return { confirmed: false };
    } catch (error) {
      console.error('Crypto monitoring error:', error);
      throw error;
    }
  }

  private static getTokenAddress(symbol: string): string {
    const addresses: { [key: string]: string } = {
      USDT: '0xdac17f958d2ee523a2206206994597c13d831ec7',
      USDC: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      DAI: '0x6b175474e89094c44da98b954eedeac495271d0f',
    };
    return addresses[symbol] || '';
  }
}
