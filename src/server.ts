import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import { Server as HTTPServer } from 'http';
import { WebSocketServer } from 'ws';

import { initDatabase } from './database';
import { initRedis } from './cache';
import authRoutes from './routes/auth';
import offerRoutes from './routes/offers';
import tradeRoutes from './routes/trades';
import walletRoutes from './routes/wallet';
import paymentRoutes from './routes/payments';
import cryptoRoutes from './routes/crypto';
import kycRoutes from './routes/kyc';
import giftcardRoutes from './routes/giftcard';
import rateRoutes from './routes/rates';
import { errorHandler } from './middleware/errorHandler';
import { authenticateJWT } from './middleware/auth';
import { rateLimiter } from './middleware/rateLimiter';
import { WebSocketHandler } from './websocket';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(helmet());
app.use(cors({ origin: process.env.FRONTEND_URL || 'http://localhost:3000' }));
app.use(morgan('dev'));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(rateLimiter);

// Initialize database and cache
initDatabase();
initRedis();

// Public Routes
app.use('/api/auth', authRoutes);
app.use('/api/rates', rateRoutes);

// Protected Routes
app.use('/api/offers', authenticateJWT, offerRoutes);
app.use('/api/trades', authenticateJWT, tradeRoutes);
app.use('/api/wallet', authenticateJWT, walletRoutes);
app.use('/api/payments', authenticateJWT, paymentRoutes);
app.use('/api/crypto', authenticateJWT, cryptoRoutes);
app.use('/api/kyc', authenticateJWT, kycRoutes);
app.use('/api/giftcard', authenticateJWT, giftcardRoutes);

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Error handler
app.use(errorHandler);

// Start server with WebSocket support
const server: HTTPServer = require('http').createServer(app);
const wss = new WebSocketServer({ server });
new WebSocketHandler(wss);

server.listen(PORT, () => {
  console.log(`\n🚀 StarshipXchange Backend Running`);
  console.log(`📍 Server: http://localhost:${PORT}`);
  console.log(`💾 Database: PostgreSQL`);
  console.log(`🔴 Cache: Redis`);
  console.log(`⚡ WebSocket: ws://localhost:${PORT}`);
  console.log(`\n✅ Payment: Stripe (Production Ready)`);
  console.log(`✅ KYC: Sumsub Integration`);
  console.log(`✅ Crypto: Ethereum/Web3`);
  console.log(`✅ Gift Cards: Verification API\n`);
});

export default app;
