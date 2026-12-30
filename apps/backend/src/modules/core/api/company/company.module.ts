// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { CompanyServiceModule } from '../../core/company-service.module.ts';
import { CreatePlant } from './mutations/create-plant.mutation.ts';
import { CompanyQueryResolver } from './queries/company.query.resolver.ts';

/** core's GraphQL surface for companies and their plants. */
@Module({ imports: [CompanyServiceModule], providers: [CompanyQueryResolver, CreatePlant] })
export class CompanyModule {}
