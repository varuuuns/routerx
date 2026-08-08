import { Global, Module } from "@nestjs/common";
import { CassandraService } from "../services/cassandra.service";
import { ClickHouseService } from "../services/clickhouse.service";

@Global()
@Module({
    providers: [CassandraService, ClickHouseService],
    exports: [CassandraService, ClickHouseService],
})
export class DatabaseModule {}
