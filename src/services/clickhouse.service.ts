import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { createClient, ClickHouseClient } from '@clickhouse/client';

@Injectable()
export class ClickHouseService implements OnModuleInit, OnModuleDestroy {
    private client: ClickHouseClient;
    private readonly logger = new Logger(ClickHouseService.name);

    constructor() {
        this.client = createClient({
            url: process.env.CLICKHOUSE_URL || 'http://localhost:8123',
            username: process.env.CLICKHOUSE_USER || 'default',
            password: process.env.CLICKHOUSE_PASSWORD || 'password',
            database: process.env.CLICKHOUSE_DB || 'routerx_analytics',
        });
    }

    async onModuleInit() {
        try {
            // Ensure DB exists (requires default database connection first or rights, but using IF NOT EXISTS)
            await this.client.exec({ query: 'CREATE DATABASE IF NOT EXISTS routerx_analytics' });
            
            // Create the table
            await this.client.exec({
                query: `
                    CREATE TABLE IF NOT EXISTS clicks (
                        short_alias String,
                        ip_address String,
                        user_agent String,
                        timestamp DateTime64(3)
                    ) ENGINE = MergeTree()
                    ORDER BY (timestamp, short_alias)
                `
            });
            this.logger.log('Connected to ClickHouse & initialized tables.');
        } catch (error) {
            this.logger.error('Failed to initialize ClickHouse', error);
        }
    }

    async onModuleDestroy() {
        await this.client.close();
        this.logger.log('Disconnected from ClickHouse');
    }

    getClient(): ClickHouseClient {
        return this.client;
    }
}
