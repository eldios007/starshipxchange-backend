import { Router, Request, Response } from 'express';
import { AppError } from '../middleware/errorHandler';
import { KYCService } from '../services/kyc';

const router = Router();

// Initiate KYC verification
router.post('/verify', async (req: Request, res: Response, next) => {
  try {
    const { fullName, dob, idType, idNumber } = req.body;
    const userId = req.user?.userId;

    if (!userId) throw new AppError('Unauthorized', 401);
    if (!fullName || !dob || !idType || !idNumber) {
      throw new AppError('Missing required fields', 400);
    }

    const result = await KYCService.initiateKYC(
      userId,
      fullName,
      dob,
      idType,
      idNumber
    );

    res.json(result);
  } catch (error) {
    next(error);
  }
});

// Check KYC status
router.get('/status', async (req: Request, res: Response, next) => {
  try {
    const userId = req.user?.userId;
    if (!userId) throw new AppError('Unauthorized', 401);

    const verified = await KYCService.isVerified(userId);
    res.json({ verified });
  } catch (error) {
    next(error);
  }
});

// KYC webhook callback
router.post('/webhook', async (req: Request, res: Response, next) => {
  try {
    const { applicantId, status, verified } = req.body;

    if (!applicantId) throw new AppError('Missing applicantId', 400);

    await KYCService.handleKYCCallback(applicantId, status, verified);
    res.json({ received: true });
  } catch (error) {
    next(error);
  }
});

export default router;
