import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

import {
  OptionalField,
  OptionalText,
  RequiredText,
} from "../../common/validation/decorators";
import {
  BULK_DECIDE_MAX,
  HANDLE_MAX_LENGTH,
  LINKEDIN_FILE_MAX_LENGTH,
  LINKEDIN_FILES,
  PASTE_ITEM_MAX_LENGTH,
  PASTE_MAX_ITEMS,
  SOURCE_KINDS,
  SUGGESTION_STATUSES,
  type SourceKind,
  type SuggestionStatus,
} from "../constants/sources.constants";

export class SourceIdParamDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  id!: number;
}

export class SuggestionIdParamDto {
  @RequiredText()
  id!: string;
}

export class CreateSourceDto {
  @IsIn(SOURCE_KINDS.filter((kind) => kind !== "linkedin"), {
    message: "LinkedIn is added by uploading its data export.",
  })
  kind!: Exclude<SourceKind, "linkedin">;

  @RequiredText()
  @MaxLength(HANDLE_MAX_LENGTH)
  handle!: string;
}

export class PastedItemDto {
  @RequiredText()
  @MaxLength(PASTE_ITEM_MAX_LENGTH)
  text!: string;

  @OptionalText()
  @MaxLength(HANDLE_MAX_LENGTH)
  url?: string;

  @OptionalText()
  @MaxLength(40)
  date?: string;
}

export class PasteEvidenceDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(PASTE_MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => PastedItemDto)
  items!: PastedItemDto[];
}

export class LinkedInFileDto {
  @IsIn(LINKEDIN_FILES)
  name!: (typeof LINKEDIN_FILES)[number];

  @IsString()
  @MaxLength(LINKEDIN_FILE_MAX_LENGTH)
  text!: string;
}

export class LinkedInImportDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(LINKEDIN_FILES.length)
  @ValidateNested({ each: true })
  @Type(() => LinkedInFileDto)
  files!: LinkedInFileDto[];
}

export class ListSuggestionsQueryDto {
  @OptionalField()
  @IsIn(SUGGESTION_STATUSES)
  status?: SuggestionStatus;
}

const trimEach = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((item) => (typeof item === "string" ? item.trim() : item))
    : value;

/** Changes to a suggestion before accepting it. Fields depend on its type. */
export class SuggestionEditDto {
  @OptionalText()
  name?: string;

  @OptionalText()
  title?: string;

  @OptionalText()
  url?: string;

  @OptionalText()
  date_range?: string;

  @OptionalText()
  category?: string;

  @OptionalText()
  text?: string;

  @OptionalField()
  @Transform(trimEach)
  @IsArray()
  @IsString({ each: true })
  metrics?: string[];

  @OptionalField()
  @Transform(trimEach)
  @IsArray()
  @IsString({ each: true })
  skills?: string[];

  @OptionalText()
  institution?: string;

  @OptionalText()
  credential?: string;

  @OptionalText()
  issuer?: string;

  @OptionalText()
  issued_on?: string;

  @OptionalText()
  detail?: string;

  @OptionalText()
  value?: string;
}

export class AcceptSuggestionDto {
  @OptionalField()
  @ValidateNested()
  @Type(() => SuggestionEditDto)
  edit?: SuggestionEditDto;
}

export class DecideSuggestionsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BULK_DECIDE_MAX)
  @IsString({ each: true })
  ids!: string[];

  @IsIn(["accept", "reject"])
  decision!: "accept" | "reject";
}
