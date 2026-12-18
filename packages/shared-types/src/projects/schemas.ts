import { z } from 'zod';
import { LOCALES, ORG_ROLES, PROJECT_STATUSES, TASK_PRIORITIES } from '../common/enums';
import { ESTIMATION_UNITS } from '../sprints/schemas';
import { templateIdSchema } from '../templates/catalog';

export const projectKeySchema = z
  .string()
  .min(2)
  .max(10)
  .regex(/^[A-Z][A-Z0-9]*$/, 'Mã dự án chỉ gồm chữ hoa và số, bắt đầu bằng chữ cái');

export const createProjectSchema = z.object({
  key: projectKeySchema,
  name: z.string().min(1).max(160),
  description: z.string().max(2000).optional(),
  startDate: z.string().datetime().optional(),
  targetEndDate: z.string().datetime().optional(),
  /** Start from a ready-made scope + WBS + milestones + risks instead of an empty project. */
  templateId: templateIdSchema.optional(),
  /** Language of the template's texts (defaults to Vietnamese). */
  locale: z.enum(LOCALES).optional(),
  /** Only owners/admins and explicit project members can see a private project. */
  isPrivate: z.boolean().optional(),
  /** Put the new project in this program. */
  programId: z.string().min(1).optional(),
  /** Lists put higher priorities first. Defaults to MEDIUM. */
  priority: z.enum(TASK_PRIORITIES).optional(),
});
export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  description: z.string().max(2000).nullable().optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  startDate: z.string().datetime().nullable().optional(),
  targetEndDate: z.string().datetime().nullable().optional(),
  sprintsEnabled: z.boolean().optional(),
  isPrivate: z.boolean().optional(),
  estimationUnit: z.enum(ESTIMATION_UNITS).optional(),
  /** Move the project into a program, or out of it (null). */
  programId: z.string().min(1).nullable().optional(),
});
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

export const projectSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  key: projectKeySchema,
  name: z.string(),
  description: z.string().nullable(),
  status: z.enum(PROJECT_STATUSES),
  priority: z.enum(TASK_PRIORITIES),
  startDate: z.string().nullable(),
  targetEndDate: z.string().nullable(),
  sprintsEnabled: z.boolean(),
  isPrivate: z.boolean(),
  estimationUnit: z.enum(ESTIMATION_UNITS),
  productId: z.string().nullable(),
  programId: z.string().nullable(),
  createdById: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProjectDto = z.infer<typeof projectSchema>;

export const projectMemberSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  projectId: z.string(),
  userId: z.string(),
  role: z.enum(ORG_ROLES),
  user: z
    .object({
      id: z.string(),
      email: z.string().email(),
      fullName: z.string(),
      avatarUrl: z.string().url().nullable(),
    })
    .optional(),
  createdAt: z.string(),
});
export type ProjectMemberDto = z.infer<typeof projectMemberSchema>;

export const addProjectMemberSchema = z.object({
  userId: z.string().min(1),
  role: z.enum(ORG_ROLES),
});
export type AddProjectMemberInput = z.infer<typeof addProjectMemberSchema>;

export const updateProjectMemberRoleSchema = z.object({
  role: z.enum(ORG_ROLES),
});
export type UpdateProjectMemberRoleInput = z.infer<typeof updateProjectMemberRoleSchema>;
