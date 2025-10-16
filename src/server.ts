// src/server.ts

import express, { Request, Response } from 'express';
import cors from 'cors';
import path from 'path';
import { ensureTables } from './services/initDb';
import { CONFIG } from './config/exampleEnv';
import { InvalidTransactionError, InsufficientFundsError, IdempotencyKeyViolationError } from './errors';
import { retrieveCurrentBalance, UserNotFoundError } from './handlers/retrieveBalance';
import { transact } from './handlers/transact';
const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());

// Serve the static UI file from the 'public' directory
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/', (req: Request, res: Response) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// API to check user balance
app.get('/balance/:userId', async (req: Request, res: Response) => {
    try {
        const { userId } = req.params;
        const balance = await retrieveCurrentBalance(userId);
        res.json({ userId, balance });
    } catch (error) {
        if (error instanceof UserNotFoundError) {
            return res.status(404).json({ error: error.message });
        }
        console.error(error);
        res.status(500).json({ error: 'An internal server error occurred.' });
    }
});

// API to perform a transaction (credit/debit)
app.post('/transact', async (req: Request, res: Response) => {
    try {
        const { idempotentKey, userId, amount, type } = req.body;
        
        if (!idempotentKey || !userId || !amount || !type) {
            return res.status(400).json({ error: 'Missing required transaction fields.' });
        }

        const numericAmount = parseFloat(amount);
        if (isNaN(numericAmount)) {
            return res.status(400).json({ error: 'Amount must be a valid number.' });
        }

        const result = await transact({ idempotentKey, userId, amount: numericAmount, type });
        res.status(200).json(result);
    } catch (error) {
        if (error instanceof InvalidTransactionError) {
            return res.status(400).json({ error: error.message });
        }
        if (error instanceof InsufficientFundsError) {
            return res.status(400).json({ error: error.message });
        }
        if (error instanceof IdempotencyKeyViolationError) {
            return res.status(409).json({ error: error.message });
        }
        if (error instanceof UserNotFoundError) {
            return res.status(404).json({ error: error.message });
        }
        console.error(error);
        res.status(500).json({ error: 'An internal server error occurred.' });
    }
});


console.log('[server] Starting up with hardcoded CONFIG =>', CONFIG);
ensureTables()
    .catch(err => console.error('Failed to ensure DynamoDB tables:', err))
    .finally(() => {
        app.listen(PORT, () => {
                console.log(`Server is running at http://localhost:${PORT}`);
        });
    });