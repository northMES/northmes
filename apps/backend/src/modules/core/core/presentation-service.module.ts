// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { PresentationService } from './presentation.service.ts';

/** Provides presentation settings to GraphQL and the web boot controller. */
@Module({ providers: [PresentationService], exports: [PresentationService] })
export class PresentationServiceModule {}
