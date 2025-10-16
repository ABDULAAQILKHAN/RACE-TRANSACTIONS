import { CreateTableCommand, ListTablesCommand, DescribeTableCommand } from '@aws-sdk/client-dynamodb';
import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { dynamoDbClient, docClient } from './dynamoDbClient';
import { CONFIG } from '../config/exampleEnv';

const USERS_TABLE = 'Users';
const TRANSACTIONS_TABLE = 'Transactions';

async function tableExists(name: string): Promise<boolean> {
  try {
    const tables = await dynamoDbClient.send(new ListTablesCommand({}));
    return !!tables.TableNames?.includes(name);
  } catch (e:any) {
    console.warn(`[initDb] listTables failed ${e.message}`);
    return false;
  }
}

async function waitForActive(name: string, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await dynamoDbClient.send(new DescribeTableCommand({ TableName: name }));
      const status = res.Table?.TableStatus;
      if (status === 'ACTIVE') return;
      await new Promise(r => setTimeout(r, 500));
    } catch {
      await new Promise(r => setTimeout(r, 400));
    }
  }
  console.warn(`[initDb] Timed out waiting for table to become ACTIVE: ${name}`);
}

async function createUsersTable() {
  return dynamoDbClient.send(new CreateTableCommand({
    TableName: USERS_TABLE,
    KeySchema: [{ AttributeName: 'userId', KeyType: 'HASH' }],
    AttributeDefinitions: [{ AttributeName: 'userId', AttributeType: 'S' }],
    ProvisionedThroughput: { ReadCapacityUnits: 1, WriteCapacityUnits: 1 },
  }));
}

async function createTransactionsTable() {
  return dynamoDbClient.send(new CreateTableCommand({
    TableName: TRANSACTIONS_TABLE,
    KeySchema: [{ AttributeName: 'idempotentKey', KeyType: 'HASH' }],
    AttributeDefinitions: [{ AttributeName: 'idempotentKey', AttributeType: 'S' }],
    ProvisionedThroughput: { ReadCapacityUnits: 1, WriteCapacityUnits: 1 },
  }));
}

async function createDefaultUser() {
  const { userId, initialBalance } = CONFIG.DEFAULT_USER;
  
  try {
    // Check if default user already exists
    const existing = await docClient.send(new GetCommand({ 
      TableName: USERS_TABLE, 
      Key: { userId } 
    }));
    
    if (existing.Item) {
      console.log(`[initDb] Default user '${userId}' already exists`);
      return;
    }

    // Create default user
    await docClient.send(new PutCommand({
      TableName: USERS_TABLE,
      Item: { userId, balance: initialBalance },
      ConditionExpression: 'attribute_not_exists(userId)',
    }));
    
    console.log(`[initDb] Created default user: ${userId} with balance: ${initialBalance}`);
  } catch (error) {
    console.error('[initDb] Error creating default user:', error);
    throw error;
  }
}

export async function ensureTables() {
  console.log('[initDb] ensureTables invoked');
  try {
    // Users
    if (!(await tableExists(USERS_TABLE))) {
      console.log(`[initDb] Creating table ${USERS_TABLE} ...`);
      await createUsersTable();
      await waitForActive(USERS_TABLE);
      console.log(`[initDb] Created table: ${USERS_TABLE}`);
    } else {
      console.log(`[initDb] Table already exists: ${USERS_TABLE}`);
    }
    // Transactions
    if (!(await tableExists(TRANSACTIONS_TABLE))) {
      console.log(`[initDb] Creating table ${TRANSACTIONS_TABLE} ...`);
      await createTransactionsTable();
      await waitForActive(TRANSACTIONS_TABLE);
      console.log(`[initDb] Created table: ${TRANSACTIONS_TABLE}`);
    } else {
      console.log(`[initDb] Table already exists: ${TRANSACTIONS_TABLE}`);
    }
    
    // Create default user after tables are ready
    await createDefaultUser();
    
  } catch (err) {
    console.error('[initDb] Error ensuring tables', err);
    throw err;
  }
}
