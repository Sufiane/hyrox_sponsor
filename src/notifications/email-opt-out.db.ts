import { Injectable } from '@nestjs/common';
import type { NormalizedEmail } from '../common/email';
import { PrismaService } from '../prisma/prisma.service';
import type { NotificationCategory } from './notification-category';

@Injectable()
export class EmailOptOutDb {
  constructor(private readonly prisma: PrismaService) {}

  async exists(email: NormalizedEmail, category: NotificationCategory): Promise<boolean> {
    const count = await this.prisma.emailOptOut.count({ where: { email, category } });

    return count > 0;
  }

  async list(email: NormalizedEmail): Promise<NotificationCategory[]> {
    const rows = await this.prisma.emailOptOut.findMany({ where: { email }, select: { category: true } });

    return rows.map((row) => row.category);
  }

  async add(email: NormalizedEmail, category: NotificationCategory): Promise<void> {
    await this.prisma.emailOptOut.upsert({
      where: { email_category: { email, category } },
      create: { email, category },
      update: {},
    });
  }

  async remove(email: NormalizedEmail, category: NotificationCategory): Promise<void> {
    await this.prisma.emailOptOut.deleteMany({ where: { email, category } });
  }
}
