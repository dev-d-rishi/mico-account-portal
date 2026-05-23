import jwt from "jsonwebtoken";

type OptionalAuthResult = {
  tokenPresent: boolean;
  isValid: boolean;
  claims: Record<string, unknown> | null;
  error: string | null;
};

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-this";

export function getOptionalMobileAuth(req: Request): OptionalAuthResult {
  const header = req.headers.get("authorization") || req.headers.get("Authorization");
  if (!header || !header.startsWith("Bearer ")) {
    return {
      tokenPresent: false,
      isValid: false,
      claims: null,
      error: null,
    };
  }

  const token = header.slice("Bearer ".length).trim();
  if (!token) {
    return {
      tokenPresent: false,
      isValid: false,
      claims: null,
      error: null,
    };
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const claims =
      decoded && typeof decoded === "object"
        ? (decoded as Record<string, unknown>)
        : { sub: String(decoded) };

    return {
      tokenPresent: true,
      isValid: true,
      claims,
      error: null,
    };
  } catch (error) {
    return {
      tokenPresent: true,
      isValid: false,
      claims: null,
      error: error instanceof Error ? error.message : "Invalid token",
    };
  }
}
