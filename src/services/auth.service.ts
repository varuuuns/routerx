import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { UserService } from "./user.service";

@Injectable()
export class AuthService {
    constructor(
        private readonly iJwtService: JwtService,
        private readonly userService: UserService,
    ) {}

    async register(username: string, password: string): Promise<{ username: string }> {
        await this.userService.createUser(username, password);
        return { username };
    }

    async login(username: string, password: string): Promise<{ access_token: string }> {
        const validatedUsername = await this.userService.validateUser(username, password);
        const payload = {
            sub: validatedUsername
        };

        return {
            access_token: this.iJwtService.sign(payload)
        };
    }
}
