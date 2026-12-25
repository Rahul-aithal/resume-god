import { IsBoolean, Matches, MaxLength } from "class-validator";

import {
  OptionalField,
  OptionalText,
  RequiredText,
} from "../../common/validation/decorators";
import {
  HEADLINE_MAX_LENGTH,
  PROFILE_HANDLE_MESSAGE,
  PROFILE_HANDLE_PATTERN,
  SUMMARY_MAX_LENGTH,
} from "../constants/profile.constants";

export class UpdateProfileCardDto {
  @OptionalField()
  @RequiredText()
  @Matches(PROFILE_HANDLE_PATTERN, { message: PROFILE_HANDLE_MESSAGE })
  handle?: string;

  @OptionalField()
  @IsBoolean()
  is_public?: boolean;

  @OptionalText()
  @MaxLength(HEADLINE_MAX_LENGTH)
  headline?: string;

  @OptionalText()
  @MaxLength(SUMMARY_MAX_LENGTH)
  summary?: string;
}

export class ProfileHandleParamDto {
  @RequiredText()
  @Matches(PROFILE_HANDLE_PATTERN, { message: PROFILE_HANDLE_MESSAGE })
  handle!: string;
}
