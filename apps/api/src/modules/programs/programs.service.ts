import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrgRole, Prisma, Program, TaskPriority } from '@prisma/client';
import {
  CreateProgramInput,
  PROJECT_STATUSES,
  ProgramDetailDto,
  ProgramDto,
  ProgramProjectDto,
  ProgramRollupDto,
  UpdateProgramInput,
} from '@pmtool/shared-types';
import { hiddenProjectIds } from '../../common/project-visibility';
import { PrismaService } from '../../prisma/prisma.service';

const OPEN_RISK_STATUSES = ['IDENTIFIED', 'ANALYZING', 'MITIGATING'] as const;
const FINISHED = new Set(['COMPLETED', 'ARCHIVED']);
const OVERDUE_TAKE = 10;
/** Org roles that run programs; a program's own manager may also edit it. */
export const PROGRAM_MANAGER_ROLES: readonly OrgRole[] = [
  'OWNER',
  'ADMIN',
  'PM',
];

const PROGRAM_INCLUDE = {
  manager: { select: { id: true, fullName: true, mascotCharacter: true } },
} satisfies Prisma.ProgramInclude;
type ProgramWithManager = Prisma.ProgramGetPayload<{
  include: typeof PROGRAM_INCLUDE;
}>;

interface Viewer {
  id: string;
  role: OrgRole;
}

type ProjectRow = {
  id: string;
  key: string;
  name: string;
  status: (typeof PROJECT_STATUSES)[number];
  priority: TaskPriority;
  isPrivate: boolean;
  startDate: Date | null;
  targetEndDate: Date | null;
  programId: string | null;
};

interface ProjectStats {
  total: number;
  done: number;
  overdue: number;
  risks: number;
  issues: number;
}

const percent = (done: number, total: number) =>
  total === 0 ? 0 : Math.round((done / total) * 100);

function isLate(p: ProjectRow, now: Date): boolean {
  return (
    p.targetEndDate !== null && p.targetEndDate < now && !FINISHED.has(p.status)
  );
}

export function canManageProgram(
  program: Pick<Program, 'managerId'>,
  viewer: Viewer,
): boolean {
  return (
    PROGRAM_MANAGER_ROLES.includes(viewer.role) ||
    program.managerId === viewer.id
  );
}

/** Adds up the progress of the given projects. */
export function rollup(
  projects: ProjectRow[],
  stats: Map<string, ProjectStats>,
  now: Date,
): ProgramRollupDto {
  const projectCounts = Object.fromEntries(
    PROJECT_STATUSES.map((s) => [s, 0]),
  ) as ProgramRollupDto['projectCounts'];
  let totalTasks = 0;
  let doneTasks = 0;
  let overdueTasks = 0;
  let openRisks = 0;
  let openIssues = 0;
  let lateProjects = 0;
  let earliest: Date | null = null;
  let latest: Date | null = null;
  for (const p of projects) {
    projectCounts[p.status] += 1;
    const s = stats.get(p.id);
    if (s) {
      totalTasks += s.total;
      doneTasks += s.done;
      overdueTasks += s.overdue;
      openRisks += s.risks;
      openIssues += s.issues;
    }
    if (isLate(p, now)) lateProjects += 1;
    if (p.startDate && (!earliest || p.startDate < earliest))
      earliest = p.startDate;
    if (p.targetEndDate && (!latest || p.targetEndDate > latest))
      latest = p.targetEndDate;
  }
  return {
    projectCount: projects.length,
    projectCounts,
    totalTasks,
    doneTasks,
    completionPercent: percent(doneTasks, totalTasks),
    overdueTasks,
    openRisks,
    openIssues,
    lateProjects,
    earliestStart: earliest?.toISOString() ?? null,
    latestEnd: latest?.toISOString() ?? null,
  };
}

@Injectable()
export class ProgramsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The projects of these programs that the viewer may see. */
  private async projectsOf(
    organizationId: string,
    programIds: string[],
    viewer: Viewer,
  ): Promise<ProjectRow[]> {
    if (programIds.length === 0) return [];
    const hidden = await hiddenProjectIds(
      this.prisma,
      organizationId,
      viewer.id,
      viewer.role,
    );
    return this.prisma.db.project.findMany({
      where: {
        organizationId,
        programId: { in: programIds },
        id: { notIn: hidden },
      },
      select: {
        id: true,
        key: true,
        name: true,
        status: true,
        priority: true,
        isPrivate: true,
        startDate: true,
        targetEndDate: true,
        programId: true,
      },
      // Most urgent first (the enum runs LOW → CRITICAL), then by start date.
      orderBy: [
        { priority: 'desc' },
        { startDate: { sort: 'asc', nulls: 'last' } },
        { key: 'asc' },
      ],
    });
  }

  private async statsOf(
    organizationId: string,
    projectIds: string[],
    now: Date,
  ): Promise<Map<string, ProjectStats>> {
    const out = new Map<string, ProjectStats>();
    if (projectIds.length === 0) return out;
    const scoped = { organizationId, projectId: { in: projectIds } };
    const [tasks, overdue, risks] = await Promise.all([
      this.prisma.db.task.groupBy({
        by: ['projectId', 'status'],
        where: scoped,
        _count: true,
      }),
      this.prisma.db.task.groupBy({
        by: ['projectId'],
        where: { ...scoped, dueDate: { lt: now }, status: { not: 'DONE' } },
        _count: true,
      }),
      this.prisma.db.riskIssue.groupBy({
        by: ['projectId', 'type'],
        where: { ...scoped, status: { in: [...OPEN_RISK_STATUSES] } },
        _count: true,
      }),
    ]);
    const get = (id: string) => {
      let s = out.get(id);
      if (!s) {
        s = { total: 0, done: 0, overdue: 0, risks: 0, issues: 0 };
        out.set(id, s);
      }
      return s;
    };
    for (const g of tasks) {
      const s = get(g.projectId);
      s.total += g._count;
      if (g.status === 'DONE') s.done += g._count;
    }
    for (const g of overdue) get(g.projectId).overdue = g._count;
    for (const g of risks) {
      if (g.type === 'RISK') get(g.projectId).risks = g._count;
      else get(g.projectId).issues = g._count;
    }
    return out;
  }

  private toDto(
    p: ProgramWithManager,
    r: ProgramRollupDto,
    viewer: Viewer,
  ): ProgramDto {
    return {
      id: p.id,
      organizationId: p.organizationId,
      key: p.key,
      name: p.name,
      description: p.description,
      status: p.status,
      priority: p.priority,
      managerId: p.managerId,
      manager: p.manager,
      startDate: p.startDate?.toISOString() ?? null,
      targetEndDate: p.targetEndDate?.toISOString() ?? null,
      createdById: p.createdById,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      rollup: r,
      canManage: canManageProgram(p, viewer),
    };
  }

  async list(organizationId: string, viewer: Viewer): Promise<ProgramDto[]> {
    const programs = await this.prisma.db.program.findMany({
      where: { organizationId },
      include: PROGRAM_INCLUDE,
      orderBy: [{ priority: 'desc' }, { status: 'asc' }, { createdAt: 'desc' }],
    });
    const now = new Date();
    const projects = await this.projectsOf(
      organizationId,
      programs.map((p) => p.id),
      viewer,
    );
    const stats = await this.statsOf(
      organizationId,
      projects.map((p) => p.id),
      now,
    );
    return programs.map((p) =>
      this.toDto(
        p,
        rollup(
          projects.filter((x) => x.programId === p.id),
          stats,
          now,
        ),
        viewer,
      ),
    );
  }

  async findByKeyOrThrow(
    organizationId: string,
    key: string,
  ): Promise<Program> {
    const program = await this.prisma.db.program.findUnique({
      where: { organizationId_key: { organizationId, key } },
    });
    if (!program) throw new NotFoundException('Không tìm thấy chương trình');
    return program;
  }

  async detail(
    organizationId: string,
    programId: string,
    viewer: Viewer,
  ): Promise<ProgramDetailDto> {
    const program = await this.prisma.db.program.findUniqueOrThrow({
      where: { id: programId },
      include: PROGRAM_INCLUDE,
    });
    const now = new Date();
    const projects = await this.projectsOf(organizationId, [programId], viewer);
    const ids = projects.map((p) => p.id);
    const [stats, milestones, overdue] = await Promise.all([
      this.statsOf(organizationId, ids, now),
      ids.length === 0
        ? []
        : this.prisma.db.task.findMany({
            where: {
              organizationId,
              projectId: { in: ids },
              isMilestone: true,
              status: { not: 'DONE' },
            },
            select: { projectId: true, title: true, dueDate: true },
            orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }],
          }),
      ids.length === 0
        ? []
        : this.prisma.db.task.findMany({
            where: {
              organizationId,
              projectId: { in: ids },
              dueDate: { lt: now },
              status: { not: 'DONE' },
            },
            orderBy: { dueDate: 'asc' },
            take: OVERDUE_TAKE,
          }),
    ]);
    const nextMilestone = new Map<
      string,
      { title: string; dueDate: string | null }
    >();
    for (const m of milestones) {
      if (!nextMilestone.has(m.projectId)) {
        nextMilestone.set(m.projectId, {
          title: m.title,
          dueDate: m.dueDate?.toISOString() ?? null,
        });
      }
    }
    const keyOf = new Map(projects.map((p) => [p.id, p.key]));
    const rows: ProgramProjectDto[] = projects.map((p) => {
      const s = stats.get(p.id) ?? {
        total: 0,
        done: 0,
        overdue: 0,
        risks: 0,
        issues: 0,
      };
      return {
        id: p.id,
        key: p.key,
        name: p.name,
        status: p.status,
        priority: p.priority,
        isPrivate: p.isPrivate,
        startDate: p.startDate?.toISOString() ?? null,
        targetEndDate: p.targetEndDate?.toISOString() ?? null,
        totalTasks: s.total,
        doneTasks: s.done,
        completionPercent: percent(s.done, s.total),
        overdueTasks: s.overdue,
        openRisks: s.risks,
        openIssues: s.issues,
        late: isLate(p, now),
        nextMilestone: nextMilestone.get(p.id) ?? null,
      };
    });
    return {
      ...this.toDto(program, rollup(projects, stats, now), viewer),
      projects: rows,
      overdueTasks: overdue.map((t) => ({
        id: t.id,
        humanKey: t.humanKey,
        title: t.title,
        projectKey: keyOf.get(t.projectId) ?? '',
        status: t.status,
        priority: t.priority,
        dueDate: t.dueDate?.toISOString() ?? null,
      })),
    };
  }

  private async assertManager(organizationId: string, userId: string) {
    const member = await this.prisma.db.membership.findFirst({
      where: { organizationId, userId },
      select: { id: true },
    });
    if (!member) {
      throw new BadRequestException(
        'Người quản lý chương trình phải là thành viên của tổ chức',
      );
    }
  }

  /** Every given project must exist in the organization and be visible to the viewer. */
  private async assertProjects(
    organizationId: string,
    projectIds: string[],
    viewer: Viewer,
  ) {
    if (projectIds.length === 0) return;
    const hidden = new Set(
      await hiddenProjectIds(
        this.prisma,
        organizationId,
        viewer.id,
        viewer.role,
      ),
    );
    const found = await this.prisma.db.project.findMany({
      where: { organizationId, id: { in: projectIds } },
      select: { id: true },
    });
    const ok = new Set(found.map((p) => p.id).filter((id) => !hidden.has(id)));
    if (projectIds.some((id) => !ok.has(id))) {
      throw new BadRequestException('Không tìm thấy dự án');
    }
  }

  private checkDates(
    start: Date | null | undefined,
    end: Date | null | undefined,
  ) {
    if (start && end && end < start) {
      throw new BadRequestException(
        'Ngày kết thúc dự kiến phải sau ngày bắt đầu',
      );
    }
  }

  async create(
    organizationId: string,
    viewer: Viewer,
    input: CreateProgramInput,
  ): Promise<Program> {
    const existing = await this.prisma.db.program.findUnique({
      where: { organizationId_key: { organizationId, key: input.key } },
    });
    if (existing) {
      throw new ConflictException(
        'Mã chương trình đã tồn tại trong tổ chức này',
      );
    }
    const start = input.startDate ? new Date(input.startDate) : null;
    const end = input.targetEndDate ? new Date(input.targetEndDate) : null;
    this.checkDates(start, end);
    if (input.managerId)
      await this.assertManager(organizationId, input.managerId);
    const projectIds = [...new Set(input.projectIds ?? [])];
    await this.assertProjects(organizationId, projectIds, viewer);

    return this.prisma.db.$transaction(async (tx) => {
      const program = await tx.program.create({
        data: {
          organizationId,
          key: input.key,
          name: input.name,
          description: input.description,
          managerId: input.managerId ?? null,
          priority: input.priority,
          startDate: start,
          targetEndDate: end,
          createdById: viewer.id,
        },
      });
      if (projectIds.length > 0) {
        await tx.project.updateMany({
          where: { organizationId, id: { in: projectIds } },
          data: { programId: program.id },
        });
      }
      return program;
    });
  }

  async update(
    organizationId: string,
    program: Program,
    input: UpdateProgramInput,
  ): Promise<Program> {
    const toDate = (v: string | null | undefined) =>
      v === undefined ? undefined : v ? new Date(v) : null;
    const start = toDate(input.startDate);
    const end = toDate(input.targetEndDate);
    this.checkDates(
      start === undefined ? program.startDate : start,
      end === undefined ? program.targetEndDate : end,
    );
    if (input.managerId)
      await this.assertManager(organizationId, input.managerId);
    return this.prisma.db.program.update({
      where: { id: program.id },
      data: {
        name: input.name,
        description: input.description,
        status: input.status,
        priority: input.priority,
        managerId: input.managerId,
        startDate: start,
        targetEndDate: end,
      },
    });
  }

  /** Deleting a program keeps its projects: they just no longer belong to any program. */
  async remove(program: Program): Promise<void> {
    await this.prisma.db.program.delete({ where: { id: program.id } });
  }

  async addProject(
    organizationId: string,
    program: Program,
    projectId: string,
    viewer: Viewer,
  ): Promise<void> {
    await this.assertProjects(organizationId, [projectId], viewer);
    await this.prisma.db.project.update({
      where: { id: projectId },
      data: { programId: program.id },
    });
  }

  async removeProject(
    organizationId: string,
    program: Program,
    projectId: string,
    viewer: Viewer,
  ): Promise<void> {
    await this.assertProjects(organizationId, [projectId], viewer);
    const { count } = await this.prisma.db.project.updateMany({
      where: { organizationId, id: projectId, programId: program.id },
      data: { programId: null },
    });
    if (count === 0) {
      throw new BadRequestException('Dự án không thuộc chương trình này');
    }
  }
}
