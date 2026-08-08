import { Body, Controller, Get, Param, Post, Req, Res, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ShortenDto } from "../dto/shorten.dto";
import { ShortenService } from "../services/shorten.service";

@Controller('/v1')
export class ShortenController{
    constructor(
        private readonly iShortenService: ShortenService
    ){}

    @UseGuards(JwtAuthGuard)
    @Post('shorten')
    async shorten(@Body() dto: ShortenDto, @Req() req:any){
        const userId = req.user.id
        return await this.iShortenService.generateShortLink(dto, userId);
    }

    @Get(':shortUrl')
    async redirect(@Param('shortUrl') shortUrl: string, @Req() req: any, @Res() res: any){
        // req.ip already resolves correctly off X-Forwarded-For when the
        // 'trust proxy' setting (see main.ts) is configured for your deployment -
        // reading the raw header here directly would let a client spoof it.
        const ipAddress = req.ip;
        const userAgent = req.headers['user-agent'];
        const longUrl = await this.iShortenService.findLongUrl(shortUrl, ipAddress, userAgent);
        return res.redirect(302, longUrl);
    }
}