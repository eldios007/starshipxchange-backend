import axios from 'axios';
import { query } from '../database';
import { v4 as uuidv4 } from 'uuid';

export class GiftCardVerificationService {
  // Verify gift card balance
  static async verifyGiftCard(
    issuer: string,
    cardCode: string,
    amount: number
  ): Promise<{ valid: boolean; balance?: number }> {
    try {
      // In production, integrate with real verification APIs:
      // - Amazon: AWS Gift Card API
      // - Apple: Apple's verification system
      // - Google Play: Google Play Services API
      // - Steam: Steamworks API
      // Or use a third-party service like CardCash, Giftcard.com, etc.

      const verificationUrl = process.env.GIFTCARD_API_URL || 'https://api.giftcard-verifier.com';

      const response = await axios.post(`${verificationUrl}/verify`, {
        cardCode: this.encryptCardCode(cardCode),
        issuer,
        amount,
        apiKey: process.env.GIFTCARD_API_KEY,
      });

      return {
        valid: response.data.valid,
        balance: response.data.balance,
      };
    } catch (error) {
      console.error(`Gift card verification failed for ${issuer}:`, error);
      // Return conservative failure on error
      return { valid: false };
    }
  }

  // Redeem gift card code
  static async redeemGiftCard(
    tradeId: string,
    issuer: string,
    cardCode: string
  ) {
    try {
      // Verify card first
      const verification = await this.verifyGiftCard(issuer, cardCode, 0);

      if (!verification.valid) {
        throw new Error('Gift card verification failed');
      }

      // Log verification
      await query(
        `INSERT INTO verifications (id, trade_id, verification_type, status, asset_code, issuer_response)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          uuidv4(),
          tradeId,
          'gift_card',
          'verified',
          cardCode,
          JSON.stringify({ issuer, verified: true, timestamp: new Date() }),
        ]
      );

      // Update trade status
      await query(
        'UPDATE trades SET status = $1, checkpoint = 4 WHERE id = $2',
        ['verification_cleared', tradeId]
      );

      return { verified: true };
    } catch (error) {
      console.error('Gift card redemption error:', error);
      throw error;
    }
  }

  private static encryptCardCode(code: string): string {
    // In production, use proper encryption
    return Buffer.from(code).toString('base64');
  }
}
