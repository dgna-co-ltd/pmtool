import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  CreateMeetingInput,
  createMeetingSchema,
  deleteMeetingQuerySchema,
  MeetingSeriesScope,
  ListMeetingsQuery,
  listMeetingsQuerySchema,
  MeetingDetailDto,
  MeetingDto,
  RespondMeetingInput,
  respondMeetingSchema,
  UpdateMeetingInput,
  updateMeetingSchema,
} from '@pmtool/shared-types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { OrgMembershipGuard } from '../../common/guards/org-membership.guard';
import {
  CurrentOrg,
  CurrentOrgContext,
} from '../../common/decorators/current-org.decorator';
import { MeetingCaller, MeetingsService } from './meetings.service';

function callerOf(
  ctx: CurrentOrgContext,
  user: AuthenticatedUser,
): MeetingCaller {
  return { userId: user.id, orgRole: ctx.role };
}

/** Permissions depend on the meeting (organizer, attendee, project role), so the service checks them. */
@ApiTags('meetings')
@Controller({ path: 'organizations/:orgSlug/meetings', version: '1' })
@UseGuards(OrgMembershipGuard)
export class MeetingsController {
  constructor(private readonly meetings: MeetingsService) {}

  @Get()
  async list(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listMeetingsQuerySchema))
    query: ListMeetingsQuery,
  ): Promise<{ data: MeetingDto[] }> {
    return {
      data: await this.meetings.list(
        ctx.organization.id,
        callerOf(ctx, user),
        query,
      ),
    };
  }

  @Get(':meetingId')
  async get(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('meetingId') meetingId: string,
  ): Promise<{ data: MeetingDetailDto }> {
    return {
      data: await this.meetings.get(
        ctx.organization.id,
        callerOf(ctx, user),
        meetingId,
      ),
    };
  }

  @Post()
  async create(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createMeetingSchema)) body: CreateMeetingInput,
  ): Promise<{ data: MeetingDetailDto }> {
    return {
      data: await this.meetings.create(
        ctx.organization.id,
        callerOf(ctx, user),
        body,
      ),
    };
  }

  @Patch(':meetingId')
  async update(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('meetingId') meetingId: string,
    @Body(new ZodValidationPipe(updateMeetingSchema)) body: UpdateMeetingInput,
  ): Promise<{ data: MeetingDetailDto }> {
    return {
      data: await this.meetings.update(
        ctx.organization.id,
        callerOf(ctx, user),
        meetingId,
        body,
      ),
    };
  }

  @Post(':meetingId/response')
  async respond(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('meetingId') meetingId: string,
    @Body(new ZodValidationPipe(respondMeetingSchema))
    body: RespondMeetingInput,
  ): Promise<{ data: MeetingDetailDto }> {
    return {
      data: await this.meetings.respond(
        ctx.organization.id,
        callerOf(ctx, user),
        meetingId,
        body,
      ),
    };
  }

  @Delete(':meetingId')
  async remove(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('meetingId') meetingId: string,
    @Query(new ZodValidationPipe(deleteMeetingQuerySchema))
    query: { scope?: MeetingSeriesScope },
  ): Promise<{ data: { deleted: number } }> {
    return {
      data: await this.meetings.remove(
        ctx.organization.id,
        callerOf(ctx, user),
        meetingId,
        query.scope,
      ),
    };
  }
}
