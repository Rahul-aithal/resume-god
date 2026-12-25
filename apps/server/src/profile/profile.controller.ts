import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { Public, type SessionUser } from "../auth/session.guard";
import { ProfileHandleParamDto, UpdateProfileCardDto } from "./dto/profile.dto";
import { ProfileService } from "./profile.service";

interface AuthedRequest extends Request {
  user: SessionUser;
}

@Controller("api")
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get("profile")
  async get(@Req() request: AuthedRequest) {
    return await this.profile.get(request.user.id, request.user);
  }

  @Put("profile/card")
  async updateCard(
    @Req() request: AuthedRequest,
    @Body() body: UpdateProfileCardDto,
  ) {
    return await this.profile.updateCard(request.user.id, request.user, body);
  }

  @Post("profile/insights")
  @HttpCode(200)
  async insights(@Req() request: AuthedRequest) {
    return await this.profile.generateInsights(request.user.id, request.user);
  }

  @Public()
  @Get("public/profiles/:handle")
  async publicProfile(@Param() { handle }: ProfileHandleParamDto) {
    return await this.profile.getPublic(handle);
  }
}
