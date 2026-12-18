import { z } from 'zod';
import { PROJECT_STATUSES, TASK_PRIORITIES, TASK_STATUSES } from '../common/enums';
import { projectKeySchema } from '../projects/schemas';

/** Same shape as a project code ("CDS", "ERP2"), in its own namespace. */
export const programKeySchema = projectKeySchema;

const dateOrNull = z.string().datetime().nullable();

export const createProgramSchema = z.object({
  key: programKeySchema,
  name: z.string().min(1).max(160),
  description: z.string().max(2000).optional(),
  managerId: z.string().min(1).optional(),
  startDate: z.string().datetime().optional(),
  targetEndDate: z.string().datetime().optional(),
  /** Lists put higher priorities first. Defaults to MEDIUM. */
  priority: z.enum(TASK_PRIORITIES).optional(),
  /** Existing projects to put in the program straight away. */
  projectIds: z.array(z.string().min(1)).max(200).optional(),
});
export type CreateProgramInput = z.infer<typeof createProgramSchema>;

export const updateProgramSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  description: z.string().max(2000).nullable().optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  managerId: z.string().min(1).nullable().optional(),
  startDate: dateOrNull.optional(),
  targetEndDate: dateOrNull.optional(),
});
export type UpdateProgramInput = z.infer<typeof updateProgramSchema>;

export const addProgramProjectSchema = z.object({ projectId: z.string().min(1) });
export type AddProgramProjectInput = z.infer<typeof addProgramProjectSchema>;

/** Progress of a set of projects, added up. Only the projects the viewer may see are counted. */
export const programRollupSchema = z.object({
  projectCount: z.number(),
  /** Projects by status. */
  projectCounts: z.object(
    Object.fromEntries(PROJECT_STATUSES.map((s) => [s, z.number()])) as Record<
      (typeof PROJECT_STATUSES)[number],
      z.ZodNumber
    >,
  ),
  totalTasks: z.number(),
  doneTasks: z.number(),
  completionPercent: z.number(),
  overdueTasks: z.number(),
  openRisks: z.number(),
  openIssues: z.number(),
  /** Projects past their target end date and not completed. */
  lateProjects: z.number(),
  /** Earliest project start / latest project target end, when the projects have them. */
  earliestStart: z.string().nullable(),
  latestEnd: z.string().nullable(),
});
export type ProgramRollupDto = z.infer<typeof programRollupSchema>;

export const programSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  key: programKeySchema,
  name: z.string(),
  description: z.string().nullable(),
  status: z.enum(PROJECT_STATUSES),
  priority: z.enum(TASK_PRIORITIES),
  managerId: z.string().nullable(),
  manager: z.object({ id: z.string(), fullName: z.string(), mascotCharacter: z.string() }).nullable(),
  startDate: z.string().nullable(),
  targetEndDate: z.string().nullable(),
  createdById: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  rollup: programRollupSchema,
  /** Whether the viewer may edit the program and choose its projects. */
  canManage: z.boolean(),
});
export type ProgramDto = z.infer<typeof programSchema>;

export const programProjectSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  status: z.enum(PROJECT_STATUSES),
  priority: z.enum(TASK_PRIORITIES),
  isPrivate: z.boolean(),
  startDate: z.string().nullable(),
  targetEndDate: z.string().nullable(),
  totalTasks: z.number(),
  doneTasks: z.number(),
  completionPercent: z.number(),
  overdueTasks: z.number(),
  openRisks: z.number(),
  openIssues: z.number(),
  late: z.boolean(),
  /** The next milestone not yet done. */
  nextMilestone: z.object({ title: z.string(), dueDate: z.string().nullable() }).nullable(),
});
export type ProgramProjectDto = z.infer<typeof programProjectSchema>;

export const programDetailSchema = programSchema.extend({
  projects: z.array(programProjectSchema),
  /** The most overdue open tasks across the program. */
  overdueTasks: z.array(
    z.object({
      id: z.string(),
      humanKey: z.string(),
      title: z.string(),
      projectKey: z.string(),
      status: z.enum(TASK_STATUSES),
      priority: z.enum(TASK_PRIORITIES),
      dueDate: z.string().nullable(),
    }),
  ),
});
export type ProgramDetailDto = z.infer<typeof programDetailSchema>;
