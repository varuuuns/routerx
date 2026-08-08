import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { Client } from 'cassandra-driver';

@Injectable()
export class CassandraService implements OnModuleInit, OnModuleDestroy {
    private client: Client;
    private readonly logger = new Logger(CassandraService.name);

    constructor() {
        this.client = new Client({
            contactPoints: [process.env.CASSANDRA_HOST || '127.0.0.1'],
            localDataCenter: process.env.CASSANDRA_DC || 'datacenter1',
            keyspace: 'routerx'
        });
    }

    async onModuleInit() {
        // On a cold VM boot, Docker starts all containers together, so Cassandra
        // (slow to accept connections) may not be ready yet. Retrying with backoff
        // - rather than logging and moving on - means a fresh restart eventually
        // succeeds instead of leaving the app running with a permanently broken
        // Cassandra connection until someone notices and restarts it by hand.
        const maxAttempts = 15;
        const delayMs = 5000;
        let lastError: unknown;

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                await this.initialize();
                return;
            } catch (error) {
                lastError = error;
                this.logger.warn(`Cassandra initialization failed (attempt ${attempt}/${maxAttempts}), retrying in ${delayMs}ms...`);
                await new Promise((resolve) => setTimeout(resolve, delayMs));
            }
        }

        this.logger.error('Failed to initialize Cassandra after all retries', lastError);
        throw lastError;
    }

    private async initialize() {
        // First connect without keyspace to create it if it doesn't exist
        const initClient = new Client({
            contactPoints: [process.env.CASSANDRA_HOST || '127.0.0.1'],
            localDataCenter: process.env.CASSANDRA_DC || 'datacenter1'
        });
        await initClient.connect();
        await initClient.execute(`
            CREATE KEYSPACE IF NOT EXISTS routerx
            WITH replication = {'class': 'SimpleStrategy', 'replication_factor': '1'}
        `);
        await initClient.shutdown();

        // Connect main client
        await this.client.connect();

        // Create table
        await this.client.execute(`
            CREATE TABLE IF NOT EXISTS url_mappings (
                short_alias text PRIMARY KEY,
                long_link text,
                user_id text,
                created_at timestamp,
                meta_data text
            )
        `);

        await this.client.execute(`
            CREATE TABLE IF NOT EXISTS users (
                username text PRIMARY KEY,
                password_hash text,
                created_at timestamp
            )
        `);
        this.logger.log('Connected to Cassandra & initialized keyspace/tables.');
    }

    async onModuleDestroy() {
        await this.client.shutdown();
        this.logger.log('Disconnected from Cassandra');
    }

    getClient(): Client {
        return this.client;
    }
}
