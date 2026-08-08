import { Injectable, ConflictException, UnauthorizedException } from "@nestjs/common";
import * as bcrypt from "bcrypt";
import { CassandraService } from "./cassandra.service";

const SALT_ROUNDS = 12;

@Injectable()
export class UserService {
    constructor(private readonly cassandraService: CassandraService) {}

    async createUser(username: string, password: string): Promise<void> {
        const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
        const createdAt = new Date();

        const insertQuery = `
            INSERT INTO users (username, password_hash, created_at)
            VALUES (?, ?, ?) IF NOT EXISTS
        `;
        const result = await this.cassandraService.getClient().execute(
            insertQuery,
            [username, passwordHash, createdAt],
            { prepare: true }
        );

        const applied = result.rows?.[0]?.get('[applied]');
        if (!applied) {
            throw new ConflictException("Username already taken");
        }
    }

    async validateUser(username: string, password: string): Promise<string> {
        const query = 'SELECT username, password_hash FROM users WHERE username = ?';
        const result = await this.cassandraService.getClient().execute(query, [username], { prepare: true });

        const row = result.rows?.[0];
        if (!row) {
            throw new UnauthorizedException("Invalid username or password");
        }

        const passwordMatches = await bcrypt.compare(password, row.password_hash);
        if (!passwordMatches) {
            throw new UnauthorizedException("Invalid username or password");
        }

        return row.username;
    }
}
