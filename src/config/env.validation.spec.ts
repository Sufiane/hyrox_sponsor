import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { validateEnv } from './env.validation';

const secret = 's'.repeat(32);
const databaseUrl = 'postgresql://user:pass@localhost:5435/db';
const storageEnv = {
  STORAGE_REGION: 'us-east-1',
  STORAGE_BUCKET: 'docs',
  STORAGE_ACCESS_KEY_ID: 'key',
  STORAGE_SECRET_ACCESS_KEY: 'secret',
};
const staffSecret = 't'.repeat(32);
const bidderSecret = 'b'.repeat(32);
const stripeEnv = {
  STRIPE_MODE: 'test',
  STRIPE_SECRET_KEY: 'sk_test_0123456789abcdef',
  STRIPE_PLATFORM_WEBHOOK_SECRET: 'whsec_platform0123456789',
  STRIPE_CONNECT_WEBHOOK_SECRET: 'whsec_connect0123456789',
  STRIPE_CONNECT_RETURN_URL: 'http://localhost:5173/account/payouts?return=1',
  STRIPE_CONNECT_REFRESH_URL: 'http://localhost:5173/account/payouts?refresh=1',
};
const validEnv = {
  JWT_SECRET: secret,
  STAFF_JWT_SECRET: staffSecret,
  BIDDER_JWT_SECRET: bidderSecret,
  DATABASE_URL: databaseUrl,
  WEB_BASE_URL: 'http://localhost:5173',
  ...storageEnv,
  ...stripeEnv,
};

describe('validateEnv', () => {
  let error: MockInstance;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    error.mockRestore();
  });

  describe('when env is valid', () => {
    it('returns the parsed values', () => {
      const env = validateEnv({
        ...validEnv,
        JWT_ACCESS_TTL_SECONDS: '600',
        REFRESH_TOKEN_TTL_SECONDS: '3600',
        PORT: '4000',
        CORS_ORIGINS: 'http://a.test, http://b.test,',
      });

      expect(env).toMatchObject({
        JWT_SECRET: secret,
        DATABASE_URL: databaseUrl,
        JWT_ACCESS_TTL_SECONDS: 600,
        REFRESH_TOKEN_TTL_SECONDS: 3600,
        PORT: 4000,
        CORS_ORIGINS: ['http://a.test', 'http://b.test'],
      });
    });
  });

  describe('when optional variables are unset', () => {
    it('returns the defaults', () => {
      const env = validateEnv(validEnv);

      expect(env).toMatchObject({
        JWT_ACCESS_TTL_SECONDS: 900,
        REFRESH_TOKEN_TTL_SECONDS: 2_592_000,
        STAFF_JWT_TTL_SECONDS: 900,
        STAFF_REFRESH_TOKEN_TTL_SECONDS: 604_800,
        PORT: 3000,
        CORS_ORIGINS: [],
      });
    });
  });

  describe('when RESULT_PROOF_URL_HOSTS is unset or empty', () => {
    it('returns an empty list when unset', () => {
      expect(validateEnv(validEnv).RESULT_PROOF_URL_HOSTS).toEqual([]);
    });

    it.each(['', ' , '])('returns an empty list for %j', (hosts) => {
      expect(validateEnv({ ...validEnv, RESULT_PROOF_URL_HOSTS: hosts }).RESULT_PROOF_URL_HOSTS).toEqual([]);
    });
  });

  describe('when RESULT_PROOF_URL_HOSTS lists several hosts', () => {
    it('returns them trimmed and lowercased', () => {
      const env = validateEnv({ ...validEnv, RESULT_PROOF_URL_HOSTS: ' Results.Example.com, other.test ,' });

      expect(env.RESULT_PROOF_URL_HOSTS).toEqual(['results.example.com', 'other.test']);
    });
  });

  describe('when JWT_SECRET is shorter than 32 chars', () => {
    it('throws env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, JWT_SECRET: 'short' })).toThrow('env_invalid');
    });

    it('logs the invalid variable name', () => {
      expect(() => validateEnv({ ...validEnv, JWT_SECRET: 'short' })).toThrow();

      expect(error).toHaveBeenCalledWith(expect.stringContaining('JWT_SECRET'));
    });

    it('does not log the secret value', () => {
      expect(() => validateEnv({ ...validEnv, JWT_SECRET: 'short' })).toThrow();

      expect(JSON.stringify(error.mock.calls)).not.toContain('short');
    });
  });

  describe('when JWT_SECRET is missing', () => {
    it('throws env_invalid', () => {
      const raw: Record<string, unknown> = { ...validEnv };

      delete raw.JWT_SECRET;

      expect(() => validateEnv(raw)).toThrow('env_invalid');
    });
  });

  describe('when DATABASE_URL is missing or not a postgres URL', () => {
    it.each([undefined, '', 'mysql://localhost/db', 'localhost:5435'])('throws env_invalid for %j', (url) => {
      expect(() => validateEnv({ ...validEnv, DATABASE_URL: url })).toThrow('env_invalid');
    });
  });

  describe('when PORT is not a valid port', () => {
    it.each(['0', '70000', 'abc', '3000.5'])('throws env_invalid for %j', (port) => {
      expect(() => validateEnv({ ...validEnv, PORT: port })).toThrow('env_invalid');
    });
  });

  describe('when a TTL is not a positive integer', () => {
    it.each(['0', '-5', '1.5', 'abc', ''])('throws env_invalid for %j', (ttl) => {
      expect(() => validateEnv({ ...validEnv, JWT_ACCESS_TTL_SECONDS: ttl })).toThrow('env_invalid');
    });
  });

  describe('when a storage variable is missing', () => {
    it.each(Object.keys(storageEnv))('throws env_invalid without %s', (name) => {
      const raw: Record<string, unknown> = { ...validEnv };

      delete raw[name];

      expect(() => validateEnv(raw)).toThrow('env_invalid');
    });
  });

  describe('when a Stripe variable is missing', () => {
    it.each(Object.keys(stripeEnv))('throws env_invalid without %s', (name) => {
      const raw: Record<string, unknown> = { ...validEnv };

      delete raw[name];

      expect(() => validateEnv(raw)).toThrow('env_invalid');
    });

    it('logs the variable name', () => {
      const raw: Record<string, unknown> = { ...validEnv };

      delete raw.STRIPE_SECRET_KEY;

      expect(() => validateEnv(raw)).toThrow();

      expect(error).toHaveBeenCalledWith(expect.stringContaining('STRIPE_SECRET_KEY'));
    });
  });

  describe('when a Stripe variable is malformed', () => {
    it.each([
      ['STRIPE_SECRET_KEY', 'pk_test_0123456789abcdef'],
      ['STRIPE_SECRET_KEY', 'sk_'],
      ['STRIPE_SECRET_KEY', 'rk_'],
      ['STRIPE_PLATFORM_WEBHOOK_SECRET', 'secret_platform0123'],
      ['STRIPE_PLATFORM_WEBHOOK_SECRET', 'whsec_'],
      ['STRIPE_CONNECT_WEBHOOK_SECRET', 'whsec_'],
      ['STRIPE_CONNECT_RETURN_URL', 'not a url'],
      ['STRIPE_CONNECT_REFRESH_URL', ''],
    ])('throws env_invalid for %s=%j', (name, value) => {
      expect(() => validateEnv({ ...validEnv, [name]: value })).toThrow('env_invalid');
    });

    it('does not log the value', () => {
      expect(() => validateEnv({ ...validEnv, STRIPE_SECRET_KEY: 'pk_leaky_value_123456' })).toThrow();

      expect(JSON.stringify(error.mock.calls)).not.toContain('pk_leaky_value_123456');
    });
  });

  describe('when a restricted key is used', () => {
    it('accepts it', () => {
      const env = validateEnv({ ...validEnv, STRIPE_SECRET_KEY: 'rk_test_0123456789abcdef' });

      expect(env.STRIPE_SECRET_KEY).toBe('rk_test_0123456789abcdef');
    });
  });

  describe('when the two webhook secrets are equal', () => {
    beforeEach(() => {
      expect(() =>
        validateEnv({ ...validEnv, STRIPE_CONNECT_WEBHOOK_SECRET: stripeEnv.STRIPE_PLATFORM_WEBHOOK_SECRET }),
      ).toThrow('env_invalid');
    });

    it('logs the reason without the value', () => {
      expect(error).toHaveBeenCalledWith(expect.stringContaining('stripe_webhook_secrets_must_differ'));
      expect(JSON.stringify(error.mock.calls)).not.toContain(stripeEnv.STRIPE_PLATFORM_WEBHOOK_SECRET);
    });
  });

  describe('when STRIPE_MODE is test and the key is sk_live_', () => {
    it('rejects with env_invalid and logs the reason', () => {
      expect(() =>
        validateEnv({ ...validEnv, STRIPE_MODE: 'test', STRIPE_SECRET_KEY: 'sk_live_0123456789abcdef' }),
      ).toThrow('env_invalid');
      expect(error).toHaveBeenCalledWith(expect.stringContaining('stripe_mode_mismatch'));
      expect(JSON.stringify(error.mock.calls)).not.toContain('sk_live_0123456789abcdef');
    });
  });

  describe('when STRIPE_MODE is live and the key is rk_live_', () => {
    it('accepts', () => {
      const env = validateEnv({ ...validEnv, STRIPE_MODE: 'live', STRIPE_SECRET_KEY: 'rk_live_0123456789abcdef' });

      expect(env.STRIPE_MODE).toBe('live');
    });
  });

  describe('when STRIPE_MODE is live and the key is sk_test_', () => {
    it('rejects with env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, STRIPE_MODE: 'live' })).toThrow('env_invalid');
      expect(error).toHaveBeenCalledWith(expect.stringContaining('stripe_mode_mismatch'));
    });
  });

  describe('when STRIPE_MODE is missing', () => {
    it('rejects with env_invalid', () => {
      const { STRIPE_MODE: _omitted, ...withoutMode } = validEnv;

      expect(() => validateEnv(withoutMode)).toThrow('env_invalid');
    });
  });

  describe('when STRIPE_MODE is not test or live', () => {
    it('rejects with env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, STRIPE_MODE: 'staging' })).toThrow('env_invalid');
    });
  });

  describe('when the key prefix is unknown', () => {
    it('rejects with env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, STRIPE_SECRET_KEY: 'sk_0123456789abcdef' })).toThrow('env_invalid');
      expect(error).toHaveBeenCalledWith(expect.stringContaining('stripe_mode_mismatch'));
    });
  });

  describe('when STORAGE_ENDPOINT is set', () => {
    it('returns it', () => {
      const env = validateEnv({ ...validEnv, STORAGE_ENDPOINT: 'http://localhost:9005' });

      expect(env.STORAGE_ENDPOINT).toBe('http://localhost:9005');
    });
  });

  describe('when STORAGE_ENDPOINT is absent', () => {
    it('leaves it undefined', () => {
      expect(validateEnv(validEnv).STORAGE_ENDPOINT).toBeUndefined();
    });
  });

  describe('when STAFF_JWT_SECRET is missing', () => {
    it('throws env_invalid', () => {
      const raw: Record<string, unknown> = { ...validEnv };

      delete raw.STAFF_JWT_SECRET;

      expect(() => validateEnv(raw)).toThrow('env_invalid');
    });
  });

  describe('when STAFF_JWT_SECRET is shorter than 32 chars', () => {
    it('throws env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, STAFF_JWT_SECRET: 'short' })).toThrow('env_invalid');
    });
  });

  describe('when STAFF_JWT_SECRET equals JWT_SECRET', () => {
    it('throws env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, STAFF_JWT_SECRET: secret })).toThrow('env_invalid');
    });

    it('logs the reason', () => {
      expect(() => validateEnv({ ...validEnv, STAFF_JWT_SECRET: secret })).toThrow();

      expect(error).toHaveBeenCalledWith(expect.stringContaining('staff_jwt_secret_must_differ_from_jwt_secret'));
    });
  });

  describe('when BIDDER_JWT_SECRET is missing', () => {
    it('throws env_invalid', () => {
      const raw: Record<string, unknown> = { ...validEnv };

      delete raw.BIDDER_JWT_SECRET;

      expect(() => validateEnv(raw)).toThrow('env_invalid');
    });
  });

  describe('when BIDDER_JWT_SECRET is shorter than 32 chars', () => {
    it('throws env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, BIDDER_JWT_SECRET: 'short' })).toThrow('env_invalid');
    });
  });

  describe.each([
    ['JWT_SECRET', secret],
    ['STAFF_JWT_SECRET', staffSecret],
  ])('when BIDDER_JWT_SECRET equals %s', (_name, value) => {
    it('throws env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, BIDDER_JWT_SECRET: value })).toThrow('env_invalid');
    });

    it('logs the reason without the value', () => {
      expect(() => validateEnv({ ...validEnv, BIDDER_JWT_SECRET: value })).toThrow();

      expect(error).toHaveBeenCalledWith(expect.stringContaining('bidder_jwt_secret_must_differ'));
      expect(JSON.stringify(error.mock.calls)).not.toContain(value);
    });
  });

  describe('when BIDDER_TOKEN_TTL_SECONDS is unset', () => {
    it('defaults to 86_400', () => {
      expect(validateEnv(validEnv).BIDDER_TOKEN_TTL_SECONDS).toBe(86_400);
    });
  });

  describe('when BIDDER_TOKEN_TTL_SECONDS is set', () => {
    it('parses it', () => {
      expect(validateEnv({ ...validEnv, BIDDER_TOKEN_TTL_SECONDS: '3600' }).BIDDER_TOKEN_TTL_SECONDS).toBe(3600);
    });
  });

  describe('when BIDDER_TOKEN_TTL_SECONDS is 0', () => {
    it('throws env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, BIDDER_TOKEN_TTL_SECONDS: '0' })).toThrow('env_invalid');
    });
  });

  describe('when the bidder strike vars are unset', () => {
    it('defaults them', () => {
      const env = validateEnv(validEnv);

      expect(env.BIDDER_STRIKE_TEMP_BAN_THRESHOLD).toBe(3);
      expect(env.BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD).toBe(5);
      expect(env.BIDDER_TEMP_BAN_DAYS).toBe(14);
      expect(env.BIDDER_STRIKE_EXPIRY_DAYS).toBe(180);
    });
  });

  describe('when the bidder strike vars are set', () => {
    it('parses them', () => {
      const env = validateEnv({
        ...validEnv,
        BIDDER_STRIKE_TEMP_BAN_THRESHOLD: '2',
        BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD: '4',
        BIDDER_TEMP_BAN_DAYS: '7',
        BIDDER_STRIKE_EXPIRY_DAYS: '90',
      });

      expect(env.BIDDER_STRIKE_TEMP_BAN_THRESHOLD).toBe(2);
      expect(env.BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD).toBe(4);
      expect(env.BIDDER_TEMP_BAN_DAYS).toBe(7);
      expect(env.BIDDER_STRIKE_EXPIRY_DAYS).toBe(90);
    });
  });

  describe('when BIDDER_TEMP_BAN_DAYS is 0', () => {
    it('throws env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, BIDDER_TEMP_BAN_DAYS: '0' })).toThrow('env_invalid');
    });
  });

  describe('when the permanent ban threshold is not above the temporary one', () => {
    it('throws env_invalid', () => {
      expect(() =>
        validateEnv({
          ...validEnv,
          BIDDER_STRIKE_TEMP_BAN_THRESHOLD: '5',
          BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD: '5',
        }),
      ).toThrow('env_invalid');
    });
  });

  describe('when the staff TTLs are set', () => {
    it('parses them', () => {
      const env = validateEnv({
        ...validEnv,
        STAFF_JWT_TTL_SECONDS: '3600',
        STAFF_REFRESH_TOKEN_TTL_SECONDS: '7200',
      });

      expect(env).toMatchObject({ STAFF_JWT_TTL_SECONDS: 3600, STAFF_REFRESH_TOKEN_TTL_SECONDS: 7200 });
    });
  });
});

describe('validateEnv TRUST_PROXY_HOPS', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when it is not set', () => {
    it('defaults to 0', () => {
      expect(validateEnv(validEnv).TRUST_PROXY_HOPS).toBe(0);
    });
  });

  describe('when it is a string integer from 0 to 10', () => {
    it.each(['0', '1', '10'])('accepts %s as a number', (value) => {
      expect(validateEnv({ ...validEnv, TRUST_PROXY_HOPS: value }).TRUST_PROXY_HOPS).toBe(Number(value));
    });
  });

  describe('when it is out of range or not an integer', () => {
    it.each(['-1', '11', '1.5', 'abc', 'true'])('rejects %s', (value) => {
      expect(() => validateEnv({ ...validEnv, TRUST_PROXY_HOPS: value })).toThrow('env_invalid');
    });
  });
});

describe('validateEnv AUCTION_SCHEDULER_ENABLED', () => {
  describe('when unset', () => {
    it('defaults to true', () => {
      expect(validateEnv(validEnv).AUCTION_SCHEDULER_ENABLED).toBe(true);
    });
  });

  describe('when set to the string false', () => {
    it('parses to false', () => {
      expect(validateEnv({ ...validEnv, AUCTION_SCHEDULER_ENABLED: 'false' }).AUCTION_SCHEDULER_ENABLED).toBe(false);
    });
  });

  describe('when set to the string true', () => {
    it('parses to true', () => {
      expect(validateEnv({ ...validEnv, AUCTION_SCHEDULER_ENABLED: 'true' }).AUCTION_SCHEDULER_ENABLED).toBe(true);
    });
  });

  describe('when set to anything else', () => {
    it('rejects the env', () => {
      expect(() => validateEnv({ ...validEnv, AUCTION_SCHEDULER_ENABLED: 'yes' })).toThrow('env_invalid');
    });
  });
});

describe('validateEnv JOB_MONITOR_ENABLED', () => {
  describe('when unset', () => {
    it('defaults to true', () => {
      expect(validateEnv(validEnv).JOB_MONITOR_ENABLED).toBe(true);
    });
  });

  describe('when set to the string false', () => {
    it('parses to false', () => {
      expect(validateEnv({ ...validEnv, JOB_MONITOR_ENABLED: 'false' }).JOB_MONITOR_ENABLED).toBe(false);
    });
  });

  describe('when set to anything else', () => {
    it('rejects the env', () => {
      expect(() => validateEnv({ ...validEnv, JOB_MONITOR_ENABLED: 'yes' })).toThrow('env_invalid');
    });
  });
});

describe('validateEnv MAIL_PROVIDER', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when MAIL_PROVIDER is log', () => {
    it('defaults to log when unset', () => {
      expect(validateEnv(validEnv).MAIL_PROVIDER).toBe('log');
    });

    it('accepts an explicit log provider', () => {
      expect(validateEnv({ ...validEnv, MAIL_PROVIDER: 'log' }).MAIL_PROVIDER).toBe('log');
    });
  });

  describe('when MAIL_PROVIDER is resend without MAIL_FROM', () => {
    it('throws env_invalid', () => {
      const raw: Record<string, unknown> = { ...validEnv, MAIL_PROVIDER: 'resend', MAIL_RESEND_API_KEY: 're_test_key' };

      delete raw.MAIL_FROM;

      expect(() => validateEnv(raw)).toThrow('env_invalid');
    });
  });

  describe('when MAIL_PROVIDER is resend without MAIL_RESEND_API_KEY', () => {
    it('throws env_invalid', () => {
      const raw: Record<string, unknown> = {
        ...validEnv,
        MAIL_PROVIDER: 'resend',
        MAIL_FROM: 'Hyrox <no-reply@example.com>',
      };

      delete raw.MAIL_RESEND_API_KEY;

      expect(() => validateEnv(raw)).toThrow('env_invalid');
    });

    it('does not log the missing-key value', () => {
      const error = vi.spyOn(Logger.prototype, 'error');

      expect(() =>
        validateEnv({ ...validEnv, MAIL_PROVIDER: 'resend', MAIL_FROM: 'Hyrox <no-reply@example.com>' }),
      ).toThrow('env_invalid');
      expect(JSON.stringify(error.mock.calls)).not.toContain('re_test_key');
    });
  });

  describe('when MAIL_PROVIDER is resend with MAIL_FROM and MAIL_RESEND_API_KEY', () => {
    it('accepts the env', () => {
      const env = validateEnv({
        ...validEnv,
        MAIL_PROVIDER: 'resend',
        MAIL_FROM: 'Hyrox <no-reply@example.com>',
        MAIL_RESEND_API_KEY: 're_test_key',
      });

      expect(env.MAIL_PROVIDER).toBe('resend');
      expect(env.MAIL_FROM).toBe('Hyrox <no-reply@example.com>');
    });
  });

  describe('when MAIL_PROVIDER is not log or resend', () => {
    it('throws env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, MAIL_PROVIDER: 'ses' })).toThrow('env_invalid');
    });
  });

  describe('when MAIL_RESEND_API_KEY is malformed', () => {
    it('throws env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, MAIL_RESEND_API_KEY: 'not-a-key' })).toThrow('env_invalid');
    });
  });
});

describe('validateEnv WEB_BASE_URL', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when WEB_BASE_URL is missing or invalid', () => {
    it('throws env_invalid when missing', () => {
      const raw: Record<string, unknown> = { ...validEnv };

      delete raw.WEB_BASE_URL;

      expect(() => validateEnv(raw)).toThrow('env_invalid');
    });

    it.each(['', 'not a url'])('throws env_invalid for %j', (url) => {
      expect(() => validateEnv({ ...validEnv, WEB_BASE_URL: url })).toThrow('env_invalid');
    });
  });

  describe('when WEB_BASE_URL has a trailing slash', () => {
    it('throws env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, WEB_BASE_URL: 'http://localhost:5173/' })).toThrow('env_invalid');
    });
  });

  describe('when WEB_BASE_URL is a valid URL without a trailing slash', () => {
    it('returns it', () => {
      expect(validateEnv(validEnv).WEB_BASE_URL).toBe('http://localhost:5173');
    });
  });
});

describe('validateEnv EMAIL_VERIFICATION_TTL_SECONDS', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when EMAIL_VERIFICATION_TTL_SECONDS is unset', () => {
    it('defaults to 86400', () => {
      expect(validateEnv(validEnv).EMAIL_VERIFICATION_TTL_SECONDS).toBe(86_400);
    });
  });

  describe('when EMAIL_VERIFICATION_TTL_SECONDS is set', () => {
    it('parses it', () => {
      expect(validateEnv({ ...validEnv, EMAIL_VERIFICATION_TTL_SECONDS: '3600' }).EMAIL_VERIFICATION_TTL_SECONDS).toBe(
        3600,
      );
    });
  });

  describe('when EMAIL_VERIFICATION_TTL_SECONDS is below the minimum', () => {
    it('throws env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, EMAIL_VERIFICATION_TTL_SECONDS: '59' })).toThrow('env_invalid');
    });
  });
});

describe('validateEnv PASSWORD_RESET_TTL_SECONDS', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when it is not set', () => {
    it('defaults to 3_600', () => {
      expect(validateEnv(validEnv).PASSWORD_RESET_TTL_SECONDS).toBe(3_600);
    });
  });

  describe('when it is a string integer of at least 60', () => {
    it('parses it as a number', () => {
      expect(validateEnv({ ...validEnv, PASSWORD_RESET_TTL_SECONDS: '900' }).PASSWORD_RESET_TTL_SECONDS).toBe(900);
    });
  });

  describe.each(['59', '0', '-1', 'abc', '1.5'])('when it is %s', (value) => {
    it('rejects the env', () => {
      expect(() => validateEnv({ ...validEnv, PASSWORD_RESET_TTL_SECONDS: value })).toThrow('env_invalid');
    });
  });
});

describe('validateEnv BIDDER_RECOVERY_TTL_SECONDS', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when unset', () => {
    it('defaults to 900', () => {
      expect(validateEnv(validEnv).BIDDER_RECOVERY_TTL_SECONDS).toBe(900);
    });
  });

  describe('when set to the minimum', () => {
    it('parses it', () => {
      expect(validateEnv({ ...validEnv, BIDDER_RECOVERY_TTL_SECONDS: '60' }).BIDDER_RECOVERY_TTL_SECONDS).toBe(60);
    });
  });

  describe('when below the minimum', () => {
    it('throws env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, BIDDER_RECOVERY_TTL_SECONDS: '59' })).toThrow('env_invalid');
    });
  });
});

describe('validateEnv PAYMENT_RECONCILIATION_ENABLED', () => {
  describe('when unset', () => {
    it('defaults to true', () => {
      expect(validateEnv(validEnv).PAYMENT_RECONCILIATION_ENABLED).toBe(true);
    });
  });

  describe('when set to the string false', () => {
    it('parses to false', () => {
      expect(validateEnv({ ...validEnv, PAYMENT_RECONCILIATION_ENABLED: 'false' }).PAYMENT_RECONCILIATION_ENABLED).toBe(
        false,
      );
    });
  });

  describe('when set to anything else', () => {
    it('rejects the env', () => {
      expect(() => validateEnv({ ...validEnv, PAYMENT_RECONCILIATION_ENABLED: 'yes' })).toThrow('env_invalid');
    });
  });
});

describe('validateEnv PAYMENT_RECOVERY_BASE_URL', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when PAYMENT_RECOVERY_BASE_URL is missing or blank', () => {
    it('leaves it undefined so recovery is off', () => {
      expect(validateEnv(validEnv).PAYMENT_RECOVERY_BASE_URL).toBeUndefined();
      expect(validateEnv({ ...validEnv, PAYMENT_RECOVERY_BASE_URL: '' }).PAYMENT_RECOVERY_BASE_URL).toBeUndefined();
    });
  });

  describe('when PAYMENT_RECOVERY_BASE_URL is not a URL', () => {
    it('throws env_invalid', () => {
      expect(() => validateEnv({ ...validEnv, PAYMENT_RECOVERY_BASE_URL: 'not a url' })).toThrow('env_invalid');
    });
  });

  describe('when PAYMENT_RECOVERY_BASE_URL has a trailing slash', () => {
    it('strips it', () => {
      expect(
        validateEnv({ ...validEnv, PAYMENT_RECOVERY_BASE_URL: 'https://app.example.com/' }).PAYMENT_RECOVERY_BASE_URL,
      ).toBe('https://app.example.com');
    });
  });

  describe('when PAYMENT_RECOVERY_BASE_URL is a valid URL without a trailing slash', () => {
    it('returns it unchanged', () => {
      expect(
        validateEnv({ ...validEnv, PAYMENT_RECOVERY_BASE_URL: 'https://app.example.com' }).PAYMENT_RECOVERY_BASE_URL,
      ).toBe('https://app.example.com');
    });
  });
});

describe('validateEnv TOKEN_PURGE_ENABLED', () => {
  describe('when unset', () => {
    it('defaults to true', () => {
      expect(validateEnv(validEnv).TOKEN_PURGE_ENABLED).toBe(true);
    });
  });

  describe('when set to the string false', () => {
    it('parses to false', () => {
      expect(validateEnv({ ...validEnv, TOKEN_PURGE_ENABLED: 'false' }).TOKEN_PURGE_ENABLED).toBe(false);
    });
  });

  describe('when set to anything else', () => {
    it('rejects the env', () => {
      expect(() => validateEnv({ ...validEnv, TOKEN_PURGE_ENABLED: 'yes' })).toThrow('env_invalid');
    });
  });
});

describe('validateEnv alerting', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when nothing is set', () => {
    it('applies the defaults', () => {
      const env = validateEnv(validEnv);

      expect(env.ALERT_WEBHOOK_URL).toBeUndefined();
      expect(env.ALERT_MIN_SEVERITY).toBe('warn');
      expect(env.ALERT_COOLDOWN_MINUTES).toBe(60);
      expect(env.ALERT_WEBHOOK_TIMEOUT_MILLIS).toBe(5_000);
    });
  });

  describe('when ALERT_WEBHOOK_URL is blank', () => {
    it('treats it as unset', () => {
      expect(validateEnv({ ...validEnv, ALERT_WEBHOOK_URL: '  ' }).ALERT_WEBHOOK_URL).toBeUndefined();
    });
  });

  describe('when ALERT_WEBHOOK_URL is a url', () => {
    it('keeps it', () => {
      const url = 'https://hooks.slack.com/services/T0/B0/xyz';

      expect(validateEnv({ ...validEnv, ALERT_WEBHOOK_URL: url }).ALERT_WEBHOOK_URL).toBe(url);
    });
  });

  describe('when ALERT_WEBHOOK_URL is not a url', () => {
    it('rejects the env', () => {
      expect(() => validateEnv({ ...validEnv, ALERT_WEBHOOK_URL: 'not a url' })).toThrow('env_invalid');
    });
  });

  describe('when ALERT_MIN_SEVERITY is error', () => {
    it('accepts it', () => {
      expect(validateEnv({ ...validEnv, ALERT_MIN_SEVERITY: 'error' }).ALERT_MIN_SEVERITY).toBe('error');
    });
  });

  describe('when ALERT_MIN_SEVERITY is unknown', () => {
    it('rejects the env', () => {
      expect(() => validateEnv({ ...validEnv, ALERT_MIN_SEVERITY: 'info' })).toThrow('env_invalid');
    });
  });

  describe('when ALERT_COOLDOWN_MINUTES is below 1', () => {
    it('rejects the env', () => {
      expect(() => validateEnv({ ...validEnv, ALERT_COOLDOWN_MINUTES: '0' })).toThrow('env_invalid');
    });
  });

  describe('when ALERT_WEBHOOK_TIMEOUT_MILLIS is below 100', () => {
    it('rejects the env', () => {
      expect(() => validateEnv({ ...validEnv, ALERT_WEBHOOK_TIMEOUT_MILLIS: '99' })).toThrow('env_invalid');
    });
  });

  describe('when the numeric values are valid strings', () => {
    it('parses them to numbers', () => {
      const env = validateEnv({ ...validEnv, ALERT_COOLDOWN_MINUTES: '15', ALERT_WEBHOOK_TIMEOUT_MILLIS: '2000' });

      expect(env.ALERT_COOLDOWN_MINUTES).toBe(15);
      expect(env.ALERT_WEBHOOK_TIMEOUT_MILLIS).toBe(2000);
    });
  });
});
