import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';

@Injectable()
export class AnalyticsService {
    private readonly logger = new Logger(AnalyticsService.name);

    constructor(@InjectQueue('analytics') private analyticsQueue: Queue) {}

    // Asynchronous tracking of clicks using BullMQ
    async trackClick(shortUrl: string, ipAddress: string, userAgent: string) {
        try {
            await this.analyticsQueue.add('track-click', {
                shortUrl,
                ipAddress: ipAddress || 'unknown',
                userAgent: userAgent || 'unknown',
                timestamp: new Date().toISOString()
            }, {
                removeOnComplete: true, // Keep Redis clean
                removeOnFail: false
            });
        } catch (err) {
            this.logger.error(`Failed to enqueue analytics for ${shortUrl}`, err);
        }
    }
}
