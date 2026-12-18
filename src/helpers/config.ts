/**
 * @myDocBlock v2.3
 * @file src/helpers/config.ts
 * @internal
 * @module helpers/config
 * @tag helpers
 * @version 1.1.0
 * @author william.r.oak@gmail.com
 * @path src/helpers/config.ts
 * @summary Centralized environment configuration loader and accessor.
 * @description
 *   Loads and merges .env files using layered precedence:
 *     1. .env
 *     2. .env.local
 *     3. .env.{NODE_ENV}
 *     4. .env.{NODE_ENV}.local
 *
 *   Later files override earlier ones. Finally, process.env overrides
 *   everything. This file MUST be imported before any modules that rely on env.
 *   Deployment secrets may also be grouped under clients/<client>. Those
 *   values are kept out of the global configuration and accessed only through
 *   the client-scoped getter.
 * @requestExample {}
 * @response {}
 * @requires {}
 */

import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

/**
 * Get required numeric variable
 */
export function configGetNumber(
  key: string,
  options?: {
    defaultValue?: number;
    min?: number;
    max?: number;
  },
): number {
  const raw = config[key];

  if (raw === undefined || raw.trim() === '') {
    if (options?.defaultValue !== undefined) {
      return options.defaultValue;
    }
    throw new Error(`Missing required numeric configuration variable: ${key}`);
  }

  const value = Number(raw);

  if (!Number.isFinite(value)) {
    throw new Error(`Invalid numeric value for configuration variable: ${key}`);
  }

  if (options?.min !== undefined && value < options.min) {
    throw new Error(`Configuration variable ${key} must be >= ${options.min}`);
  }

  if (options?.max !== undefined && value > options.max) {
    throw new Error(`Configuration variable ${key} must be <= ${options.max}`);
  }

  return value;
}

/**
 * Determine environment (default "development")
 */
const env = process.env.NODE_ENV ?? 'development';

/**
 * Env file precedence order
 */
const envFiles = ['.env', '.env.local', `.env.${env}`, `.env.${env}.local`];

// When running tests, many projects keep credentials/config in .env.development.
// To make tests more forgiving when NODE_ENV is 'test', also attempt to load
// `.env.development` as a fallback so values defined there are available.
if (env === 'test') {
  envFiles.push('.env.development');
}

/**
 * Project root
 */
const projectRoot = path.resolve(process.cwd());

/**
 * Merged values
 */
let combined: Record<string, string | undefined> = {};

type ClientSecrets = Record<string, Record<string, string>>;
const clientSecrets: ClientSecrets = {};

/**
 * Load each env file (if it exists)
 */
for (const file of envFiles) {
  const fullPath = path.join(projectRoot, file);

  if (fs.existsSync(fullPath)) {
    const result = dotenv.config({ path: fullPath });

    if (result.parsed) {
      combined = { ...combined, ...result.parsed };
    }
  }
}

/**
 * Merge actual runtime process.env last
 */
combined = { ...combined, ...process.env };

/**
 * Load one runtime secret per file from the deployment secret directory.
 * Environment variables remain authoritative for deployment-specific values.
 */
const secretsDir = combined.SECRETS_DIR?.trim();
if (secretsDir) {
  if (!fs.existsSync(secretsDir) || !fs.statSync(secretsDir).isDirectory()) {
    throw new Error(`SECRETS_DIR is not a readable directory: ${secretsDir}`);
  }

  for (const key of fs.readdirSync(secretsDir)) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) continue;

    const secretPath = path.join(secretsDir, key);
    if (!fs.statSync(secretPath).isFile()) continue;

    const value = fs.readFileSync(secretPath, 'utf8').trim();
    if (value) combined[key] = value;
  }

  const clientsDir = path.join(secretsDir, 'clients');
  if (fs.existsSync(clientsDir) && fs.statSync(clientsDir).isDirectory()) {
    for (const client of fs.readdirSync(clientsDir)) {
      if (!/^[a-z][a-z0-9_-]*$/i.test(client)) continue;
      const clientDir = path.join(clientsDir, client);
      if (!fs.statSync(clientDir).isDirectory()) continue;

      const values: Record<string, string> = {};
      for (const key of fs.readdirSync(clientDir)) {
        if (!/^[A-Z][A-Z0-9_]*$/.test(key)) continue;
        const secretPath = path.join(clientDir, key);
        if (!fs.statSync(secretPath).isFile()) continue;
        const value = fs.readFileSync(secretPath, 'utf8').trim();
        if (value) values[key] = value;
      }
      if (Object.keys(values).length > 0) clientSecrets[client.toLowerCase()] = values;
    }
  }
}

const appKey = combined.APP_KEY?.trim();

if (!appKey) {
  throw new Error('Missing required environment variable: APP_KEY');
}

if (appKey.includes('://') || appKey.includes('/')) {
  throw new Error(
    'APP_KEY must contain only a hostname, such as api-dev.iworkhere.com',
  );
}

const apiOrigin = `https://${appKey}`;

combined = {
  ...combined,

  APP_KEY: appKey,
  API_HOST: appKey,
  API_ORIGIN: apiOrigin,
  API_BASE_URL: `${apiOrigin}/api`,

  // Temporary compatibility fallback.
  // Docker can later provide DB_HOSTNAME=cockroachdb.
  DB_HOSTNAME: combined.DB_HOSTNAME?.trim() || appKey,

  // Relative paths resolve against the project root; absolute paths still work.
  DB_CERT_DIR: path.resolve(
    projectRoot,
    combined.DB_CERT_DIR?.trim() || 'certs/cockroach',
  ),

  APP_URL: apiOrigin,

  GOOGLE_OAUTH_REDIRECT_URI:
    combined.GOOGLE_OAUTH_REDIRECT_URI?.trim() ||
    `${apiOrigin}/v1/auth/oauth/google/callback`,

  GOOGLE_OAUTH_SUCCESS_REDIRECT_URL:
    combined.GOOGLE_OAUTH_SUCCESS_REDIRECT_URL?.trim() ||
    `${apiOrigin}/v1/auth/oauth/success`,

  GOOGLE_OAUTH_FAILURE_REDIRECT_URL:
    combined.GOOGLE_OAUTH_FAILURE_REDIRECT_URL?.trim() ||
    `${apiOrigin}/v1/auth/oauth/failure`,
};

/**
 * Export configuration object
 */
export const config = combined;

/**
 * Get required variable
 */
export function configGet(key: string): string {
  const value = process.env[key] ?? config[key];

  if (value === undefined || value.trim() === '') {
    throw new Error(`Missing required configuration variable: ${key}`);
  }

  return value;
}

/**
 * Get a secret belonging to one client only. Client secrets are deliberately
 * not merged into `config` or `process.env`.
 */
export function clientSecretGet(client: string, key: string): string {
  if (!/^[a-z][a-z0-9_-]*$/i.test(client) || !/^[A-Z][A-Z0-9_]*$/.test(key)) {
    throw new Error('Invalid client secret name');
  }

  const value = clientSecrets[client.toLowerCase()]?.[key];
  if (value === undefined || value.trim() === '') {
    throw new Error(`Missing required client secret: ${client}/${key}`);
  }
  return value;
}

/**
 * Get Google OAuth configuration.
 */
export function getGoogleOAuthConfig() {
  return {
    clientId: configGet('GOOGLE_OAUTH_CLIENT_ID'),
    clientSecret: configGet('GOOGLE_OAUTH_CLIENT_SECRET'),
    redirectUri: configGet('GOOGLE_OAUTH_REDIRECT_URI'),
    authorizationUrl: configGet('GOOGLE_AUTHORIZATION_URL'),
    tokenUrl: configGet('GOOGLE_TOKEN_URL'),
    userInfoUrl: configGet('GOOGLE_USERINFO_URL'),
    stateSecret: configGet('OAUTH_STATE_SECRET'),
    successRedirectUrl: configGet('GOOGLE_OAUTH_SUCCESS_REDIRECT_URL'),
    failureRedirectUrl: configGet('GOOGLE_OAUTH_FAILURE_REDIRECT_URL'),
  };
}

/**
 * WebAuthn server configuration. Ceremony signing is deployment-wide; trusted
 * origins and RP IDs are resolved from the selected application at runtime.
 */
export function getWebAuthnConfig() {
  return {
    // Kept as an optional compatibility fallback for direct service callers;
    // HTTP routes must resolve the RP ID from application_origins.
    rpId: config.WEBAUTHN_RP_ID?.trim() || undefined,
    rpName: config.WEBAUTHN_RP_NAME?.trim() || 'iworkhere',
    ceremonyTtlSeconds: configGetNumber('WEBAUTHN_CEREMONY_TTL_SECONDS', {
      defaultValue: 300,
      min: 30,
      max: 900,
    }),
    signingSecret: configGet('WEBAUTHN_CEREMONY_SECRET'),
    previousSigningSecret: config.WEBAUTHN_PREVIOUS_CEREMONY_SECRET?.trim() || undefined,
  };
}