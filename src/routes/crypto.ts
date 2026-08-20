import { Router, Request, Response } from 'express';
import { AppError } from '../middleware/errorHandler';
import { CryptoWalletService } from '../services/crypto';

const router = Router();

// Generate wallet for user
router.post('/wallet/generate', async (req: Request, res: Response, next) => {
  try {
    const userId = req.user?.userId;
    if (!userId) throw new AppError('Unauthorized', 401);

    const wallet = await CryptoWalletService.generateWallet(userId);
    res.json({ wallet });
  } catch (error) {
    next(error);
  }
});

// Send crypto
router.post('/send', async (req: Request, res: Response, next) => {
  try {
    const { recipientAddress, amount, tokenSymbol } = req.body;
    const userId = req.user?.userId;

    if (!userId) throw new AppError('Unauthorized', 401);
    if (!recipientAddress || !amount || !tokenSymbol) {
      throw new AppError('Missing required fields', 400);
    }

    const result = await CryptoWalletService.sendCrypto(
      userId,
      recipientAddress,
      amount,
      tokenSymbol
    );

    res.json(result);
  } catch (error) {
    next(error);
  }
});

// Monitor incoming transaction
router.post('/monitor', async (req: Request, res: Response, next) => {
  try {
    const { txHash, tokenSymbol } = req.body;
    const userId = req.user?.userId;

    if (!userId) throw new AppError('Unauthorized', 401);
    if (!txHash || !tokenSymbol) throw new AppError('Missing required fields', 400);

    const result = await CryptoWalletService.monitorIncomingTransaction(
      userId,
      tokenSymbol,
      txHash
    );

    res.json(result);
  } catch (error) {
    next(error);
  }
});

export default router;
