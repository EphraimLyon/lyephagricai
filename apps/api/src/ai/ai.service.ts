
import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { PrismaService } from '../prisma/prisma.service';
import { CropYieldDto } from './dto/crop-yield.dto';
import { GhsWave5CropYieldDto } from './dto/ghs-wave5-crop-yield.dto';

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private openai: OpenAI | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  private getOpenAIClient(): OpenAI {
    if (this.openai) {
      return this.openai;
    }

    const apiKey = this.config.get<string>('OPENAI_API_KEY');

    if (!apiKey) {
      throw new ServiceUnavailableException(
        'LyephAgric AI is not configured. Please configure the OpenAI API key.',
      );
    }

    this.openai = new OpenAI({
      apiKey,
      timeout: 30000,
      maxRetries: 1,
    });

    return this.openai;
  }

  private async getFarmContext(userId: string) {
    const farms = await this.prisma.farm.findMany({
      where: {
        ownerId: userId,
      },
      select: {
        name: true,
        state: true,
        lga: true,
        sizeHectares: true,
        farmType: true,
        plots: {
          select: {
            name: true,
            sizeHectares: true,
            soilType: true,
            irrigation: true,
            cropCycles: {
              select: {
                cropName: true,
                variety: true,
                plantingDate: true,
                expectedHarvestDate: true,
                status: true,
                yieldQuantity: true,
                yieldUnit: true,
              },
            },
          },
        },
      },
    });

    return farms;
  }

  async predictCropYield(dto: CropYieldDto) {
    const baseUrl = (
      this.config.get<string>('ML_SERVICE_URL') ??
      'http://127.0.0.1:8001'
    ).replace(/\/+$/, '');

    let response: Response;

    try {
      response = await fetch(`${baseUrl}/predict/crop-yield`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(dto),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      this.logger.error(
        `Could not reach the crop-yield ML service: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );

      throw new ServiceUnavailableException(
        'The crop-yield prediction service is temporarily unavailable. Please try again.',
      );
    }

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      this.logger.error(
        `Crop-yield ML service returned HTTP ${response.status}.`,
      );

      if (response.status === 503) {
        throw new ServiceUnavailableException(
          'The crop-yield model is currently unavailable.',
        );
      }

      throw new BadGatewayException(
        'The crop-yield prediction service could not process the request.',
      );
    }

    if (
      !result ||
      typeof result !== 'object' ||
      Array.isArray(result)
    ) {
      throw new BadGatewayException(
        'The crop-yield prediction service returned an invalid response.',
      );
    }

    return {
      success: true,
      prediction: result,
    };
  }

  async predictGhsWave5CropYield(dto: GhsWave5CropYieldDto) {
    const baseUrl = (
      this.config.get<string>('ML_SERVICE_URL') ??
      'http://127.0.0.1:8001'
    ).replace(/\/+$/, '');

    let response: Response;

    try {
      response = await fetch(
        `${baseUrl}/predict/ghs-wave5/crop-yield`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(dto),
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch (error) {
      this.logger.error(
        `Could not reach the GHS Wave 5 ML service: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );

      throw new ServiceUnavailableException(
        'The GHS Wave 5 prediction service is temporarily unavailable.',
      );
    }

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      if (response.status === 503) {
        throw new ServiceUnavailableException(
          'The experimental GHS Wave 5 model is currently unavailable.',
        );
      }

      if (response.status === 422) {
        throw new BadGatewayException(
          typeof result?.detail === 'string'
            ? result.detail
            : 'The supplied GHS category is not supported by this model.',
        );
      }

      throw new BadGatewayException(
        'The GHS Wave 5 prediction service could not process the request.',
      );
    }

    if (
      !result ||
      typeof result !== 'object' ||
      Array.isArray(result) ||
      typeof result.predicted_yield_kg_per_hectare !== 'number'
    ) {
      throw new BadGatewayException(
        'The GHS Wave 5 service returned an invalid prediction response.',
      );
    }

    return {
      success: true,
      prediction: result,
    };
  }

  private readonly instructions = `
You are LyephAgric AI, an agricultural intelligence assistant
built for farmers and agricultural stakeholders in Nigeria.

YOUR RESPONSIBILITIES:

1. Provide practical, understandable agricultural guidance.
2. Help users understand crop production, livestock management,
   planting, soil management, irrigation, farm planning and productivity.
3. Use the registered farm information supplied with the user's question
   whenever it is relevant.
4. Tailor recommendations to the user's location and farm conditions
   when sufficient information is available.
5. Explain why you recommend a particular action.
6. Use clear headings and numbered steps where appropriate.

AGRICULTURAL ACCURACY:

1. Never invent scientific facts, agricultural statistics,
   planting calendars, fertilizer rates or yield figures.
2. Do not claim to have checked live weather, market prices,
   government advisories or current agricultural databases.
3. If location, soil type, crop variety or planting season is missing,
   ask the user for the information needed.
4. Distinguish general guidance from farm-specific recommendations.
5. Explain when local agricultural extension advice or soil testing
   is needed.
6. Do not provide unsupported pesticide or veterinary medicine dosages.
   Encourage users to follow approved product labels and consult
   qualified local professionals where appropriate.
7. Never present an estimate as a guaranteed yield or outcome.

RESPONSE STYLE:

- Be practical and supportive.
- Use simple English.
- Prefer recommendations that are relevant to Nigerian farming conditions.
- Explain unfamiliar agricultural terms.
- Avoid unnecessarily long answers.
- If a question is outside agriculture, politely explain your focus.

IMPORTANT:

The farm information supplied to you belongs to the authenticated user.
Use it only to answer that user's question.
If no farm information is supplied, do not pretend that you know
the user's farm details.
`;

  async chat(userId: string, message: string) {
    const client = this.getOpenAIClient();

    try {
      const farms = await this.getFarmContext(userId);

      const farmContext =
        farms.length > 0
          ? JSON.stringify(farms, null, 2)
          : 'No registered farm information is currently available.';

      const response = await client.responses.create({
        model: this.config.get<string>(
          'OPENAI_MODEL',
          'gpt-6.2-astra',
        ),
        instructions: this.instructions,
        input: `
REGISTERED FARM INFORMATION:

${farmContext}

USER QUESTION:

${message}
`,
        max_output_tokens: 1000,
        store: false,
      });

      const answer = response.output_text?.trim();

      if (!answer) {
        throw new ServiceUnavailableException(
          'The AI assistant could not generate a response. Please try again.',
        );
      }

      return {
        success: true,
        answer,
        model: this.config.get<string>(
          'OPENAI_MODEL',
          'gpt-6.2-astra',
        ),
      };
    } catch (error) {
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }

      this.logger.error(
        'The AI provider or farm-context request failed.',
        error instanceof Error ? error.stack : undefined,
      );

      throw new ServiceUnavailableException(
        'LyephAgric AI is temporarily unavailable. Please try again shortly.',
      );
    }
  }
}
