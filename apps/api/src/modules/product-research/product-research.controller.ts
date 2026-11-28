import { Body, Controller, Get, Post, Put, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Product } from '@prisma/client';
import {
  ProductResearchDto,
  UpsertProductResearchInput,
  upsertProductResearchSchema,
} from '@pmtool/shared-types';
import { ProductResearchService } from './product-research.service';
import { LogActivity } from '../../common/decorators/log-activity.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { OrgMembershipGuard } from '../../common/guards/org-membership.guard';
import { ProductGuard } from '../../common/guards/product.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  CurrentOrg,
  CurrentOrgContext,
} from '../../common/decorators/current-org.decorator';
import { CurrentProduct } from '../../common/decorators/current-product.decorator';
import { toProductResearchDto } from './product-research.mapper';

const CAN_EDIT_RESEARCH = ['OWNER', 'ADMIN', 'PM'] as const;
const CAN_APPROVE_RESEARCH = ['OWNER', 'ADMIN'] as const;

@ApiTags('product-research')
@Controller({
  path: 'organizations/:orgSlug/products/:productKey/research',
  version: '1',
})
@UseGuards(OrgMembershipGuard, ProductGuard)
export class ProductResearchController {
  constructor(private readonly researchService: ProductResearchService) {}

  @Get()
  async get(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProduct() product: Product,
  ): Promise<{ data: ProductResearchDto | null }> {
    const research = await this.researchService.getOrNull(
      ctx.organization.id,
      product.id,
    );
    return { data: research ? toProductResearchDto(research) : null };
  }

  @Put()
  @UseGuards(RolesGuard)
  @Roles(...CAN_EDIT_RESEARCH)
  @LogActivity('ProductResearch', 'updated')
  async upsert(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProduct() product: Product,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(upsertProductResearchSchema))
    body: UpsertProductResearchInput,
  ): Promise<{ data: ProductResearchDto }> {
    const research = await this.researchService.upsert(
      ctx.organization.id,
      product.id,
      user.id,
      body,
    );
    return { data: toProductResearchDto(research) };
  }

  @Post('approve')
  @UseGuards(RolesGuard)
  @Roles(...CAN_APPROVE_RESEARCH)
  @LogActivity('ProductResearch', 'updated')
  async approve(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProduct() product: Product,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ data: ProductResearchDto }> {
    const research = await this.researchService.approve(
      ctx.organization.id,
      product.id,
      user.id,
    );
    return { data: toProductResearchDto(research) };
  }
}
