import 'express';

declare global {
  namespace Express {
    interface AuthenticatedUser {
      id: string;
      email: string;
      displayName: string;
    }

    interface Request {
      user?: AuthenticatedUser;
    }
  }
}
