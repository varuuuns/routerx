import { Module } from "@nestjs/common";
import { ShortenController } from "./controller/shorten.controller";
import { HealthController } from "./controller/health.controller";
import { ShortenService } from "./services/shorten.service";
import { ConfigModule } from "@nestjs/config";
import { CacheModule } from "@nestjs/cache-manager";
import { redisStore } from "cache-manager-redis-yet";
import { BullModule } from '@nestjs/bullmq';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { ZookeeperClientService } from "./services/zookeeper-client.service";
import { AnalyticsService } from "./services/analytics.service";
import { AnalyticsProcessor } from "./services/analytics.processor";
import { AuthModule } from "./auth/auth.module";
import { DatabaseModule } from "./database/database.module";

@Module({
    imports:[
        ConfigModule.forRoot({
            isGlobal: true,
        }),
        ThrottlerModule.forRoot({
            throttlers: [{
                limit: Number(process.env.THROTTLE_LIMIT) || 20,
                ttl: Number(process.env.THROTTLE_TTL_MS) || 60000,
            }],
        }),
        DatabaseModule,
        CacheModule.registerAsync({
            isGlobal: true,
            useFactory: async () => {
                const store = await redisStore({
                    socket: {
                        host: process.env.REDIS_HOST || 'localhost',
                        port: parseInt(process.env.REDIS_PORT || '6379', 10),
                    },
                });
                return {
                    store: store as unknown as any,
                };
            },
        }),
        BullModule.forRoot({
            connection: {
                host: process.env.REDIS_HOST || 'localhost',
                port: parseInt(process.env.REDIS_PORT || '6379', 10),
            },
        }),
        BullModule.registerQueue({
            name: 'analytics',
        }),
        AuthModule
    ],
    // HealthController must come before ShortenController: its GET ':shortUrl'
    // is a single-segment catch-all, and Nest/Express match routes in
    // registration order (not by specificity) - registered the other way
    // around, a request to /health would be swallowed by :shortUrl first.
    controllers:[HealthController, ShortenController],
    providers:[
        ShortenService,
        ZookeeperClientService,
        AnalyticsService,
        AnalyticsProcessor,
        {
            provide: APP_GUARD,
            useClass: ThrottlerGuard,
        },
    ]
})
export class AppModule{}
