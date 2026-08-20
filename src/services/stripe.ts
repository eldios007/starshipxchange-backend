import Stripe from 'stripe';
import { query } from '../database';
import { v4 as uuidv4 } from 'uuid';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || '', {
  apiVersion: '2023-10-16',
});

export class StripePaymentService {
  // Create payment intent for deposit
  static async createPaymentIntent(userId: string, amount: number, description: string) {
    try {
      // Get or create Stripe customer
      const userResult = await query('SELECT id, email FROM users WHERE id = $1', [userId]);
      if (userResult.rows.length === 0) throw new Error('User not found');

      const user = userResult.rows[0];

      const paymentIntent = await stripe.paymentIntents.create({
        amount: Math.round(amount * 100), // Convert to cents
        currency: 'usd',
        description: description || `StarshipXchange Deposit - ${amount} USD`,
        metadata: {
          userId,
          type: 'deposit',
        },
      });

      // Record pending transaction
      const walletResult = await query(
        'SELECT id FROM wallets WHERE user_id = $1 AND asset_type = $2',
        [userId, 'USD']
      );

      if (walletResult.rows.length > 0) {
        await query(
          `INSERT INTO wallet_transactions (id, wallet_id, tx_type, amount, status, reference_id)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [uuidv4(), walletResult.rows[0].id, 'deposit', amount, 'pending', paymentIntent.id]
        );
      }

      return {
        clientSecret: paymentIntent.client_secret,
        paymentIntentId: paymentIntent.id,
      };
    } catch (error) {
      console.error('Stripe payment intent error:', error);
      throw error;
    }
  }

  // Confirm payment and credit wallet
  static async confirmPayment(userId: string, paymentIntentId: string) {
    try {
      const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);

      if (paymentIntent.status === 'succeeded') {
        const amount = paymentIntent.amount / 100; // Convert from cents

        // Credit user's wallet
        await query(
          `UPDATE wallets SET balance = balance + $1, available_balance = available_balance + $1
           WHERE user_id = $2 AND asset_type = 'USD'`,
          [amount, userId]
        );

        // Update transaction status
        await query(
          `UPDATE wallet_transactions SET status = $1, completed_at = NOW()
           WHERE reference_id = $2`,
          ['completed', paymentIntentId]
        );

        return { success: true, amount, status: 'completed' };
      }

      return { success: false, status: paymentIntent.status };
    } catch (error) {
      console.error('Stripe confirmation error:', error);
      throw error;
    }
  }

  // Create payout (withdrawal to bank account)
  static async createPayout(userId: string, amount: number, bankAccountId: string) {
    try {
      // Lock funds in escrow first
      const walletResult = await query(
        'SELECT id, available_balance FROM wallets WHERE user_id = $1 AND asset_type = $2',
        [userId, 'USD']
      );

      if (walletResult.rows.length === 0) throw new Error('Wallet not found');
      const wallet = walletResult.rows[0];

      if (parseFloat(wallet.available_balance) < amount) {
        throw new Error('Insufficient balance');
      }

      // Lock funds
      await query(
        `UPDATE wallets SET available_balance = available_balance - $1, in_escrow = in_escrow + $1
         WHERE id = $2`,
        [amount, wallet.id]
      );

      // Create payout
      const payout = await stripe.payouts.create({
        amount: Math.round(amount * 100),
        currency: 'usd',
        destination: bankAccountId,
        metadata: {
          userId,
          type: 'withdrawal',
        },
      });

      // Record transaction
      await query(
        `INSERT INTO wallet_transactions (id, wallet_id, tx_type, amount, status, reference_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [uuidv4(), wallet.id, 'withdrawal', amount, 'pending', payout.id]
      );

      return {
        payoutId: payout.id,
        status: payout.status,
        amount,
      };
    } catch (error) {
      console.error('Stripe payout error:', error);
      throw error;
    }
  }

  // Handle Stripe webhook events
  static async handleWebhookEvent(event: any) {
    try {
      switch (event.type) {
        case 'payment_intent.succeeded': {
          const paymentIntent = event.data.object;
          const userId = paymentIntent.metadata?.userId;
          if (userId) {
            await this.confirmPayment(userId, paymentIntent.id);
          }
          break;
        }

        case 'payment_intent.payment_failed': {
          const paymentIntent = event.data.object;
          await query(
            `UPDATE wallet_transactions SET status = $1
             WHERE reference_id = $2`,
            ['failed', paymentIntent.id]
          );
          break;
        }

        case 'payout.paid': {
          const payout = event.data.object;
          await query(
            `UPDATE wallet_transactions SET status = $1, completed_at = NOW()
             WHERE reference_id = $2`,
            ['completed', payout.id]
          );
          break;
        }

        case 'payout.failed': {
          const payout = event.data.object;
          const txResult = await query(
            `SELECT wt.id, wt.wallet_id, wt.amount FROM wallet_transactions wt
             WHERE wt.reference_id = $1`,
            [payout.id]
          );

          if (txResult.rows.length > 0) {
            const tx = txResult.rows[0];
            // Refund locked funds
            await query(
              `UPDATE wallets SET in_escrow = in_escrow - $1, available_balance = available_balance + $1
               WHERE id = $2`,
              [tx.amount, tx.wallet_id]
            );

            await query(
              `UPDATE wallet_transactions SET status = $1
               WHERE reference_id = $2`,
              ['failed', payout.id]
            );
          }
          break;
        }
      }
    } catch (error) {
      console.error('Webhook handling error:', error);
    }
  }

  // Verify Stripe webhook signature
  static verifyWebhookSignature(body: any, signature: string): any {
    try {
      return stripe.webhooks.constructEvent(
        body,
        signature,
        process.env.STRIPE_WEBHOOK_SECRET || ''
      );
    } catch (error) {
      throw new Error('Webhook signature verification failed');
    }
  }
}
