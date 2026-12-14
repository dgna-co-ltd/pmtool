import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AddProgramProjectInput,
  addProgramProjectSchema,
  CreateProgramInput,
  createProgramSchema,
  ProgramDetailDto,
  ProgramDto,
  UpdateProgramInput,
  updateProgramSchema,
} from '@pmtool/shared-types';
import { Program } from '@prisma/client';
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
import {
  canManageProgram,
  PROGRAM_MANAGER_ROLES,
  ProgramsService,
} from './programs.service';

@ApiTags('programs')
@Controller({ path: 'organizations/:orgSlug/programs', version: '1' })
@UseGuards(OrgMembershipGuard)
export class ProgramsController {
  constructor(private readonly programs: ProgramsService) {}

  private viewer(ctx: CurrentOrgContext, user: AuthenticatedUser) {
    return { id: user.id, role: ctx.role };
  }

  /** The program, when the viewer may change it (org owner/admin/PM, or its own manager). */
  private async managed(
    ctx: CurrentOrgContext,
    user: AuthenticatedUser,
    key: string,
  ): Promise<Program> {
    const program = await this.programs.findByKeyOrThrow(
      ctx.organization.id,
      key,
    );
    if (!canManageProgram(program, this.viewer(ctx, user))) {
      throw new ForbiddenException(
        'Chỉ Owner, Admin, PM hoặc người quản lý chương trình được sửa chương trình',
      );
    }
    if (ctx.organization.status === 'ARCHIVED') {
      throw new ForbiddenException('Tổ chức đã lưu trữ');
    }
    return program;
  }

  @Get()
  async list(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ data: ProgramDto[] }> {
    return {
      data: await this.programs.list(
        ctx.organization.id,
        this.viewer(ctx, user),
      ),
    };
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles(...PROGRAM_MANAGER_ROLES)
  @LogActivity('Program', 'created')
  async create(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProgramSchema)) body: CreateProgramInput,
  ): Promise<{ data: ProgramDetailDto }> {
    if (ctx.organization.status === 'ARCHIVED') {
      throw new ForbiddenException(
        'Không thể tạo chương trình mới trong tổ chức đã lưu trữ',
      );
    }
    const viewer = this.viewer(ctx, user);
    const program = await this.programs.create(
      ctx.organization.id,
      viewer,
      body,
    );
    return {
      data: await this.programs.detail(ctx.organization.id, program.id, viewer),
    };
  }

  @Get(':programKey')
  async getOne(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('programKey') key: string,
  ): Promise<{ data: ProgramDetailDto }> {
    const program = await this.programs.findByKeyOrThrow(
      ctx.organization.id,
      key,
    );
    return {
      data: await this.programs.detail(
        ctx.organization.id,
        program.id,
        this.viewer(ctx, user),
      ),
    };
  }

  @Patch(':programKey')
  @LogActivity('Program', 'updated')
  async update(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('programKey') key: string,
    @Body(new ZodValidationPipe(updateProgramSchema)) body: UpdateProgramInput,
  ): Promise<{ data: ProgramDetailDto }> {
    const program = await this.managed(ctx, user, key);
    await this.programs.update(ctx.organization.id, program, body);
    return {
      data: await this.programs.detail(
        ctx.organization.id,
        program.id,
        this.viewer(ctx, user),
      ),
    };
  }

  @Delete(':programKey')
  @UseGuards(RolesGuard)
  @Roles(...PROGRAM_MANAGER_ROLES)
  @HttpCode(HttpStatus.NO_CONTENT)
  @LogActivity('Program', 'deleted', 'programKey')
  async remove(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('programKey') key: string,
  ): Promise<void> {
    const program = await this.managed(ctx, user, key);
    await this.programs.remove(program);
  }

  @Post(':programKey/projects')
  @LogActivity('Program', 'updated')
  async addProject(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('programKey') key: string,
    @Body(new ZodValidationPipe(addProgramProjectSchema))
    body: AddProgramProjectInput,
  ): Promise<{ data: ProgramDetailDto }> {
    const program = await this.managed(ctx, user, key);
    const viewer = this.viewer(ctx, user);
    await this.programs.addProject(
      ctx.organization.id,
      program,
      body.projectId,
      viewer,
    );
    return {
      data: await this.programs.detail(ctx.organization.id, program.id, viewer),
    };
  }

  @Delete(':programKey/projects/:projectId')
  @LogActivity('Program', 'updated')
  async removeProject(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('programKey') key: string,
    @Param('projectId') projectId: string,
  ): Promise<{ data: ProgramDetailDto }> {
    const program = await this.managed(ctx, user, key);
    const viewer = this.viewer(ctx, user);
    await this.programs.removeProject(
      ctx.organization.id,
      program,
      projectId,
      viewer,
    );
    return {
      data: await this.programs.detail(ctx.organization.id, program.id, viewer),
    };
  }
}
