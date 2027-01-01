// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Get, Header, HttpStatus, Inject, Query, Req, UnauthorizedException } from '@nestjs/common';
import { plantSlug } from '@northmes/core-contracts';
import { ApiController } from '@northmes/sdk/rest';
import { firstPartyError } from '../../../../http/first-party-error.ts';
import { PresentationService } from '../../core/presentation.service.ts';
import type { RequestWithPrincipal } from '../access/principal.guard.ts';

@ApiController({ module: 'web', family: 'first-party' })
export class WebModulesController {
  constructor(@Inject(PresentationService) private readonly presentation: PresentationService) {}

  @Get('modules')
  @Header('Cache-Control', 'no-store')
  modules(@Req() request: RequestWithPrincipal, @Query('plant') plant: unknown) {
    if (!request.principal) throw new UnauthorizedException();
    const parts = typeof plant === 'string' ? plant.split('/') : [];
    if (
      !parts.length ||
      parts.length > 2 ||
      !parts.every((part) => plantSlug.safeParse(part).success)
    ) {
      const errorCode = 'core.invalid_plant_slug';
      const message = 'Choose a plant by slug.';
      throw firstPartyError(HttpStatus.BAD_REQUEST, errorCode, message, [
        { path: ['plant'], code: errorCode, message },
      ]);
    }
    return this.presentation.boot(request.principal, parts.join('/'));
  }
}
