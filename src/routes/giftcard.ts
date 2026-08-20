import { Router, Request, Response } from 'express';
import { AppError } from '../middleware/errorHandler';
import { GiftCardVerificationService } from '../services/giftCardVerification';

const router = Router();

// Verify gift card
router.post('/verify', async (req: Request, res: Response, next) => {
  try {
    const { issuer, cardCode, amount } = req.body;

    if (!issuer || !cardCode || !amount) {
      throw new AppError('Missing required fields', 400);
    }

    const result = await GiftCardVerificationService.verifyGiftCard(
      issuer,
      cardCode,
      amount
    );

    res.json(result);
  } catch (error) {
    next(error);
  }
});

// Redeem gift card in trade
router.post('/redeem/:tradeId', async (req: Request, res: Response, next) => {
  try {
    const { tradeId } = req.params;
    const { issuer, cardCode } = req.body;
    const userId = req.user?.userId;

    if (!userId) throw new AppError('Unauthorized', 401);
    if (!issuer || !cardCode) throw new AppError('Missing required fields', 400);

    const result = await GiftCardVerificationService.redeemGiftCard(
      tradeId,
      issuer,
      cardCode
    );

    res.json(result);
  } catch (error) {
    next(error);
  }
});

export default router;
