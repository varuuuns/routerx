// Load .env before anything else reads process.env (including HyperDX init below
// and module-level config like JWT_SECRET, which is otherwise evaluated too early).
import 'dotenv/config';

import { init } from '@hyperdx/node-opentelemetry';

// Initialize HyperDX before any other imports
init({
  apiKey: process.env.HYPERDX_API_KEY || 'your-hyperdx-api-key',
  service: 'routerx',
});

import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { ValidationPipe } from "@nestjs/common";
import { NestExpressApplication } from "@nestjs/platform-express";

async function bootstrap(){
    const app = await NestFactory.create<NestExpressApplication>(AppModule);

    // Only trust X-Forwarded-For if explicitly configured (e.g. "1" when running
    // behind a single reverse proxy/load balancer). Left unset, Express ignores
    // the header entirely, which is the safe default - otherwise req.ip would be
    // spoofable by anyone able to reach the app directly.
    if (process.env.TRUST_PROXY) {
        app.set('trust proxy', process.env.TRUST_PROXY);
    }

    // The deployed frontend is served from the same origin (Caddy), so it never
    // needs CORS - this is purely so `npm run dev` on the frontend (a different
    // origin/port) can still talk to this API during local development.
    const corsOrigins = process.env.CORS_ORIGINS?.split(',').map((o) => o.trim()) ?? [
        'http://localhost:5173',
    ];
    app.enableCors({ origin: corsOrigins });

    // Enable global validation so our DTOs actually work
    app.useGlobalPipes(new ValidationPipe({
        whitelist: true, // Strips away properties that don't have decorators in the DTO
        forbidNonWhitelisted: true, // Throws an error if extra properties are sent
        transform: true, // Automatically transforms payloads to be objects typed according to their DTO classes
    }));

    const port = Number(process.env.PORT) || 3000;
    await app.listen(port);

    // after this the zookeeper service should be called to get number range 
}

bootstrap().catch((error) => {
    // eslint-disable-next-line no-console
    console.error('Fatal error during bootstrap, exiting so the container restarts:', error);
    process.exit(1);
});