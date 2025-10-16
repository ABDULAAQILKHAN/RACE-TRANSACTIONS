export class InvalidTransactionError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'InvalidTransactionError';
    }
}

export class UserAlreadyExistsError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'UserAlreadyExistsError';
    }
}

export class UserNotFoundError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'UserNotFoundError';
    }
}

export class InsufficientFundsError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'InsufficientFundsError';
    }
}

export class IdempotencyKeyViolationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'IdempotencyKeyViolationError';
    }
}