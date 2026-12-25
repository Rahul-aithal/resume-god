import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import type { SessionUser } from "../auth/session.guard";
import {
  AcceptSuggestionDto,
  CreateSourceDto,
  DecideSuggestionsDto,
  LinkedInImportDto,
  ListSuggestionsQueryDto,
  PasteEvidenceDto,
  SourceIdParamDto,
  SuggestionIdParamDto,
} from "./dto/sources.dto";
import { SourcesService } from "./sources.service";

interface AuthedRequest extends Request {
  user: SessionUser;
}

@Controller("api/sources")
export class SourcesController {
  constructor(private readonly sources: SourcesService) {}

  @Get()
  async list(@Req() request: AuthedRequest) {
    return { sources: await this.sources.list(request.user.id) };
  }

  @Post()
  async create(@Req() request: AuthedRequest, @Body() body: CreateSourceDto) {
    return await this.sources.create(request.user.id, body.kind, body.handle);
  }

  @Post("linkedin")
  async importLinkedIn(
    @Req() request: AuthedRequest,
    @Body() body: LinkedInImportDto,
  ) {
    return await this.sources.importLinkedIn(request.user.id, body.files);
  }

  // Suggestion routes come before ":id" routes so "suggestions" isn't read as an id.

  @Get("suggestions")
  async suggestions(
    @Req() request: AuthedRequest,
    @Query() query: ListSuggestionsQueryDto,
  ) {
    return await this.sources.listSuggestions(request.user.id, query.status);
  }

  @Post("suggestions/decide")
  @HttpCode(200)
  async decide(
    @Req() request: AuthedRequest,
    @Body() body: DecideSuggestionsDto,
  ) {
    return await this.sources.decideMany(
      request.user.id,
      body.ids,
      body.decision,
    );
  }

  @Post("suggestions/:id/accept")
  @HttpCode(200)
  async accept(
    @Req() request: AuthedRequest,
    @Param() { id }: SuggestionIdParamDto,
    @Body() body: AcceptSuggestionDto,
  ) {
    return await this.sources.accept(request.user.id, id, body.edit);
  }

  @Post("suggestions/:id/reject")
  @HttpCode(200)
  async reject(
    @Req() request: AuthedRequest,
    @Param() { id }: SuggestionIdParamDto,
  ) {
    return await this.sources.reject(request.user.id, id);
  }

  @Post(":id/sync")
  @HttpCode(202)
  async sync(@Req() request: AuthedRequest, @Param() { id }: SourceIdParamDto) {
    return await this.sources.sync(request.user.id, id);
  }

  @Post(":id/paste")
  @HttpCode(202)
  async paste(
    @Req() request: AuthedRequest,
    @Param() { id }: SourceIdParamDto,
    @Body() body: PasteEvidenceDto,
  ) {
    return await this.sources.paste(request.user.id, id, body.items);
  }

  @Delete(":id")
  async remove(
    @Req() request: AuthedRequest,
    @Param() { id }: SourceIdParamDto,
  ) {
    await this.sources.remove(request.user.id, id);
    return { status: "deleted" };
  }
}
