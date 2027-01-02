import { Logger } from '@nestjs/common';
import { Transform, Type, plainToInstance } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';
import { stripeKeyMode, type StripeMode } from '../common/stripe-mode';

const MIN_SECRET_LENGTH = 32;
const DEFAULT_ACCESS_TTL_SECONDS = 900;
const DEFAULT_REFRESH_TTL_SECONDS = 2_592_000;
const DEFAULT_STAFF_ACCESS_TTL_SECONDS = 900;
const DEFAULT_STAFF_REFRESH_TTL_SECONDS = 604_800;
const DEFAULT_BIDDER_TOKEN_TTL_SECONDS = 86_400;
const DEFAULT_BIDDER_STRIKE_TEMP_BAN_THRESHOLD = 3;
const DEFAULT_BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD = 5;
const DEFAULT_BIDDER_TEMP_BAN_DAYS = 14;
const DEFAULT_BIDDER_STRIKE_EXPIRY_DAYS = 180;
const DEFAULT_PORT = 3000;
const MAX_PORT = 65_535;
const DEFAULT_TRUST_PROXY_HOPS = 0;
const MAX_TRUST_PROXY_HOPS = 10;
const DEFAULT_EMAIL_VERIFICATION_TTL_SECONDS = 86_400;
const MIN_EMAIL_VERIFICATION_TTL_SECONDS = 60;
const DEFAULT_BIDDER_RECOVERY_TTL_SECONDS = 900;
const MIN_BIDDER_RECOVERY_TTL_SECONDS = 60;
const DEFAULT_PASSWORD_RESET_TTL_SECONDS = 3_600;
const MIN_PASSWORD_RESET_TTL_SECONDS = 60;
const DEFAULT_ALERT_COOLDOWN_MINUTES = 60;
const DEFAULT_ALERT_WEBHOOK_TIMEOUT_MILLIS = 5_000;
const MIN_ALERT_WEBHOOK_TIMEOUT_MILLIS = 100;

function toBoolean({ value }: { value: unknown }): unknown {
  if (value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  return value;
}

function toOptionalUrl({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }

  const trimmed = value.trim();

  return trimmed === '' ? undefined : trimmed;
}

function toOptionalBaseUrl({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }

  const trimmed = value.trim().replace(/\/+$/, '');

  return trimmed === '' ? undefined : trimmed;
}

export class EnvironmentVariables {
  @IsString()
  @Matches(/^postgres(ql)?:\/\//)
  DATABASE_URL!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PORT)
  PORT: number = DEFAULT_PORT;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_TRUST_PROXY_HOPS)
  TRUST_PROXY_HOPS: number = DEFAULT_TRUST_PROXY_HOPS;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((origin) => origin.trim())
          .filter((origin) => origin !== '')
      : value,
  )
  @IsString({ each: true })
  CORS_ORIGINS: string[] = [];

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((host) => host.trim().toLowerCase())
          .filter((host) => host !== '')
      : value,
  )
  @IsString({ each: true })
  RESULT_PROOF_URL_HOSTS: string[] = [];

  @IsString()
  @MinLength(MIN_SECRET_LENGTH)
  JWT_SECRET!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  JWT_ACCESS_TTL_SECONDS: number = DEFAULT_ACCESS_TTL_SECONDS;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  REFRESH_TOKEN_TTL_SECONDS: number = DEFAULT_REFRESH_TTL_SECONDS;

  @IsString()
  @MinLength(MIN_SECRET_LENGTH)
  STAFF_JWT_SECRET!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  STAFF_JWT_TTL_SECONDS: number = DEFAULT_STAFF_ACCESS_TTL_SECONDS;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  STAFF_REFRESH_TOKEN_TTL_SECONDS: number = DEFAULT_STAFF_REFRESH_TTL_SECONDS;

  @IsString()
  @MinLength(MIN_SECRET_LENGTH)
  BIDDER_JWT_SECRET!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  BIDDER_TOKEN_TTL_SECONDS: number = DEFAULT_BIDDER_TOKEN_TTL_SECONDS;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  BIDDER_STRIKE_TEMP_BAN_THRESHOLD: number = DEFAULT_BIDDER_STRIKE_TEMP_BAN_THRESHOLD;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD: number = DEFAULT_BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  BIDDER_TEMP_BAN_DAYS: number = DEFAULT_BIDDER_TEMP_BAN_DAYS;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  BIDDER_STRIKE_EXPIRY_DAYS: number = DEFAULT_BIDDER_STRIKE_EXPIRY_DAYS;

  @IsString()
  @MinLength(1)
  STORAGE_REGION!: string;

  @IsString()
  @MinLength(1)
  STORAGE_BUCKET!: string;

  @IsString()
  @MinLength(1)
  STORAGE_ACCESS_KEY_ID!: string;

  @IsString()
  @MinLength(1)
  STORAGE_SECRET_ACCESS_KEY!: string;

  @IsOptional()
  @IsUrl({ require_tld: false })
  STORAGE_ENDPOINT?: string;

  @IsIn(['test', 'live'])
  STRIPE_MODE!: StripeMode;

  @IsString()
  @Matches(/^(sk|rk)_.+/)
  STRIPE_SECRET_KEY!: string;

  @IsString()
  @Matches(/^whsec_.+/)
  STRIPE_PLATFORM_WEBHOOK_SECRET!: string;

  @IsString()
  @Matches(/^whsec_.+/)
  STRIPE_CONNECT_WEBHOOK_SECRET!: string;

  @IsUrl({ require_tld: false })
  STRIPE_CONNECT_RETURN_URL!: string;

  @IsUrl({ require_tld: false })
  STRIPE_CONNECT_REFRESH_URL!: string;

  @Transform(toBoolean)
  @IsBoolean()
  AUCTION_SCHEDULER_ENABLED: boolean = true;

  @Transform(toBoolean)
  @IsBoolean()
  PAYMENT_RECONCILIATION_ENABLED: boolean = true;

  @Transform(toBoolean)
  @IsBoolean()
  JOB_MONITOR_ENABLED: boolean = true;

  @Transform(toBoolean)
  @IsBoolean()
  TOKEN_PURGE_ENABLED: boolean = true;

  @IsIn(['log', 'resend'])
  MAIL_PROVIDER: 'log' | 'resend' = 'log';

  @IsOptional()
  @IsString()
  @MinLength(3)
  MAIL_FROM?: string;

  @IsOptional()
  @IsString()
  @Matches(/^re_.+/)
  MAIL_RESEND_API_KEY?: string;

  @IsUrl({ require_tld: false })
  WEB_BASE_URL!: string;

  @Transform(toOptionalBaseUrl)
  @IsOptional()
  @IsUrl({ require_tld: false })
  PAYMENT_RECOVERY_BASE_URL?: string;

  @Type(() => Number)
  @IsInt()
  @Min(MIN_EMAIL_VERIFICATION_TTL_SECONDS)
  EMAIL_VERIFICATION_TTL_SECONDS: number = DEFAULT_EMAIL_VERIFICATION_TTL_SECONDS;

  @Type(() => Number)
  @IsInt()
  @Min(MIN_BIDDER_RECOVERY_TTL_SECONDS)
  BIDDER_RECOVERY_TTL_SECONDS: number = DEFAULT_BIDDER_RECOVERY_TTL_SECONDS;

  @Type(() => Number)
  @IsInt()
  @Min(MIN_PASSWORD_RESET_TTL_SECONDS)
  PASSWORD_RESET_TTL_SECONDS: number = DEFAULT_PASSWORD_RESET_TTL_SECONDS;

  @Transform(toOptionalUrl)
  @IsOptional()
  @IsUrl({ require_tld: false })
  ALERT_WEBHOOK_URL?: string;

  @IsIn(['warn', 'error'])
  ALERT_MIN_SEVERITY: 'warn' | 'error' = 'warn';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  ALERT_COOLDOWN_MINUTES: number = DEFAULT_ALERT_COOLDOWN_MINUTES;

  @Type(() => Number)
  @IsInt()
  @Min(MIN_ALERT_WEBHOOK_TIMEOUT_MILLIS)
  ALERT_WEBHOOK_TIMEOUT_MILLIS: number = DEFAULT_ALERT_WEBHOOK_TIMEOUT_MILLIS;
}

export function validateEnv(raw: Record<string, unknown>): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, raw);
  const errors = validateSync(env);

  if (errors.length > 0) {
    const invalid = errors.map((error) => error.property).join(', ');

    new Logger('Env').error(`Invalid environment variables: ${invalid}`);

    throw new Error('env_invalid');
  }

  if (env.STAFF_JWT_SECRET === env.JWT_SECRET) {
    new Logger('Env').error('staff_jwt_secret_must_differ_from_jwt_secret');

    throw new Error('env_invalid');
  }

  if (env.BIDDER_JWT_SECRET === env.JWT_SECRET || env.BIDDER_JWT_SECRET === env.STAFF_JWT_SECRET) {
    new Logger('Env').error('bidder_jwt_secret_must_differ');

    throw new Error('env_invalid');
  }

  if (env.STRIPE_PLATFORM_WEBHOOK_SECRET === env.STRIPE_CONNECT_WEBHOOK_SECRET) {
    new Logger('Env').error('stripe_webhook_secrets_must_differ');

    throw new Error('env_invalid');
  }

  if (stripeKeyMode(env.STRIPE_SECRET_KEY) !== env.STRIPE_MODE) {
    new Logger('Env').error('stripe_mode_mismatch');

    throw new Error('env_invalid');
  }

  if (env.WEB_BASE_URL.endsWith('/')) {
    new Logger('Env').error('Invalid environment variables: WEB_BASE_URL');

    throw new Error('env_invalid');
  }

  if (env.BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD <= env.BIDDER_STRIKE_TEMP_BAN_THRESHOLD) {
    new Logger('Env').error('bidder_strike_thresholds_invalid');

    throw new Error('env_invalid');
  }

  if (env.MAIL_PROVIDER === 'resend' && env.MAIL_FROM == null) {
    new Logger('Env').error('Invalid environment variables: MAIL_FROM');

    throw new Error('env_invalid');
  }

  if (env.MAIL_PROVIDER === 'resend' && env.MAIL_RESEND_API_KEY == null) {
    new Logger('Env').error('Invalid environment variables: MAIL_RESEND_API_KEY');

    throw new Error('env_invalid');
  }

  return env;
}
