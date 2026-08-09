import { Injectable, NotFoundException, ConflictException, Inject, Logger, forwardRef, OnModuleDestroy } from "@nestjs/common";
import { ShortenDto } from "../dto/shorten.dto";
import { base10ToBase62 } from "../utils/base62Converter";
import { obfuscateCounter } from "../utils/aliasCipher";
import { ZookeeperClientService } from "./zookeeper-client.service";
import { AnalyticsService } from "./analytics.service";
import { CassandraService } from "./cassandra.service";
import { CACHE_MANAGER } from "@nestjs/cache-manager";
import type { Cache } from "cache-manager";
import { createClient, RedisClientType } from 'redis';

export interface UrlMapping {
    shortAlias: string;
    longLink: string;
    userId: string;
    createdAt: Date;
    metaData: Record<string, any> | null;
}

@Injectable()
export class ShortenService implements OnModuleDestroy {
    private readonly logger = new Logger(ShortenService.name);
    private readonly aliasCipherKey: string;

    // We instantiate a direct redis client here to use RedisBloom functions
    // which aren't fully exposed via cache-manager.
    private redisClient: RedisClientType;

    constructor(
        @Inject(forwardRef(() => ZookeeperClientService))
        private readonly zookeeperClient: ZookeeperClientService,
        private readonly analyticsService: AnalyticsService,
        private readonly cassandraService: CassandraService,
        @Inject(CACHE_MANAGER) private cacheManager: Cache
    ) {
        if (!process.env.ALIAS_CIPHER_KEY) {
            throw new Error("ALIAS_CIPHER_KEY environment variable must be set");
        }
        this.aliasCipherKey = process.env.ALIAS_CIPHER_KEY;

        this.redisClient = createClient({
            url: process.env.REDIS_URL || 'redis://localhost:6379'
        });
        // Without this handler, any transient connection error would be an
        // unhandled 'error' event and crash the process.
        this.redisClient.on('error', (err) => this.logger.error('Redis client error in ShortenService', err));
        this.redisClient.connect().then(() => {
            // Ensure the bloom filter exists implicitly or explicitly
            this.redisClient.bf.reserve('bloom:short_aliases', 0.01, 10000000).catch((e) => {
                // If it already exists, error is thrown, we can ignore it.
                if (!e.message.includes('ERR item exists')) {
                    this.logger.error('RedisBloom Reserve Error', e);
                }
            });
        }).catch(e => this.logger.error('Redis client connect error in ShortenService', e));
    }

    async onModuleDestroy() {
        await this.redisClient.quit().catch((e) => this.logger.error('Error closing Redis client', e));
    }

    async generateShortLink(dto: ShortenDto, userId: string): Promise<UrlMapping> {
        let shortAlias = dto.shortAlias;

        if (!shortAlias) {
            const sequentialId = await this.zookeeperClient.getNextId();
            const obfuscatedId = obfuscateCounter(sequentialId, this.aliasCipherKey);

            shortAlias = base10ToBase62(obfuscatedId);
        }

        const createdAt = new Date();
        const metaDataStr = dto.metaData ? JSON.stringify(dto.metaData) : null;

        const insertQuery = `
            INSERT INTO url_mappings (short_alias, long_link, user_id, created_at, meta_data) 
            VALUES (?, ?, ?, ?, ?) IF NOT EXISTS
        `;
        const result = await this.cassandraService.getClient().execute(
            insertQuery, 
            [shortAlias, dto.longLink, userId, createdAt, metaDataStr], 
            { prepare: true }
        );

        const applied = result.rows?.[0]?.get('[applied]');
        if (!applied) {
            throw new ConflictException("Alias already in use");
        }

        // Pre-cache the generated link
        await this.cacheManager.set(`url:${shortAlias}`, dto.longLink, 3600000); // 1 hour TTL
        
        // Add to RedisBloom Filter
        await this.redisClient.bf.add('bloom:short_aliases', shortAlias);

        return {
            shortAlias,
            longLink: dto.longLink,
            userId,
            createdAt,
            metaData: dto.metaData || null
        };
    }

    async findLongUrl(shortUrl: string, ipAddress: string = 'unknown', userAgent: string = 'unknown'): Promise<string> {
        // 0. Cache Penetration Check (RedisBloom)
        const mightExist = await this.redisClient.bf.exists('bloom:short_aliases', shortUrl);
        if (!mightExist) {
            this.logger.warn(`Bloom filter rejected ${shortUrl} - preventing DB hit.`);
            throw new NotFoundException("Short URL not found");
        }

        // 1. Check Redis Cache
        const cacheKey = `url:${shortUrl}`;
        let longLink = await this.cacheManager.get<string>(cacheKey);

        if (!longLink) {
            // 2. Fallback to Cassandra DB
            const query = 'SELECT long_link FROM url_mappings WHERE short_alias = ?';
            const result = await this.cassandraService.getClient().execute(query, [shortUrl], { prepare: true });
            
            if (!result.rows || result.rows.length === 0) {
                throw new NotFoundException("Short URL not found");
            }
            const row = result.rows![0];
            if (!row) {
                throw new NotFoundException("Short URL not found");
            }
            longLink = row.long_link;

            // 3. Populate Cache
            await this.cacheManager.set(cacheKey, longLink, 3600000);
        }

        if (!longLink) {
             throw new NotFoundException("Short URL not found");
        }

        // 4. Track Analytics via BullMQ (AnalyticsService now abstracts this)
        this.analyticsService.trackClick(shortUrl, ipAddress, userAgent);

        return longLink;
    }
}