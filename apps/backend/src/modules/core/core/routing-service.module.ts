// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { RoutingService } from './routing.service.ts';

@Module({ providers: [RoutingService], exports: [RoutingService] })
export class RoutingServiceModule {}
