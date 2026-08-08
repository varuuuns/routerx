import { IsUrl, IsOptional, IsObject, IsNotEmpty, Matches } from "class-validator";

export class ShortenDto {
    @IsOptional()
    @Matches(/^[A-Za-z0-9]{7}$/, {message:"shortAlias must be exactly 7 alphanumeric characters"})
    shortAlias?: string;

    @IsUrl({}, {message:"please provide a valid destination url"})
    @IsNotEmpty()
    longLink!: string;

    @IsOptional()
    @IsObject()
    metaData?: Record<string, any>;
}