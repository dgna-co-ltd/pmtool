import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  CreateProductInput,
  createProductSchema,
  ProductDto,
  ProjectDto,
  SpawnProjectFromProductInput,
  spawnProjectFromProductSchema,
  UpdateProductInput,
  updateProductSchema,
} from '@pmtool/shared-types';
import { Product } from '@prisma/client';
import { ProductsService } from './products.service';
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
import { toProductDto } from './product.mapper';
import { toProjectDto } from '../projects/project.mapper';

const CAN_MANAGE_PRODUCTS = ['OWNER', 'ADMIN', 'PM'] as const;

@ApiTags('products')
@Controller({ path: 'organizations/:orgSlug/products', version: '1' })
@UseGuards(OrgMembershipGuard)
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post()
  @UseGuards(RolesGuard)
  @Roles(...CAN_MANAGE_PRODUCTS)
  @LogActivity('Product', 'created')
  async create(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProductSchema)) body: CreateProductInput,
  ): Promise<{ data: ProductDto }> {
    if (ctx.organization.status === 'ARCHIVED') {
      throw new ForbiddenException(
        'Không thể tạo sản phẩm/dịch vụ mới trong tổ chức đã lưu trữ',
      );
    }
    const product = await this.productsService.create(
      ctx.organization.id,
      user.id,
      body,
    );
    return { data: toProductDto(product) };
  }

  @Get()
  async list(
    @CurrentOrg() ctx: CurrentOrgContext,
  ): Promise<{ data: ProductDto[] }> {
    const products = await this.productsService.list(ctx.organization.id);
    return { data: products.map(toProductDto) };
  }

  @Get(':productKey')
  @UseGuards(ProductGuard)
  async getOne(
    @CurrentProduct() product: Product,
  ): Promise<{ data: ProductDto }> {
    return { data: toProductDto(product) };
  }

  @Patch(':productKey')
  @UseGuards(ProductGuard, RolesGuard)
  @Roles(...CAN_MANAGE_PRODUCTS)
  @LogActivity('Product', 'updated')
  async update(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProduct() product: Product,
    @Body(new ZodValidationPipe(updateProductSchema)) body: UpdateProductInput,
  ): Promise<{ data: ProductDto }> {
    const updated = await this.productsService.update(
      ctx.organization.id,
      product.id,
      body,
    );
    return { data: toProductDto(updated) };
  }

  @Get(':productKey/projects')
  @UseGuards(ProductGuard)
  async listProjects(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProduct() product: Product,
  ): Promise<{ data: ProjectDto[] }> {
    const projects = await this.productsService.listProjects(
      ctx.organization.id,
      product.id,
    );
    return { data: projects.map(toProjectDto) };
  }

  @Post(':productKey/spawn-project')
  @UseGuards(ProductGuard, RolesGuard)
  @Roles(...CAN_MANAGE_PRODUCTS)
  @LogActivity('Project', 'created')
  async spawnProject(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProduct() product: Product,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(spawnProjectFromProductSchema))
    body: SpawnProjectFromProductInput,
  ): Promise<{ data: ProjectDto }> {
    const project = await this.productsService.spawnProject(
      ctx.organization.id,
      product,
      user.id,
      body,
    );
    return { data: toProjectDto(project) };
  }
}
