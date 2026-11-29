import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  CreateEmployeeData,
  createEmployeeSchema,
  EmployeeDto,
  EmployeePersonalDto,
  SyncMembersResultDto,
  UpdateEmployeeData,
  updateEmployeeSchema,
  UpsertEmployeePersonalData,
  upsertEmployeePersonalSchema,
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
import { EmployeesService } from './employees.service';
import { toEmployeeDto, toEmployeePersonalDto } from './hr.mapper';
import { PiiCrypto } from './pii-crypto';

const CAN_MANAGE_HR = ['OWNER', 'ADMIN'] as const;

@ApiTags('hr')
@Controller({ path: 'organizations/:orgSlug/employees', version: '1' })
@UseGuards(OrgMembershipGuard)
export class EmployeesController {
  constructor(
    private readonly employees: EmployeesService,
    private readonly crypto: PiiCrypto,
  ) {}

  /** Work information only — personal data has its own, gated route. */
  @Get()
  async list(
    @CurrentOrg() ctx: CurrentOrgContext,
  ): Promise<{ data: EmployeeDto[] }> {
    const rows = await this.employees.list(ctx.organization.id);
    return { data: rows.map(toEmployeeDto) };
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles(...CAN_MANAGE_HR)
  @LogActivity('Employee', 'created')
  async create(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createEmployeeSchema)) body: CreateEmployeeData,
  ): Promise<{ data: EmployeeDto }> {
    const e = await this.employees.create(ctx.organization.id, user.id, body);
    return { data: toEmployeeDto(e) };
  }

  @Post('sync-members')
  @UseGuards(RolesGuard)
  @Roles(...CAN_MANAGE_HR)
  async syncMembers(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ data: SyncMembersResultDto }> {
    const created = await this.employees.syncMembers(
      ctx.organization.id,
      user.id,
    );
    return { data: { created } };
  }

  @Get(':employeeId')
  async getOne(
    @CurrentOrg() ctx: CurrentOrgContext,
    @Param('employeeId') employeeId: string,
  ): Promise<{ data: EmployeeDto }> {
    const e = await this.employees.getOrThrow(ctx.organization.id, employeeId);
    return { data: toEmployeeDto(e) };
  }

  @Patch(':employeeId')
  @UseGuards(RolesGuard)
  @Roles(...CAN_MANAGE_HR)
  @LogActivity('Employee', 'updated')
  async update(
    @CurrentOrg() ctx: CurrentOrgContext,
    @Param('employeeId') employeeId: string,
    @Body(new ZodValidationPipe(updateEmployeeSchema)) body: UpdateEmployeeData,
  ): Promise<{ data: EmployeeDto }> {
    const e = await this.employees.update(
      ctx.organization.id,
      employeeId,
      body,
    );
    return { data: toEmployeeDto(e) };
  }

  @Delete(':employeeId')
  @HttpCode(204)
  @UseGuards(RolesGuard)
  @Roles(...CAN_MANAGE_HR)
  @LogActivity('Employee', 'deleted', 'employeeId')
  async remove(
    @CurrentOrg() ctx: CurrentOrgContext,
    @Param('employeeId') employeeId: string,
  ): Promise<void> {
    await this.employees.remove(ctx.organization.id, employeeId);
  }

  /** OWNER/ADMIN, or the person whose record it is. Deliberately not in the activity feed every member reads. */
  @Get(':employeeId/personal')
  async getPersonal(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('employeeId') employeeId: string,
  ): Promise<{ data: EmployeePersonalDto }> {
    const { employee, personal } = await this.employees.getPersonal(
      ctx.organization.id,
      employeeId,
      ctx.role,
      user.id,
    );
    return { data: toEmployeePersonalDto(employee.id, personal, this.crypto) };
  }

  @Put(':employeeId/personal')
  async upsertPersonal(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('employeeId') employeeId: string,
    @Body(new ZodValidationPipe(upsertEmployeePersonalSchema))
    body: UpsertEmployeePersonalData,
  ): Promise<{ data: EmployeePersonalDto }> {
    const { employee, personal } = await this.employees.upsertPersonal(
      ctx.organization.id,
      employeeId,
      ctx.role,
      user.id,
      body,
    );
    return { data: toEmployeePersonalDto(employee.id, personal, this.crypto) };
  }
}
