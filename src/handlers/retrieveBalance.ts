import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { docClient } from "../services/dynamoDbClient";
import { User } from "../types";

const USERS_TABLE_NAME = 'Users';

// Custom error
export class UserNotFoundError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "UserNotFoundError";
    }
}


export async function retrieveCurrentBalance(userId: string): Promise<number> {
    console.log(`Retrieving balance for userId: ${userId}`);

    const command = new GetCommand({
        TableName: USERS_TABLE_NAME,
        Key: { userId },
    });

    const { Item } = await docClient.send(command);

    if (!Item) {
        throw new UserNotFoundError(`User with ID '${userId}' not found.`);
    }

    const user = Item as User;
    console.log(`Found user:`, user);
    
    return user.balance;
}