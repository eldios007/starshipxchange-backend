import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { AppError } from '../middleware/errorHandler';
import { StripePaymentService } from '../services/stripe';
import { query } from '../database';
import crypto from 'crypto';

const router = Router();

// Create payment intent for deposit
router.post('/deposit', async (req: Request, res: Response, next) => {
  try {
    const { amount } = req.body;
    const userId = req.user?.userId;

    if (!userId) throw new AppError('Unauthorized', 401);
    if (!amount || amount < 10) throw new AppError('Minimum deposit is $10', 400);

    const payment = await StripePaymentService.createPaymentIntent(
      userId,
      amount,
      `StarshipXchange Deposit - $${amount}`
    );

    res.json(payment);
  } catch (error) {
    next(error);
  }
});

// Confirm deposit payment
router.post('/confirm-deposit', async (req: Request, res: Response, next) => {
  try {
    const { paymentIntentId } = req.body;
    const userId = req.user?.userId;

    if (!userId) throw new AppError('Unauthorized', 401);
    if (!paymentIntentId) throw new AppError('Missing paymentIntentId', 400);

    const result = await StripePaymentService.confirmPayment(userId, paymentIntentId);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// Initiate withdrawal
router.post('/withdraw', async (req: Request, res: Response, next) => {
  try {
    const { amount, bankAccountId } = req.body;
    const userId = req.user?.userId;

    if (!userId) throw new AppError('Unauthorized', 401);
    if (!amount || amount < 50) throw new AppError('Minimum withdrawal is $50', 400);
    if (!bankAccountId) throw new AppError('Bank account ID required', 400);

    const payout = await StripePaymentService.createPayout(userId, amount, bankAccountId);
    res.json(payout);
  } catch (error) {
    next(error);
  }
});

// Handle Stripe webhook
router.post('/webhook', async (req: Request, res: Response, next) => {
  try {
    const signature = req.headers['stripe-signature'] as string;

    if (!signature) {
      throw new AppError('Missing webhook signature', 400);
    }

    const event = StripePaymentService.verifyWebhookSignature(req.body, signature);
    await StripePaymentService.handleWebhookEvent(event);

    res.json({ received: true });
  } catch (error) {
    next(error);
  }
});

export default router;
