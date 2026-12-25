import { Module } from "@nestjs/common";

import { GraphModule } from "../graph/graph.module";
import { LlmModule } from "../llm/llm.module";
import { SettingsModule } from "../settings/settings.module";
import { SourcesController } from "./sources.controller";
import { SourcesRepository } from "./sources.repository";
import { SourcesService } from "./sources.service";

@Module({
  imports: [GraphModule, LlmModule, SettingsModule],
  controllers: [SourcesController],
  providers: [SourcesRepository, SourcesService],
  exports: [SourcesRepository, SourcesService],
})
export class SourcesModule {}
