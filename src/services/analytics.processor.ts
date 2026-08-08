import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger, Injectable } from '@nestjs/common';
import { ClickHouseService } from './clickhouse.service';
import { OnModuleDestroy } from '@nestjs/common';

@Processor('analytics', {
    concurrency: 5,
})
@Injectable()
export class AnalyticsProcessor extends WorkerHost implements OnModuleDestroy {
    private readonly logger = new Logger(AnalyticsProcessor.name);
    private buffer: any[] = [];
    private readonly BUFFER_LIMIT = 100;
    private flushTimer: NodeJS.Timeout | null = null;

    constructor(private readonly clickHouseService: ClickHouseService) {
        super();
        // Fallback flush every 5 seconds if buffer isn't full
        this.flushTimer = setInterval(() => this.flushBuffer(), 5000);
    }

    onModuleDestroy() {
        if (this.flushTimer) {
            clearInterval(this.flushTimer);
        }
    }

    async process(job: Job<any, any, string>): Promise<any> {
        this.buffer.push({
            short_alias: job.data.shortUrl,
            ip_address: job.data.ipAddress,
            user_agent: job.data.userAgent,
            // ClickHouse's DateTime64 text parser doesn't accept the ISO 8601
            // "T"/"Z" that Date#toISOString() produces - normalize to its
            // "YYYY-MM-DD HH:MM:SS.mmm" expectation.
            timestamp: job.data.timestamp.replace('T', ' ').replace('Z', '')
        });

        if (this.buffer.length >= this.BUFFER_LIMIT) {
            await this.flushBuffer();
        }
    }

    private async flushBuffer() {
        if (this.buffer.length === 0) return;

        const dataToInsert = [...this.buffer];
        this.buffer = []; // clear buffer early to accept new jobs

        try {
            await this.clickHouseService.getClient().insert({
                table: 'clicks',
                values: dataToInsert,
                format: 'JSONEachRow',
            });
            this.logger.log(`Flushed ${dataToInsert.length} click events to ClickHouse.`);
        } catch (error) {
            this.logger.error('Failed to flush analytics to ClickHouse', error);
            // In a production scenario, you might want to requeue these or write to a Dead Letter Queue
            // For now we will push them back to the buffer to retry
            this.buffer.push(...dataToInsert);
        }
    }
}
