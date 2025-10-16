import { transact } from '../src/handlers/transact';
import { retrieveCurrentBalance } from '../src/handlers/retrieveBalance';
import { InsufficientFundsError, InvalidTransactionError } from '../src/errors';
import { TrxStatus, TrxType } from '../src/enums';
import { docClient } from '../src/services/dynamoDbClient';
import { DeleteCommand, PutCommand, GetCommand } from '@aws-sdk/lib-dynamodb';

const USERS_TABLE_NAME = 'Users';
const TRANSACTIONS_TABLE_NAME = 'Transactions';


const userId = 'test-user-123';

describe('Transaction Handlers', () => {
    async function setupUser(initialBalance: number) {
        await cleanupUser();
        await docClient.send(new PutCommand({
            TableName: USERS_TABLE_NAME,
            Item: { userId, balance: initialBalance },
            ConditionExpression: 'attribute_not_exists(userId)',
        }));
    }

    async function cleanupUser() {
        try {
            await docClient.send(new DeleteCommand({
                TableName: USERS_TABLE_NAME,
                Key: { userId }
            }));
        } catch (error) {
            console.error('Error cleaning up user:', error);
        }
    }

    async function cleanupTransactions(keys: string[]) {
        for (const key of keys) {
            try {
                await docClient.send(new DeleteCommand({
                    TableName: TRANSACTIONS_TABLE_NAME,
                    Key: { idempotentKey: key }
                }));
            } catch (error) {
                console.error(`Error cleaning up transaction with key ${key}:`, error);
            }
        }
    }

    beforeEach(async () => {
        await cleanupUser();
        await cleanupTransactions(['race-debit-A', 'race-debit-B', 'test-key-1', 'test-key-2', 'test-key-reuse']);
    });

    afterEach(async () => {
        await cleanupUser();
        await cleanupTransactions(['race-debit-A', 'race-debit-B', 'test-key-1', 'test-key-2', 'test-key-reuse']);
    });

    describe('transact', () => {
        it('should successfully process a credit transaction', async () => {
            await setupUser(100);

            const transaction = {
                idempotentKey: 'test-key-1',
                userId,
                amount: 50,
                type: TrxType.CREDIT
            };

            const result = await transact(transaction);
            expect(result.message).toContain('completed successfully');

            const balance = await retrieveCurrentBalance(userId);
            expect(balance).toBe(150);
        });

        it('should successfully process a debit transaction', async () => {
            await setupUser(100);

            const transaction = {
                idempotentKey: 'test-key-2',
                userId,
                amount: 30,
                type: TrxType.DEBIT
            };

            const result = await transact(transaction);
            expect(result.message).toContain('completed successfully');

            const balance = await retrieveCurrentBalance(userId);
            expect(balance).toBe(70);
        });

        it('should reject debit transaction for insufficient funds', async () => {
            await setupUser(50);

            const transaction = {
                idempotentKey: 'test-key-1',
                userId,
                amount: 100,
                type: TrxType.DEBIT
            };

            await expect(transact(transaction)).rejects.toThrow(InsufficientFundsError);

            const balance = await retrieveCurrentBalance(userId);
            expect(balance).toBe(50);
        });

        it('should store idempotency key even for failed transactions and prevent reuse', async () => {
            await setupUser(50);

            // First, try a debit that will fail due to insufficient funds
            const failingTransaction = {
                idempotentKey: 'test-key-reuse',
                userId,
                amount: 100,
                type: TrxType.DEBIT
            };

            await expect(transact(failingTransaction)).rejects.toThrow(InsufficientFundsError);

            // Verify balance hasn't changed
            let balance = await retrieveCurrentBalance(userId);
            expect(balance).toBe(50);

            // Now try to reuse the same idempotency key for a credit transaction
            const reuseAttempt = {
                idempotentKey: 'test-key-reuse', // Same key as failed transaction
                userId,
                amount: 25,
                type: TrxType.CREDIT
            };

            // This should fail because the idempotency key was already used
            await expect(transact(reuseAttempt)).rejects.toThrow('Duplicate transaction: test-key-reuse');

            // Verify balance still hasn't changed
            balance = await retrieveCurrentBalance(userId);
            expect(balance).toBe(50);

            // Verify that the transaction record exists in the database
            const transactionRecord = await docClient.send(new GetCommand({
                TableName: TRANSACTIONS_TABLE_NAME,
                Key: { idempotentKey: 'test-key-reuse' }
            }));
            
            expect(transactionRecord.Item).toBeDefined();
            expect(transactionRecord.Item!.status).toBe(TrxStatus.FAILED);
            expect(transactionRecord.Item!.errorReason).toBe('INSUFFICIENT_FUNDS');
        });

        it('should reject invalid transaction amounts', async () => {
            await setupUser(100);

            const transaction = {
                idempotentKey: 'test-key-1',
                userId,
                amount: -10,
                type: TrxType.CREDIT
            };

            await expect(transact(transaction)).rejects.toThrow(InvalidTransactionError);
        });

        // Race condition test case
        it('should handle race conditions correctly by allowing only one of two concurrent debits', async () => {
            // 1. Setup: User starts with $100
            await setupUser(100);

            // 2. Define two conflicting transactions.
            // Each one is valid on its own, but together they would overdraft the account.
            const transactionA = { 
                idempotentKey: 'race-debit-A', 
                userId, 
                amount: 80, 
                type: TrxType.DEBIT
            };
            const transactionB = { 
                idempotentKey: 'race-debit-B', 
                userId, 
                amount: 70, 
                type: TrxType.DEBIT
            };

            // 3. Fire both requests concurrently and wait for them to settle
            const [resultA, resultB] = await Promise.allSettled([
                transact(transactionA),
                transact(transactionB)
            ]);

            // 4. Assert the outcome
            const successfulResults = [resultA, resultB].filter(res => res.status === 'fulfilled');
            const failedResults = [resultA, resultB].filter(res => res.status === 'rejected');

            // We must have exactly one success and one failure.
            expect(successfulResults.length).toBe(1);
            expect(failedResults.length).toBe(1);

            // Ensure the failed transaction was rejected for the correct reason.
            const rejectionReason = (failedResults[0] as PromiseRejectedResult).reason;
            expect(rejectionReason).toBeInstanceOf(InsufficientFundsError);

            // 5. Verify the final balance
            // The final balance must be 100 - 80 = 20 (assuming A succeeded first).
            // If B succeeded first, the balance would be 100 - 70 = 30.
            // The key is that it's one or the other, not a corrupted state.
            const finalBalance = await retrieveCurrentBalance(userId);
            const possibleBalances = [20, 30]; // 100-80=20, 100-70=30
            expect(possibleBalances.includes(finalBalance)).toBe(true);

            console.log(`Race condition test passed. Final balance is ${finalBalance}.`);
        });
    });

    describe('retrieveCurrentBalance', () => {
        it('should return the correct balance for an existing user', async () => {
            await setupUser(250);
            
            const balance = await retrieveCurrentBalance(userId);
            expect(balance).toBe(250);
        });

        it('should throw UserNotFoundError for non-existent user', async () => {
            await expect(retrieveCurrentBalance('non-existent-user')).rejects.toThrow('User with ID \'non-existent-user\' not found.');
        });
    });
});