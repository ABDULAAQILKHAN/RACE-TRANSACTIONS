# Financial Transaction Service

![Financial Transaction Service Diagram](image.png)

A financial transaction service built with Node.js, Express, and DynamoDB. Handles concurrent transactions with race condition protection and idempotency guarantees.

## Demo

https://github.com/user-attachments/assets/5ed10e61-70e7-4466-871d-7538896ab16d

## Features

- Concurrent transaction safety using DynamoDB conditional writes
- Idempotency protection with unique transaction keys
- Real-time balance management with consistency guarantees
- Comprehensive error handling for edge cases
- Automatic user provisioning for testing

## Tech Stack

- **Runtime**: Node.js with TypeScript
- **Framework**: Express.js
- **Database**: Amazon DynamoDB (Local for development)
- **Testing**: Jest
- **Package Manager**: npm

## Setup

### Prerequisites
- Node.js (v16 or higher)
- Docker
- DynamoDB Local

### Installation

1. Install dependencies:
```bash
npm install
```

2. Start DynamoDB Local:
```bash
npm run docker:up
```

3. Start the application:
```bash
npm run dev
```

The server starts on `http://localhost:3000` and automatically creates the necessary tables and a default user (`default-user`) with $100 balance.

## API Endpoints

### Get Balance
```http
GET /balance/:userId
```
Response:
```json
{
  "userId": "default-user",
  "balance": 100
}
```

### Process Transaction
```http
POST /transact
Content-Type: application/json

{
  "idempotentKey": "unique-transaction-id-123",
  "userId": "default-user",
  "amount": 50,
  "type": "credit" | "debit"
}
```
Response:
```json
{
  "message": "Transaction unique-transaction-id-123 completed successfully."
}
```

### Web Interface
```http
GET /
```
Interactive testing interface available at `http://localhost:3000`

## Testing

<img width="903" height="319" alt="Screenshot 2025-10-15 at 12 10 17 AM" src="https://github.com/user-attachments/assets/f6b9d51e-d0c6-4f18-8027-055504eeb869" />

Run tests:
```bash
npm test
```

Run race condition tests:
```bash
npm test -- --testNamePattern="race condition"
```

## Key Implementation Details

### Race Condition Protection
- Uses DynamoDB conditional writes to prevent concurrent transaction conflicts
- Ensures only one of multiple simultaneous transactions can succeed when funds are insufficient

### Idempotency
- Each transaction requires a unique `idempotentKey`
- Duplicate requests with the same key return the same result without side effects

### Error Handling
| Error | Status | Description |
|-------|--------|-------------|
| `InsufficientFundsError` | 400 | Debit exceeds available balance |
| `UserNotFoundError` | 404 | User does not exist |
| `IdempotencyKeyViolationError` | 409 | Duplicate transaction key |
| `InvalidTransactionError` | 400 | Invalid transaction parameters |