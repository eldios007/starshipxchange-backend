import { query } from '../database';
import { v4 as uuidv4 } from 'uuid';
import { StripePaymentService } from './stripe';
import { GiftCardVerificationService } from './giftCardVerification';

export class EscrowEngine {
  // Lock funds in escrow
  static async lockEscrow(tradeId: string, amount: number, currency: string) {
    try {
      const escrowId = uuidv4();
      await query(
        `INSERT INTO escrow_holds (id, trade_id, amount, currency, status)
         VALUES ($1, $2, $3, $4, 'locked')`,
        [escrowId, tradeId, amount, currency]
      );

      // Update trade status
      await query(
        'UPDATE trades SET checkpoint = 2, status = $1 WHERE id = $2',
        ['escrow_locked', tradeId]
      );

      return { escrowId, status: 'locked' };
    } catch (error) {
      console.error('Escrow lock error:', error);
      throw error;
    }
  }

  // Release escrow (complete trade)
  static async releaseEscrow(tradeId: string) {
    try {
      const tradeResult = await query(
        `SELECT t.*, e.amount as escrow_amount FROM trades t
         JOIN escrow_holds e ON t.id = e.trade_id
         WHERE t.id = $1`,
        [tradeId]
      );

      if (tradeResult.rows.length === 0) throw new Error('Trade not found');

      const trade = tradeResult.rows[0];

      // Release escrow
      await query(
        `UPDATE escrow_holds SET status = 'released', released_at = NOW()
         WHERE trade_id = $1`,
        [tradeId]
      );

      // Transfer funds from buyer to seller
      await query(
        `UPDATE wallets SET in_escrow = in_escrow - $1, available_balance = available_balance - $1
         WHERE user_id = $2 AND asset_type = 'USD'`,
        [trade.escrow_amount, trade.buyer_id]
      );

      await query(
        `UPDATE wallets SET balance = balance + $1, available_balance = available_balance + $1
         WHERE user_id = $2 AND asset_type = 'USD'`,
        [trade.escrow_amount, trade.seller_id]
      );

      // Update trade
      await query(
        'UPDATE trades SET checkpoint = 4, status = $1 WHERE id = $2',
        ['completed', tradeId]
      );

      return { status: 'released' };
    } catch (error) {
      console.error('Escrow release error:', error);
      throw error;
    }
  }

  // Refund escrow (dispute or failure)
  static async refundEscrow(tradeId: string, reason: string) {
    try {
      const tradeResult = await query(
        `SELECT t.buyer_id, e.amount FROM trades t
         JOIN escrow_holds e ON t.id = e.trade_id
         WHERE t.id = $1`,
        [tradeId]
      );

      if (tradeResult.rows.length === 0) throw new Error('Trade not found');

      const { buyer_id, amount } = tradeResult.rows[0];

      // Refund to buyer
      await query(
        `UPDATE wallets SET in_escrow = in_escrow - $1, available_balance = available_balance + $1
         WHERE user_id = $2 AND asset_type = 'USD'`,
        [amount, buyer_id]
      );

      // Update escrow
      await query(
        `UPDATE escrow_holds SET status = 'refunded', refunded_at = NOW()
         WHERE trade_id = $1`,
        [tradeId]
      );

      // Update trade
      await query(
        'UPDATE trades SET status = $1 WHERE id = $2',
        ['refunded', tradeId]
      );

      // Create dispute record
      await query(
        `INSERT INTO disputes (id, trade_id, opened_by_id, reason, status)
         VALUES ($1, $2, $3, $4, 'resolved')`,
        [uuidv4(), tradeId, buyer_id, reason]
      );

      return { status: 'refunded', reason };
    } catch (error) {
      console.error('Escrow refund error:', error);
      throw error;
    }
  }

  // Complete full trade workflow
  static async completeTrade(tradeId: string) {
    try {
      const tradeResult = await query(
        'SELECT * FROM trades WHERE id = $1',
        [tradeId]
      );

      if (tradeResult.rows.length === 0) throw new Error('Trade not found');

      const trade = tradeResult.rows[0];

      // Step 1: Verify gift card (checkpoint 3)
      if (trade.asset_category === 'gift_card') {
        const verification = await GiftCardVerificationService.redeemGiftCard(
          tradeId,
          trade.asset_type,
          'PLACEHOLDER_CODE'
        );

        if (!verification.verified) {
          await this.refundEscrow(tradeId, 'Gift card verification failed');
          return { status: 'verification_failed' };
        }
      }

      // Step 2: Release escrow (checkpoint 4)
      await this.releaseEscrow(tradeId);

      return { status: 'completed' };
    } catch (error) {
      console.error('Trade completion error:', error);
      throw error;
    }
  }
}
