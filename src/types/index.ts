import { TrxType } from '../enums';

export interface User {
    userId: string;
    balance: number;
}

export type TransactionType = TrxType;

export interface TransactionInput {
    idempotentKey: string;
    userId: string;
    amount: number; // We'll handle string-to-number conversion at the entry point
    type: TransactionType;
}