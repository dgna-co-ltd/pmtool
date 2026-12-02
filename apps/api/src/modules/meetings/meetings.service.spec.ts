import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { createMeetingSchema } from '@pmtool/shared-types';
import { MeetingsService, meetingPermissions } from './meetings.service';
import { PrismaService } from '../../prisma/prisma.service';
import { TelegramNotificationsService } from '../telegram/telegram-notifications.service';
import { NotificationsService } from '../notifications/notifications.service';

const ORG = 'org_1';
const ME = 'u_me';

function makeMeeting(overrides: Record<string, unknown> = {}) {
  return {
    id: 'm1',
    organizationId: ORG,
    projectId: null,
    seriesId: null,
    title: 'Giao ban',
    startAt: new Date('2099-01-05T02:00:00Z'),
    endAt: new Date('2099-01-05T03:00:00Z'),
    location: null,
    onlineUrl: null,
    agenda: null,
    minutes: null,
    status: 'SCHEDULED',
    organizerId: ME,
    reminderSentAt: null,
    createdAt: new Date('2098-12-01T00:00:00Z'),
    updatedAt: new Date('2098-12-01T00:00:00Z'),
    project: null,
    organizer: { id: ME, fullName: 'Me', avatarUrl: null },
    attendees: [
      {
        userId: ME,
        response: 'ACCEPTED',
        user: { id: ME, fullName: 'Me', avatarUrl: null },
      },
      {
        userId: 'u_b',
        response: 'PENDING',
        user: { id: 'u_b', fullName: 'B', avatarUrl: null },
      },
    ],
    _count: { actionTasks: 0 },
    ...overrides,
  };
}

describe('meetingPermissions', () => {
  const m = { organizerId: 'org', attendees: [{ userId: 'att' }] } as never;

  it('lets a manager edit and delete any meeting', () => {
    expect(meetingPermissions(m, 'stranger', 'PM')).toEqual({
      canEdit: true,
      canDelete: true,
    });
  });
  it('lets an attendee with an editing role edit but not delete', () => {
    expect(meetingPermissions(m, 'att', 'MEMBER')).toEqual({
      canEdit: true,
      canDelete: false,
    });
  });
  it('lets the organizer delete', () => {
    expect(meetingPermissions(m, 'org', 'MEMBER')).toEqual({
      canEdit: true,
      canDelete: true,
    });
  });
  it('gives a viewer nothing, even when invited', () => {
    expect(meetingPermissions(m, 'att', 'VIEWER')).toEqual({
      canEdit: false,
      canDelete: false,
    });
  });
  it('gives a member who is not involved nothing', () => {
    expect(meetingPermissions(m, 'other', 'MEMBER')).toEqual({
      canEdit: false,
      canDelete: false,
    });
  });
});

describe('createMeetingSchema', () => {
  const base = {
    title: 'Họp',
    startAt: '2099-01-05T02:00:00.000Z',
    endAt: '2099-01-05T03:00:00.000Z',
  };
  it('accepts a normal meeting', () => {
    expect(createMeetingSchema.safeParse(base).success).toBe(true);
  });
  it('rejects an end before the start', () => {
    expect(
      createMeetingSchema.safeParse({
        ...base,
        endAt: '2099-01-05T01:00:00.000Z',
      }).success,
    ).toBe(false);
  });
  it('rejects a meeting longer than a day', () => {
    expect(
      createMeetingSchema.safeParse({
        ...base,
        endAt: '2099-01-07T03:00:00.000Z',
      }).success,
    ).toBe(false);
  });
  it('rejects a non-http meeting link', () => {
    expect(
      createMeetingSchema.safeParse({
        ...base,
        onlineUrl: 'javascript:alert(1)',
      }).success,
    ).toBe(false);
  });
});

describe('MeetingsService', () => {
  let db: Record<string, Record<string, ReturnType<typeof vi.fn>>> & {
    $transaction: ReturnType<typeof vi.fn>;
  };
  let telegram: { notifyMeeting: ReturnType<typeof vi.fn> };
  let notifications: { notify: ReturnType<typeof vi.fn> };
  let service: MeetingsService;

  beforeEach(() => {
    db = {
      meeting: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findUniqueOrThrow: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn(),
        delete: vi.fn(),
        deleteMany: vi.fn().mockResolvedValue({ count: 3 }),
        count: vi.fn().mockResolvedValue(0),
      },
      meetingAttendee: {
        update: vi.fn(),
        deleteMany: vi.fn(),
        createMany: vi.fn(),
      },
      membership: {
        count: vi.fn(async ({ where }) => where.userId.in.length),
        findMany: vi.fn().mockResolvedValue([]),
      },
      project: { findUnique: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      projectMember: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      task: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(),
    } as never;
    db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn(db),
    );
    telegram = { notifyMeeting: vi.fn().mockResolvedValue(undefined) };
    notifications = { notify: vi.fn().mockResolvedValue(undefined) };
    service = new MeetingsService(
      { db } as unknown as PrismaService,
      telegram as unknown as TelegramNotificationsService,
      notifications as unknown as NotificationsService,
    );
  });

  it('creates a weekly series as separate rows a week apart, organizer accepted, and invites once', async () => {
    let n = 0;
    db.meeting.create.mockImplementation(async () => ({ id: `m${++n}` }));
    db.meeting.findUnique.mockResolvedValue(makeMeeting());

    await service.create(
      ORG,
      { userId: ME, orgRole: 'MEMBER' },
      {
        title: 'Giao ban',
        startAt: '2099-01-05T02:00:00.000Z',
        endAt: '2099-01-05T03:00:00.000Z',
        attendeeIds: ['u_b', ME, 'u_b'],
        repeatWeeks: 2,
      },
    );

    expect(db.meeting.create).toHaveBeenCalledTimes(3);
    const calls = db.meeting.create.mock.calls.map((c) => c[0].data);
    expect(calls[2].startAt.toISOString()).toBe('2099-01-19T02:00:00.000Z');
    expect(calls[0].seriesId).toBeTruthy();
    expect(new Set(calls.map((d) => d.seriesId)).size).toBe(1);
    expect(calls[0].attendees.createMany.data).toEqual([
      { organizationId: ORG, userId: ME, response: 'ACCEPTED' },
      { organizationId: ORG, userId: 'u_b' },
    ]);
    expect(notifications.notify).toHaveBeenCalledTimes(1);
    expect(notifications.notify.mock.calls[0][0]).toMatchObject({
      type: 'MEETING_INVITED',
      entityKind: 'meeting',
      entityId: 'm1',
      userIds: ['u_b'],
      detail: 'hàng tuần, 3 buổi',
    });
  });

  it('refuses a viewer creating a meeting', async () => {
    await expect(
      service.create(
        ORG,
        { userId: ME, orgRole: 'VIEWER' },
        {
          title: 'X',
          startAt: '2099-01-05T02:00:00.000Z',
          endAt: '2099-01-05T03:00:00.000Z',
        },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets a project override make a viewer able to create a project meeting', async () => {
    db.project.findUnique.mockResolvedValue({
      id: 'p1',
      key: 'PRJ',
      isPrivate: false,
    });
    db.projectMember.findMany.mockResolvedValue([
      { projectId: 'p1', role: 'PM' },
    ]);
    db.meeting.create.mockResolvedValue({ id: 'm1' });
    db.meeting.findUnique.mockResolvedValue(makeMeeting({ projectId: 'p1' }));
    await service.create(
      ORG,
      { userId: ME, orgRole: 'VIEWER' },
      {
        title: 'X',
        projectKey: 'PRJ',
        startAt: '2099-01-05T02:00:00.000Z',
        endAt: '2099-01-05T03:00:00.000Z',
      },
    );
    expect(db.meeting.create.mock.calls[0][0].data.projectId).toBe('p1');
  });

  it('refuses inviting someone who cannot see the private project', async () => {
    db.project.findUnique.mockResolvedValue({
      id: 'p1',
      key: 'PRJ',
      isPrivate: true,
    });
    db.projectMember.findUnique.mockResolvedValue({ role: 'PM' });
    db.membership.findMany.mockResolvedValue([
      { userId: 'u_out', role: 'MEMBER' },
    ]);
    await expect(
      service.create(
        ORG,
        { userId: ME, orgRole: 'MEMBER' },
        {
          title: 'X',
          projectKey: 'PRJ',
          attendeeIds: ['u_out'],
          startAt: '2099-01-05T02:00:00.000Z',
          endAt: '2099-01-05T03:00:00.000Z',
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('hides a private project meeting from someone outside the project', async () => {
    db.meeting.findUnique.mockResolvedValue(
      makeMeeting({
        projectId: 'p1',
        project: { id: 'p1', key: 'PRJ', name: 'P', isPrivate: true },
      }),
    );
    db.projectMember.findUnique.mockResolvedValue(null);
    await expect(
      service.get(ORG, { userId: 'u_x', orgRole: 'MEMBER' }, 'm1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('moving a meeting clears its reminder and tells the other attendees', async () => {
    db.meeting.findUnique.mockResolvedValue(makeMeeting());
    await service.update(ORG, { userId: ME, orgRole: 'MEMBER' }, 'm1', {
      startAt: '2099-01-06T02:00:00.000Z',
      endAt: '2099-01-06T03:00:00.000Z',
    });
    expect(db.meeting.update.mock.calls[0][0].data.reminderSentAt).toBeNull();
    expect(notifications.notify.mock.calls[0][0]).toMatchObject({
      type: 'MEETING_RESCHEDULED',
      userIds: ['u_b'],
    });
  });

  it('rejects a new start after the existing end', async () => {
    db.meeting.findUnique.mockResolvedValue(makeMeeting());
    await expect(
      service.update(ORG, { userId: ME, orgRole: 'MEMBER' }, 'm1', {
        startAt: '2099-01-05T04:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('replacing attendees keeps the organizer and invites only the newcomers', async () => {
    db.meeting.findUnique.mockResolvedValue(makeMeeting());
    await service.update(ORG, { userId: ME, orgRole: 'MEMBER' }, 'm1', {
      attendeeIds: ['u_c'],
    });
    expect(db.meetingAttendee.deleteMany).toHaveBeenCalledWith({
      where: { meetingId: { in: ['m1'] }, userId: { in: ['u_b'] } },
    });
    expect(db.meetingAttendee.createMany.mock.calls[0][0].data).toEqual([
      { organizationId: ORG, meetingId: 'm1', userId: 'u_c' },
    ]);
    expect(notifications.notify.mock.calls[0][0]).toMatchObject({
      type: 'MEETING_INVITED',
      userIds: ['u_c'],
    });
  });

  it('an attendee who is only a member cannot delete; the organizer deletes the following occurrences', async () => {
    db.meeting.findUnique.mockResolvedValue(makeMeeting({ seriesId: 's1' }));
    await expect(
      service.remove(ORG, { userId: 'u_b', orgRole: 'MEMBER' }, 'm1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const res = await service.remove(
      ORG,
      { userId: ME, orgRole: 'MEMBER' },
      'm1',
      'following',
    );
    expect(res).toEqual({ deleted: 3 });
    expect(db.meeting.deleteMany).toHaveBeenCalledWith({
      where: {
        organizationId: ORG,
        seriesId: 's1',
        startAt: { gte: new Date('2099-01-05T02:00:00Z') },
      },
    });
    // The row is gone, so only Telegram (no in-app link) hears about the cancellation.
    expect(notifications.notify).not.toHaveBeenCalled();
    expect(telegram.notifyMeeting).toHaveBeenCalledWith(
      expect.anything(),
      ['u_b'],
      'cancelled',
      undefined,
    );
  });

  describe('editing a weekly series', () => {
    const at = (day: number, h = 2) =>
      new Date(`2099-01-${String(day).padStart(2, '0')}T0${h}:00:00Z`);
    const series = [
      { id: 'm0', startAt: at(5), endAt: at(5, 3), status: 'DONE' },
      { id: 'm1', startAt: at(12), endAt: at(12, 3), status: 'SCHEDULED' },
      { id: 'm2', startAt: at(19), endAt: at(19, 3), status: 'DONE' },
      { id: 'm3', startAt: at(26), endAt: at(26, 3), status: 'SCHEDULED' },
    ];
    const caller = { userId: ME, orgRole: 'MEMBER' as const };
    const updatesOf = (id: string) =>
      db.meeting.update.mock.calls
        .map((c) => c[0])
        .filter((a) => a.where.id === id)
        .map((a) => a.data);

    beforeEach(() => {
      db.meeting.findUnique.mockResolvedValue(
        makeMeeting({
          seriesId: 's1',
          startAt: at(12),
          endAt: at(12, 3),
          location: 'Phòng A',
        }),
      );
      db.meeting.findMany.mockImplementation(async ({ where }) =>
        where.seriesId === 's1' && !where.startAt ? series : [],
      );
    });

    it('"all": others take only what changed, move by the same amount, and held meetings stay as they were', async () => {
      await service.update(ORG, caller, 'm1', {
        scope: 'all',
        title: 'Giao ban mới',
        location: 'Phòng A',
        startAt: at(12, 4).toISOString(),
        endAt: at(12, 5).toISOString(),
      });
      expect(updatesOf('m3')[0]).toMatchObject({
        title: 'Giao ban mới',
        location: undefined,
        startAt: at(26, 4),
        endAt: at(26, 5),
        reminderSentAt: null,
        seriesId: undefined,
      });
      expect(updatesOf('m0')).toEqual([]);
      expect(updatesOf('m2')).toEqual([]);
      expect(notifications.notify.mock.calls[0][0]).toMatchObject({
        type: 'MEETING_RESCHEDULED',
        detail: 'áp dụng cho 2 buổi',
      });
    });

    it('"following" from the middle splits off a new series for this and the later ones', async () => {
      await service.update(ORG, caller, 'm1', {
        scope: 'following',
        title: 'Giao ban mới',
      });
      const newId = updatesOf('m1')[0].seriesId;
      expect(newId).toEqual(expect.any(String));
      expect(newId).not.toBe('s1');
      expect(updatesOf('m3')[0]).toMatchObject({
        title: 'Giao ban mới',
        seriesId: newId,
      });
      expect(updatesOf('m0')).toEqual([]);
    });

    it('adds and removes attendees on every occurrence it touches', async () => {
      await service.update(ORG, caller, 'm1', {
        scope: 'all',
        attendeeIds: ['u_c'],
      });
      expect(db.meetingAttendee.deleteMany).toHaveBeenCalledWith({
        where: { meetingId: { in: ['m1', 'm3'] }, userId: { in: ['u_b'] } },
      });
      expect(
        db.meetingAttendee.createMany.mock.calls[0][0].data.map(
          (d: { meetingId: string }) => d.meetingId,
        ),
      ).toEqual(['m1', 'm3']);
    });

    it('changing how often it repeats only goes with "this and following"', async () => {
      await expect(
        service.update(ORG, caller, 'm1', { scope: 'all', repeatWeeks: 2 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('fewer occurrences from here deletes the trailing ones', async () => {
      // m1 is now the first of its own series (no earlier rows).
      db.meeting.findMany.mockImplementation(async ({ where }) => {
        if (where.seriesId !== 's1') return [];
        const rows = series.slice(1);
        return where.startAt
          ? rows.filter((r) => r.startAt >= where.startAt.gte)
          : rows;
      });
      await service.update(ORG, caller, 'm1', {
        scope: 'following',
        repeatWeeks: 1,
      });
      expect(db.meeting.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['m3'] } },
      });
    });
  });

  it('turns a one-off meeting into a weekly series, copying it with the same people', async () => {
    db.meeting.findUnique.mockResolvedValue(makeMeeting());
    db.meeting.findMany.mockImplementation(async ({ where }) =>
      where.seriesId && where.startAt
        ? [{ id: 'm1', startAt: new Date('2099-01-05T02:00:00Z') }]
        : [],
    );
    db.meeting.findUniqueOrThrow.mockResolvedValue(
      makeMeeting({ attendees: [{ userId: ME }, { userId: 'u_b' }] }),
    );
    await service.update(ORG, { userId: ME, orgRole: 'MEMBER' }, 'm1', {
      repeatWeeks: 2,
    });
    const seriesId = db.meeting.update.mock.calls
      .map((c) => c[0].data.seriesId)
      .find(Boolean);
    expect(seriesId).toEqual(expect.any(String));
    const created = db.meeting.create.mock.calls.map((c) => c[0].data);
    expect(created.map((d) => d.startAt)).toEqual([
      new Date('2099-01-12T02:00:00Z'),
      new Date('2099-01-19T02:00:00Z'),
    ]);
    expect(created[0]).toMatchObject({ seriesId, title: 'Giao ban' });
    expect(created[0].attendees.createMany.data).toEqual([
      { organizationId: ORG, userId: ME, response: 'ACCEPTED' },
      { organizationId: ORG, userId: 'u_b', response: 'PENDING' },
    ]);
    expect(notifications.notify.mock.calls[0][0]).toMatchObject({
      type: 'MEETING_RESCHEDULED',
      detail: 'lặp lại hàng tuần, 3 buổi từ buổi này',
    });
  });

  it('only an invitee can answer', async () => {
    db.meeting.findUnique.mockResolvedValue(makeMeeting());
    await expect(
      service.respond(ORG, { userId: 'u_x', orgRole: 'MEMBER' }, 'm1', {
        response: 'ACCEPTED',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await service.respond(ORG, { userId: 'u_b', orgRole: 'VIEWER' }, 'm1', {
      response: 'DECLINED',
    });
    expect(db.meetingAttendee.update).toHaveBeenCalledWith({
      where: { meetingId_userId: { meetingId: 'm1', userId: 'u_b' } },
      data: { response: 'DECLINED' },
    });
  });

  it('lists only my meetings and hides private projects I am not in', async () => {
    db.project.findMany.mockResolvedValue([{ id: 'p_hidden' }]);
    await service.list(
      ORG,
      { userId: ME, orgRole: 'MEMBER' },
      { mine: 'true', from: '2099-01-01T00:00:00.000Z' },
    );
    const where = db.meeting.findMany.mock.calls[0][0].where;
    expect(where.AND).toEqual(
      expect.arrayContaining([
        { OR: [{ projectId: null }, { projectId: { notIn: ['p_hidden'] } }] },
        { endAt: { gte: new Date('2099-01-01T00:00:00.000Z') } },
        { OR: [{ organizerId: ME }, { attendees: { some: { userId: ME } } }] },
      ]),
    );
  });
});
