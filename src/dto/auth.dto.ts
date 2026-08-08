import { IsString, IsNotEmpty, MinLength, MaxLength, Matches } from "class-validator";

export class RegisterDto {
    @IsString()
    @IsNotEmpty()
    @MinLength(3)
    @MaxLength(32)
    @Matches(/^[a-zA-Z0-9_.-]+$/, { message: "username may only contain letters, numbers, underscores, dots, and hyphens" })
    username!: string;

    @IsString()
    @IsNotEmpty()
    @MinLength(8, { message: "password must be at least 8 characters" })
    password!: string;
}

export class LoginDto {
    @IsString()
    @IsNotEmpty()
    username!: string;

    @IsString()
    @IsNotEmpty()
    password!: string;
}
