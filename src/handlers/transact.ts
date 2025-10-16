import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../services/dynamoDbClient";
import { TransactionInput } from "../types";
import { TrxStatus, TrxType } from "../enums";
import { 
    InsufficientFundsError,
    IdempotencyKeyViolationError,
    UserNotFoundError,
    InvalidTransactionError
} from "../errors";

const USERS_TABLE_NAME = 'Users';
const TRANSACTIONS_TABLE_NAME = 'Transactions';

export async function transact(input: TransactionInput): Promise<{ message: string }> {
    const { idempotentKey, userId, amount, type } = input;

    if (amount <= 0) {
        throw new InvalidTransactionError("Transaction amount must be positive.");
    }

    // First, check if idempotency key already exists
    try {
        const checkIdempotencyCommand = new TransactWriteCommand({
            TransactItems: [
                {
                    Put: {
                        TableName: TRANSACTIONS_TABLE_NAME,
                        Item: {
                            idempotentKey,
                            userId,
                            amount,
                            type,
                            status: TrxStatus.PENDING,
                            createdAt: new Date().toISOString(),
                        },
                        ConditionExpression: 'attribute_not_exists(idempotentKey)',
                    },
                },
            ],
        });
        
        await docClient.send(checkIdempotencyCommand);
    } catch (error: any) {
        if (error.name === 'TransactionCanceledException') {
            const reasons = error.CancellationReasons || [];
            if (reasons[0] && reasons[0].Code === 'ConditionalCheckFailed') {
                throw new IdempotencyKeyViolationError(`Duplicate transaction: ${idempotentKey}`);
            }
        }
        throw error;
    }

    // Now perform the actual transaction
    const transactItems: any[] = [];

    if (type === TrxType.CREDIT) {
        transactItems.push({
            Update: {
                TableName: USERS_TABLE_NAME,
                Key: { userId },
                UpdateExpression: 'SET balance = balance + :amount',
                ConditionExpression: 'attribute_exists(userId)',
                ExpressionAttributeValues: { ':amount': amount },
            },
        });
    } else { // debit
        transactItems.push({
            Update: {
                TableName: USERS_TABLE_NAME,
                Key: { userId },
                UpdateExpression: 'SET balance = balance - :amount',
                // Race Condition & Negative Balance Check
                ConditionExpression: 'attribute_exists(userId) AND balance >= :amount',
                ExpressionAttributeValues: { ':amount': amount },
            },
        });
    }

    // Update transaction status to COMPLETED
    transactItems.push({
        Update: {
            TableName: TRANSACTIONS_TABLE_NAME,
            Key: { idempotentKey },
            UpdateExpression: 'SET #status = :completedStatus',
            ConditionExpression: 'attribute_exists(idempotentKey) AND #status = :pendingStatus',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: {
                ':completedStatus': TrxStatus.COMPLETED,
                ':pendingStatus': TrxStatus.PENDING,
            },
        },
    });
    
    const command = new TransactWriteCommand({ TransactItems: transactItems });

    try {
        await docClient.send(command);
        return { message: `Transaction ${idempotentKey} completed successfully.` };
    } catch (error: any) {
        // Mark transaction as FAILED before throwing error
        try {
            const failTransactionCommand = new TransactWriteCommand({
                TransactItems: [
                    {
                        Update: {
                            TableName: TRANSACTIONS_TABLE_NAME,
                            Key: { idempotentKey },
                            UpdateExpression: 'SET #status = :failedStatus, errorReason = :errorReason',
                            ConditionExpression: 'attribute_exists(idempotentKey) AND #status = :pendingStatus',
                            ExpressionAttributeNames: { '#status': 'status' },
                            ExpressionAttributeValues: {
                                ':failedStatus': TrxStatus.FAILED,
                                ':pendingStatus': TrxStatus.PENDING,
                                ':errorReason': type === TrxType.DEBIT ? 'INSUFFICIENT_FUNDS' : 'USER_NOT_FOUND',
                            },
                        },
                    },
                ],
            });
            await docClient.send(failTransactionCommand);
        } catch (updateError) {
            // If we can't update the transaction status, log but continue with original error
            console.error('Failed to update transaction status to FAILED:', updateError);
        }

        if (error.name === 'TransactionCanceledException') {
            const reasons = error.CancellationReasons || [];
            if (reasons[0] && reasons[0].Code === 'ConditionalCheckFailed') {
                if (type === TrxType.DEBIT) {
                    throw new InsufficientFundsError('Insufficient funds for this transaction.');
                } else {
                    throw new UserNotFoundError(`User with ID '${userId}' not found.`);
                }
            }
        }
        throw error;
    }
}