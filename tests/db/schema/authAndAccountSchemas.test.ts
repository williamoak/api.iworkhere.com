import { describe, expect, it } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { applicationOrigins } from '../../../src/db/schema/application_origins';
import { applications } from '../../../src/db/schema/applications';
import { authTokens } from '../../../src/db/schema/auth_tokens';
import { consumedWebauthnCeremonies } from '../../../src/db/schema/consumed_webauthn_ceremonies';
import { emailAuditLogs } from '../../../src/db/schema/email_audit_logs';
import { emailVerificationTokens } from '../../../src/db/schema/email_verification_tokens';
import { passkeyCredentials } from '../../../src/db/schema/passkey_credentials';
import { passwordResetRequests } from '../../../src/db/schema/password_reset_requests';
import { passwordResetTokens } from '../../../src/db/schema/password_reset_tokens';
import { userApplications } from '../../../src/db/schema/user_applications';
import { userAuthLocal } from '../../../src/db/schema/user_auth_local';
import { userAuthOauth } from '../../../src/db/schema/user_auth_oauth';
import { userPasswordHistory } from '../../../src/db/schema/user_password_history';

function config(table: unknown) {
  return getTableConfig(table as Parameters<typeof getTableConfig>[0]);
}

function columnNames(table: unknown) {
  return config(table).columns.map((column: any) => column.name);
}

function indexNames(table: unknown) {
  return config(table).indexes.map(
    (index: any) => index.config?.name || index.name,
  );
}

function column(table: unknown, name: string) {
  return config(table).columns.find(
    (candidate: any) => candidate.name === name,
  );
}

function foreignKeyNames(table: unknown) {
  return config(table).foreignKeys.map((foreignKey: any) => {
    const reference = foreignKey.reference();
    expect(reference.columns.length).toBeGreaterThan(0);
    expect(reference.foreignColumns.length).toBeGreaterThan(0);
    return foreignKey.getName();
  });
}

describe('account and authentication schemas', () => {
  it('defines applications and unique origins per application', () => {
    expect(config(applications).name).toBe('applications');
    expect(columnNames(applications)).toEqual([
      'id',
      'app_key',
      'name',
      'description',
      'is_enabled',
      'created_at',
      'updated_at',
    ]);
    expect(indexNames(applications)).toEqual(['applications_app_key_unique']);

    expect(config(applicationOrigins).name).toBe('application_origins');
    expect(columnNames(applicationOrigins)).toEqual([
      'id',
      'application_id',
      'origin',
      'type',
      'is_enabled',
      'created_at',
      'updated_at',
    ]);
    expect(indexNames(applicationOrigins)).toEqual([
      'application_origins_app_origin_type_unique',
    ]);
    expect(foreignKeyNames(applicationOrigins)).toContain(
      'application_origins_application_id_applications_id_fk',
    );
  });

  it('defines token storage and lifecycle indexes', () => {
    expect(config(authTokens).name).toBe('auth_tokens');
    expect(columnNames(authTokens)).toEqual([
      'id',
      'user_id',
      'application_id',
      'token_type',
      'token_hash',
      'expires_at',
      'revoked_at',
      'replaced_by_token_id',
      'created_at',
    ]);
    expect(indexNames(authTokens)).toEqual([
      'auth_tokens_token_hash_idx',
      'auth_tokens_user_app_idx',
    ]);
    expect(foreignKeyNames(authTokens)).toEqual([
      'auth_tokens_user_id_users_id_fk',
      'auth_tokens_application_id_applications_id_fk',
      'auth_tokens_replaced_by_token_id_auth_tokens_id_fk',
    ]);

    expect(config(consumedWebauthnCeremonies).name).toBe(
      'consumed_webauthn_ceremonies',
    );
    expect(columnNames(consumedWebauthnCeremonies)).toEqual([
      'jti',
      'expires_at',
      'created_at',
    ]);
    expect(indexNames(consumedWebauthnCeremonies)).toEqual([
      'consumed_webauthn_ceremonies_expires_at_idx',
    ]);
  });

  it('defines email verification and audit records', () => {
    expect(config(emailVerificationTokens).name).toBe(
      'email_verification_tokens',
    );
    expect(columnNames(emailVerificationTokens)).toEqual([
      'id',
      'user_id',
      'application_id',
      'token_hash',
      'expires_at',
      'created_at',
    ]);
    expect(foreignKeyNames(emailVerificationTokens)).toEqual([
      'email_verification_tokens_user_id_users_id_fk',
      'email_verification_tokens_application_id_applications_id_fk',
    ]);

    expect(config(emailAuditLogs).name).toBe('email_audit_logs');
    expect(columnNames(emailAuditLogs)).toEqual([
      'id',
      'user_id',
      'email',
      'email_type',
      'status',
      'error_message',
      'created_at',
    ]);
    expect(foreignKeyNames(emailAuditLogs)).toEqual([
      'email_audit_logs_user_id_users_id_fk',
    ]);
  });

  it('defines password reset request and token records', () => {
    expect(config(passwordResetRequests).name).toBe('password_reset_requests');
    expect(columnNames(passwordResetRequests)).toEqual([
      'id',
      'user_id',
      'challenge',
      'response_hash',
      'verified_at',
      'email_token_hash',
      'expires_at',
      'used_at',
      'created_at',
    ]);
    expect(indexNames(passwordResetRequests)).toEqual([
      'password_reset_requests_user_idx',
      'password_reset_requests_email_token_idx',
    ]);

    expect(config(passwordResetTokens).name).toBe('password_reset_tokens');
    expect(columnNames(passwordResetTokens)).toEqual([
      'id',
      'user_id',
      'application_id',
      'token_hash',
      'expires_at',
      'created_at',
    ]);
    expect(foreignKeyNames(passwordResetTokens)).toEqual([
      'password_reset_tokens_user_id_users_id_fk',
      'password_reset_tokens_application_id_applications_id_fk',
    ]);
  });

  it('defines passkey credentials and lookup indexes', () => {
    expect(config(passkeyCredentials).name).toBe('passkey_credentials');
    expect(columnNames(passkeyCredentials)).toEqual([
      'id',
      'user_id',
      'application_id',
      'credential_id',
      'public_key',
      'sign_count',
      'transports',
      'display_name',
      'last_used_at',
      'revoked_at',
      'created_at',
      'updated_at',
    ]);
    expect(indexNames(passkeyCredentials)).toEqual([
      'passkey_credentials_credential_id_unique',
      'passkey_credentials_user_application_idx',
      'passkey_credentials_application_credential_idx',
    ]);

    expect(column(passkeyCredentials, 'id').primary).toBe(true);
    expect(column(passkeyCredentials, 'user_id').notNull).toBe(true);
    expect(column(passkeyCredentials, 'application_id').notNull).toBe(true);
    expect(column(passkeyCredentials, 'sign_count').hasDefault).toBe(true);
    expect(column(passkeyCredentials, 'transports').notNull).toBe(false);
    expect(column(passkeyCredentials, 'revoked_at').notNull).toBe(false);
  });

  it('defines user application and authentication relationships', () => {
    expect(config(userApplications).name).toBe('user_applications');
    expect(columnNames(userApplications)).toEqual([
      'id',
      'user_id',
      'application_id',
      'role',
      'is_enabled',
      'created_at',
      'updated_at',
    ]);
    expect(indexNames(userApplications)).toEqual([
      'user_applications_user_application_unique',
    ]);
    expect(column(userApplications, 'user_id').notNull).toBe(true);
    expect(column(userApplications, 'application_id').notNull).toBe(true);
    expect(column(userApplications, 'role').notNull).toBe(true);
    expect(column(userApplications, 'is_enabled').hasDefault).toBe(true);

    expect(config(userAuthLocal).name).toBe('user_auth_local');
    expect(columnNames(userAuthLocal)).toEqual([
      'user_id',
      'password_hash',
      'is_enabled',
      'created_at',
      'updated_at',
    ]);
    expect(indexNames(userAuthLocal)).toEqual(['user_auth_local_user_idx']);
    expect(column(userAuthLocal, 'user_id').primary).toBe(true);
    expect(column(userAuthLocal, 'password_hash').notNull).toBe(true);
    expect(column(userAuthLocal, 'is_enabled').hasDefault).toBe(true);

    expect(config(userAuthOauth).name).toBe('user_auth_oauth');
    expect(columnNames(userAuthOauth)).toEqual([
      'id',
      'user_id',
      'provider',
      'provider_account_id',
      'email',
      'email_verified',
      'created_at',
      'updated_at',
    ]);
    expect(indexNames(userAuthOauth)).toEqual([
      'user_auth_oauth_provider_account_idx',
      'user_auth_oauth_user_provider_idx',
      'user_auth_oauth_user_idx',
    ]);
    expect(column(userAuthOauth, 'id').primary).toBe(true);
    expect(column(userAuthOauth, 'provider').notNull).toBe(true);
    expect(column(userAuthOauth, 'email').notNull).toBe(false);
    expect(column(userAuthOauth, 'email_verified').hasDefault).toBe(true);
  });

  it('defines password history with a user lookup index', () => {
    expect(config(userPasswordHistory).name).toBe('user_password_history');
    expect(columnNames(userPasswordHistory)).toEqual([
      'id',
      'user_id',
      'password_hash',
      'created_at',
    ]);
    expect(indexNames(userPasswordHistory)).toEqual([
      'user_password_history_user_idx',
    ]);
    expect(foreignKeyNames(userPasswordHistory)).toEqual([
      'user_password_history_user_id_users_id_fk',
    ]);
  });
});
