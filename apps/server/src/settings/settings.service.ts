import { Injectable } from "@nestjs/common";

import {
  LlmProviderChainService,
  type UserKeys,
  type UserModels,
} from "../llm/provider-chain.service";
import { DEFAULT_SETTINGS } from "./constants/settings.constants";
import { ApiKeyService } from "./api-key.service";
import {
  SettingsRepository,
  type SettingsPatch,
  type UserSettings,
} from "./settings.repository";

@Injectable()
export class SettingsService {
  constructor(
    private readonly settings: SettingsRepository,
    private readonly llmChain: LlmProviderChainService,
    private readonly apiKeys: ApiKeyService,
  ) {}

  async userKeys(userId: string): Promise<UserKeys> {
    return this.apiKeys.keysFor(userId);
  }

  /** What resolveList needs for this user: order, own keys, changed models. */
  async llmContext(
    userId: string,
  ): Promise<{ order: string[]; userKeys: UserKeys; models: UserModels }> {
    const settings = await this.settings.find(userId);
    // Only models the user changed: an untouched default leaves env in charge.
    const changed = (value: string, standard: string) =>
      value && value !== standard ? value : undefined;
    return {
      order: settings.llm_order
        .split(",")
        .map((item: string) => item.trim())
        .filter(Boolean),
      userKeys: await this.apiKeys.keysFor(userId),
      models: {
        gemini: changed(settings.gemini_model, DEFAULT_SETTINGS.gemini_model),
        glm: changed(settings.glm_model, DEFAULT_SETTINGS.glm_model),
        openai: changed(settings.openai_model, DEFAULT_SETTINGS.openai_model),
      },
    };
  }

  async get(userId: string): Promise<UserSettings> {
    return this.settings.find(userId);
  }

  async update(userId: string, patch: SettingsPatch): Promise<UserSettings> {
    return this.settings.update(userId, patch);
  }

  async providerStatus(userId: string) {
    const settings = await this.settings.find(userId);
    const order = settings.llm_order
      .split(",")
      .map((item: string) => item.trim())
      .filter(Boolean);
    return {
      order: order.length > 0 ? order : this.llmChain.defaultOrder(),
      auto: this.llmChain.activeLabel(
        "auto",
        await this.apiKeys.keysFor(userId),
        order,
      ),
      models: {
        gemini: settings.gemini_model,
        glm: settings.glm_model,
        openai: settings.openai_model,
      },
      default_font: settings.default_font,
    };
  }
}
