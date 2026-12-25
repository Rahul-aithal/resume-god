import { Module } from "@nestjs/common";

import { GraphModule } from "../graph/graph.module";
import { LlmModule } from "../llm/llm.module";
import { SettingsModule } from "../settings/settings.module";
import { SourcesModule } from "../sources/sources.module";
import { ProfileController } from "./profile.controller";
import { ProfileService } from "./profile.service";

@Module({
  imports: [GraphModule, LlmModule, SettingsModule, SourcesModule],
  controllers: [ProfileController],
  providers: [ProfileService],
})
export class ProfileModule {}
