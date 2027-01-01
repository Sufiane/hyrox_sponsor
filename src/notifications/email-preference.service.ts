import { Injectable } from '@nestjs/common';
import type { NormalizedEmail } from '../common/email';
import { EmailOptOutDb } from './email-opt-out.db';
import type { NotificationCategory } from './notification-category';

export type EmailPreferences = { outbid: boolean; reminders: boolean };

@Injectable()
export class EmailPreferenceService {
  constructor(private readonly db: EmailOptOutDb) {}

  isOptedOut(email: NormalizedEmail, category: NotificationCategory): Promise<boolean> {
    return this.db.exists(email, category);
  }

  async get(email: NormalizedEmail): Promise<EmailPreferences> {
    const optedOut = await this.db.list(email);

    return { outbid: !optedOut.includes('OUTBID'), reminders: !optedOut.includes('REMINDERS') };
  }

  async set(email: NormalizedEmail, preferences: EmailPreferences): Promise<void> {
    await this.apply(email, 'OUTBID', preferences.outbid);
    await this.apply(email, 'REMINDERS', preferences.reminders);
  }

  private apply(email: NormalizedEmail, category: NotificationCategory, send: boolean): Promise<void> {
    return send ? this.db.remove(email, category) : this.db.add(email, category);
  }
}
