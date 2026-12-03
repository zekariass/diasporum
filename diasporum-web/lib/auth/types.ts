/** `AuthController.AuthResponse` — returned by /auth/login, /auth/refresh, /auth/google, /auth/apple. */
export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  /** Seconds until the access token expires. */
  expiresIn: number;
  userId: string;
  sessionId: string;
}

/** `AuthController.MeResponse` — `GET /auth/me`. */
export interface AuthMe {
  id: string;
  email: string;
  accountStatus: string;
  emailVerifiedAt: string | null;
}
