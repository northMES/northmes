// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { PresentationService } from '../../core/presentation.service.ts';
import { SavePresentationSettings } from './mutations/save-presentation-settings.mutation.ts';
import { PresentationQueryResolver } from './queries/presentation.query.resolver.ts';

@Module({
  exports: [PresentationService],
  providers: [PresentationService, PresentationQueryResolver, SavePresentationSettings],
})
export class PresentationModule {}
