import helmet from 'helmet';
import zlib from 'zlib';
import type { NextFunction, Request, Response } from 'express';

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function sendError(res: Response, statusCode: number, code: string, message: string): void {
  res.status(statusCode).json({ error: message, code });
}

export function sanitizeText(value: string, maxLength: number): string {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function createHelmetMiddleware(isProd: boolean) {
  return helmet({
    // Allow AI Studio preview iframe and Firebase Auth signInWithPopup while preserving strong headers
    frameguard: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    contentSecurityPolicy: isProd
      ? {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: [
              "'self'",
              'https://maps.googleapis.com',
              'https://maps.gstatic.com',
              'https://checkout.razorpay.com',
              'https://apis.google.com',
            ],
            styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
            imgSrc: [
              "'self'",
              'data:',
              'blob:',
              'https:',
              'https://maps.googleapis.com',
              'https://maps.gstatic.com',
              'https://*.googleusercontent.com',
            ],
            connectSrc: [
              "'self'",
              'https://maps.googleapis.com',
              'https://places.googleapis.com',
              'https://*.googleapis.com',
              'https://www.googleapis.com',
              'https://*.firebaseio.com',
              'wss://*.firebaseio.com',
              'https://*.firebaseapp.com',
              'https://accounts.google.com',
              'https://identitytoolkit.googleapis.com',
              'https://securetoken.googleapis.com',
              'https://api.razorpay.com',
            ],
            frameSrc: [
              "'self'",
              'https://api.razorpay.com',
              'https://*.firebaseapp.com',
              'https://accounts.google.com',
            ],
            objectSrc: ["'none'"],
            baseUri: ["'self'"],
            formAction: ["'self'"],
          },
        }
      : false,
  });
}

export function createPermissionsPolicyMiddleware() {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(self), payment=(self)',
    );
    next();
  };
}

export function createGzipMiddleware() {
  const compressibleRe =
    /^(text\/|application\/(json|javascript|xml|manifest\+json)|image\/svg\+xml)/i;

  return (req: Request, res: Response, next: NextFunction) => {
    const acceptEncoding = String(req.header('accept-encoding') || '');
    if (!/\bgzip\b/i.test(acceptEncoding) || req.method === 'HEAD') {
      next();
      return;
    }

    const originalSend = res.send.bind(res);
    res.send = ((body?: unknown) => {
      if (
        res.headersSent ||
        res.getHeader('Content-Encoding') ||
        body === undefined ||
        body === null
      ) {
        return originalSend(body);
      }

      const contentType = String(res.getHeader('Content-Type') || '');
      const buf = Buffer.isBuffer(body)
        ? body
        : typeof body === 'string'
          ? Buffer.from(body, 'utf8')
          : null;

      if (!buf || buf.length < 1024 || !compressibleRe.test(contentType)) {
        return originalSend(body);
      }

      const compressed = zlib.gzipSync(buf, { level: 6 });
      res.setHeader('Content-Encoding', 'gzip');
      res.vary('Accept-Encoding');
      res.setHeader('Content-Length', String(compressed.length));
      return originalSend(compressed);
    }) as Response['send'];

    next();
  };
}

export function createCorsMiddleware(isProd = process.env.NODE_ENV === 'production') {
  const configuredOrigins = new Set<string>();
  const addOrigin = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '*') return;
    try {
      configuredOrigins.add(new URL(trimmed).origin);
    } catch {
      /* ignore invalid origin URL */
    }
  };

  if (process.env.APP_URL) addOrigin(process.env.APP_URL);
  if (process.env.ALLOWED_ORIGINS) {
    for (const part of process.env.ALLOWED_ORIGINS.split(',')) {
      addOrigin(part);
    }
  }
  if (!isProd) {
    configuredOrigins.add('http://localhost:3000');
    configuredOrigins.add('http://127.0.0.1:3000');
  }

  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.header('origin');
    if (!origin) {
      next();
      return;
    }

    const host = req.header('x-forwarded-host') || req.header('host');
    let sameHost = false;
    if (host) {
      try {
        sameHost = new URL(origin).host === host;
      } catch {
        sameHost = false;
      }
    }

    if (sameHost || configuredOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type,Authorization,Idempotency-Key,X-Requested-With',
      );
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
      return;
    }

    sendError(res, 403, 'CORS_ORIGIN_DENIED', 'Origin is not permitted.');
  };
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  code?: string;
  message?: string;
  disabled?: boolean;
}

export function createRateLimiter(options: RateLimitOptions) {
  const hits = new Map<string, number[]>();
  const {
    windowMs,
    max,
    code = 'RATE_LIMITED',
    message = 'Too many requests. Please wait a moment and try again.',
    disabled = false,
  } = options;

  return (req: Request, res: Response, next: NextFunction) => {
    if (disabled) {
      next();
      return;
    }
    const key = `${req.ip || 'unknown'}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    if (hits.size > 2000) {
      for (const [entryKey, entryTimes] of hits.entries()) {
        const fresh = entryTimes.filter((t) => t > cutoff);
        if (fresh.length === 0) {
          hits.delete(entryKey);
        } else {
          hits.set(entryKey, fresh);
        }
      }
    }
    const timestamps = (hits.get(key) ?? []).filter((t) => t > cutoff);

    if (timestamps.length >= max) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      sendError(res, 429, code, message);
      return;
    }

    timestamps.push(now);
    hits.set(key, timestamps);
    next();
  };
}

export function blockSensitiveFiles(isProd: boolean) {
  return (req: Request, res: Response, next: NextFunction) => {
    const p = req.path.toLowerCase();
    if (
      p.includes('/.env') ||
      p.includes('/.git') ||
      p.endsWith('.bak') ||
      p.endsWith('.sql') ||
      (isProd && p.endsWith('.map'))
    ) {
      sendError(res, 404, 'NOT_FOUND', 'Resource not found.');
      return;
    }
    next();
  };
}

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const start = Date.now();
  res.on('finish', () => {
    if (!req.path.startsWith('/api/')) return;
    const ms = Date.now() - start;
    // Never log cookies, authorization headers, passwords, or raw bodies
    console.info(`[api] ${req.method} ${req.path} ${res.statusCode} ${ms}ms`);
  });
  next();
}
