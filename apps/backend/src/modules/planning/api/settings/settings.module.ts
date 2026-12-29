// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { SettingsService } from '../../core/settings.service.ts';
import { SaveSettings } from './mutations/save-settings.mutation.ts';
import { SettingsQueryResolver } from './queries/settings.query.resolver.ts';

@Module({ providers: [SettingsService, SettingsQueryResolver, SaveSettings] })
export class SettingsModule {}
