import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  CreateDepartmentData,
  createDepartmentSchema,
  DepartmentDto,
  UpdateDepartmentData,
  updateDepartmentSchema,
} from '@pmtool/shared-types';
import { LogActivity } from '../../common/decorators/log-activity.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { OrgMembershipGuard } from '../../common/guards/org-membership.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  CurrentOrg,
  CurrentOrgContext,
} from '../../common/decorators/current-org.decorator';
import { DepartmentsService } from './departments.service';
import { toDepartmentDto } from './hr.mapper';

const CAN_MANAGE_HR = ['OWNER', 'ADMIN'] as const;

@ApiTags('hr')
@Controller({ path: 'organizations/:orgSlug/departments', version: '1' })
@UseGuards(OrgMembershipGuard)
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  /** The organization chart is visible to every member. */
  @Get()
  async list(
    @CurrentOrg() ctx: CurrentOrgContext,
  ): Promise<{ data: DepartmentDto[] }> {
    const rows = await this.departments.list(ctx.organization.id);
    return { data: rows.map(toDepartmentDto) };
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles(...CAN_MANAGE_HR)
  @LogActivity('Department', 'created')
  async create(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createDepartmentSchema))
    body: CreateDepartmentData,
  ): Promise<{ data: DepartmentDto }> {
    const d = await this.departments.create(ctx.organization.id, user.id, body);
    return { data: toDepartmentDto(d) };
  }

  @Patch(':departmentId')
  @UseGuards(RolesGuard)
  @Roles(...CAN_MANAGE_HR)
  @LogActivity('Department', 'updated')
  async update(
    @CurrentOrg() ctx: CurrentOrgContext,
    @Param('departmentId') departmentId: string,
    @Body(new ZodValidationPipe(updateDepartmentSchema))
    body: UpdateDepartmentData,
  ): Promise<{ data: DepartmentDto }> {
    const d = await this.departments.update(
      ctx.organization.id,
      departmentId,
      body,
    );
    return { data: toDepartmentDto(d) };
  }

  @Delete(':departmentId')
  @HttpCode(204)
  @UseGuards(RolesGuard)
  @Roles(...CAN_MANAGE_HR)
  @LogActivity('Department', 'deleted', 'departmentId')
  async remove(
    @CurrentOrg() ctx: CurrentOrgContext,
    @Param('departmentId') departmentId: string,
  ): Promise<void> {
    await this.departments.remove(ctx.organization.id, departmentId);
  }
}
