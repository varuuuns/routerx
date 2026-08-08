import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import * as zookeeper from 'node-zookeeper-client';

@Injectable()
export class ZookeeperClientService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(ZookeeperClientService.name);
    private client: zookeeper.Client;
    private readonly RANGE_SIZE = 1000000;
    private readonly ZNODE_PATH = '/routerx_range_counter';
    
    private currentRangeStart: number | null = null;
    private currentRangeEnd: number | null = null;
    private currentCounter: number | null = null;

    private nextRangeStart: number | null = null;
    private nextRangeEnd: number | null = null;
    private isFetchingNextRange = false;
    private activeAllocationPromise: Promise<{ start: number, end: number }> | null = null;
    private getNextIdMutex: Promise<void> = Promise.resolve();

    constructor() {
        const zkUrl = process.env.ZOOKEEPER_URL || 'localhost:2181';
        this.client = zookeeper.createClient(zkUrl, { sessionTimeout: 5000 });
    }

    onModuleInit(): Promise<void> {
        return new Promise((resolve, reject) => {
            this.client.once('connected', () => {
                this.logger.log('Connected directly to Zookeeper Cluster');
                
                this.client.exists(this.ZNODE_PATH, (error: any, stat: any) => {
                    if (error) return reject(error);
                    if (stat) return resolve();

                    this.client.create(
                        this.ZNODE_PATH,
                        Buffer.from('0'),
                        zookeeper.CreateMode.PERSISTENT,
                        (createError: any) => {
                            if (createError && (createError as any).getCode && (createError as any).getCode() !== zookeeper.Exception.NODE_EXISTS) {
                                return reject(createError);
                            }
                            resolve();
                        }
                    );
                });
            });

            this.client.once('disconnected', () => this.logger.log('Disconnected from Zookeeper'));
            this.client.connect();
        });
    }

    onModuleDestroy() {
        if (this.client) this.client.close();
    }

    private async allocateRangeFromZookeeper(): Promise<{ start: number, end: number }> {
        const maxRetries = 10;
        let attempts = 0;

        while (attempts < maxRetries) {
            try {
                return await new Promise((resolve, reject) => {
                    this.client.getData(this.ZNODE_PATH, (error: any, data: any, stat: any) => {
                        if (error) return reject(error);

                        const currentVal = parseInt(data.toString('utf8'), 10);
                        const nextVal = currentVal + 1;

                        this.client.setData(
                            this.ZNODE_PATH,
                            Buffer.from(nextVal.toString()),
                            stat.version,
                            (setError: any) => {
                                if (setError) return reject(setError);

                                const start = currentVal * this.RANGE_SIZE;
                                const end = start + this.RANGE_SIZE - 1;
                                this.logger.log(`Leased new range from ZK: [${start}, ${end}]`);
                                resolve({ start, end });
                            }
                        );
                    });
                });
            } catch (error: any) {
                if (error.getCode && error.getCode() === zookeeper.Exception.BAD_VERSION) {
                    attempts++;
                    this.logger.warn(`ZK Version mismatch, retrying... (${attempts}/${maxRetries})`);
                    await new Promise(res => setTimeout(res, 50 * attempts));
                } else {
                    throw error;
                }
            }
        }
        throw new Error('Failed to allocate range from ZK after max retries due to concurrency conflicts');
    }

    private async safeAllocate(): Promise<{ start: number, end: number }> {
        if (this.activeAllocationPromise) {
            return this.activeAllocationPromise;
        }
        this.activeAllocationPromise = this.allocateRangeFromZookeeper().finally(() => {
            this.activeAllocationPromise = null;
        });
        return this.activeAllocationPromise;
    }

    async getNextId(): Promise<number> {
        return new Promise<number>((resolve, reject) => {
            this.getNextIdMutex = this.getNextIdMutex.then(async () => {
                try {
                    const id = await this._getNextIdInternal();
                    resolve(id);
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    private async _getNextIdInternal(): Promise<number> {
        // Initial setup
        if (this.currentCounter === null || this.currentRangeEnd === null) {
            const range = await this.safeAllocate();
            this.currentRangeStart = range.start;
            this.currentRangeEnd = range.end;
            this.currentCounter = this.currentRangeStart;
        }

        const id = this.currentCounter;
        this.currentCounter++;

        // Range Exhaustion Transition
        if (this.currentCounter > this.currentRangeEnd) {
            if (this.nextRangeStart !== null && this.nextRangeEnd !== null) {
                this.logger.log('Switching seamlessly to pre-fetched ZK range.');
                this.currentRangeStart = this.nextRangeStart;
                this.currentRangeEnd = this.nextRangeEnd;
                this.currentCounter = this.currentRangeStart;
                
                this.nextRangeStart = null;
                this.nextRangeEnd = null;
                this.isFetchingNextRange = false;
            } else {
                this.logger.warn('Range exhausted, but next range not ready. Blocking allocation...');
                const range = await this.safeAllocate();
                this.currentRangeStart = range.start;
                this.currentRangeEnd = range.end;
                this.currentCounter = this.currentRangeStart;
            }
        }

        // Eager Pre-fetching: if 90% utilized
        const utilization = (this.currentCounter! - this.currentRangeStart!) / this.RANGE_SIZE;
        if (utilization > 0.90 && !this.isFetchingNextRange) {
            this.logger.log('Current range >90% utilized. Eagerly fetching next range from ZK...');
            this.isFetchingNextRange = true;
            this.safeAllocate().then(range => {
                this.nextRangeStart = range.start;
                this.nextRangeEnd = range.end;
                this.logger.log('Successfully pre-fetched next range.');
            }).catch(err => {
                this.logger.error('Failed to pre-fetch next range', err);
                this.isFetchingNextRange = false;
            });
        }

        return id;
    }
}
