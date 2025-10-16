import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { CONFIG } from '../config/exampleEnv';

// Use hardcoded config for now (later can revert to env vars)
export const IS_OFFLINE = CONFIG.IS_OFFLINE;
const endpoint = CONFIG.IS_OFFLINE ? CONFIG.DYNAMO_ENDPOINT : undefined;
const region = CONFIG.AWS_REGION || (CONFIG.IS_OFFLINE ? 'local-env' : 'us-east-1');

export const dynamoDbClient = new DynamoDBClient({
    ...(endpoint ? { endpoint } : {}),
    region,
        credentials: IS_OFFLINE ? {
            accessKeyId: CONFIG.AWS_ACCESS_KEY_ID,
            secretAccessKey: CONFIG.AWS_SECRET_ACCESS_KEY,
        } : undefined,
});

console.log(`[dynamoDbClient] Initialized (offline=${IS_OFFLINE}) endpoint=${endpoint || 'AWS'} region=${region}`);

export const docClient = DynamoDBDocumentClient.from(dynamoDbClient);