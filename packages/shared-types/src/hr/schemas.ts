import { z } from 'zod';
import { CONTRACT_TYPES, EMPLOYMENT_STATUSES, GENDERS } from '../common/enums';

/** A calendar day, `YYYY-MM-DD` (no time, no timezone). */
export const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Ngày không hợp lệ');

/** Optional text in a create body: empty string means "not set". */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === '' ? undefined : v));

/** Text in an update body: empty string or null clears it, undefined leaves it alone. */
const clearableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v === '' ? null : v));

const clearableId = z
  .string()
  .nullable()
  .optional()
  .transform((v) => (v === '' ? null : v));

const clearableDate = z
  .union([calendarDateSchema, z.literal('')])
  .nullable()
  .optional()
  .transform((v) => (v === '' ? null : v));

/* ------------------------------------------------------------------ Departments */

export const createDepartmentSchema = z.object({
  name: z.string().trim().min(1).max(160),
  code: optionalText(20),
  description: optionalText(2000),
  parentId: z
    .string()
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  headId: z
    .string()
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
});
export type CreateDepartmentInput = z.input<typeof createDepartmentSchema>;

export const updateDepartmentSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  code: clearableText(20),
  description: clearableText(2000),
  parentId: clearableId,
  headId: clearableId,
  orderIndex: z.number().finite().optional(),
});
export type UpdateDepartmentInput = z.input<typeof updateDepartmentSchema>;

export const departmentSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  name: z.string(),
  code: z.string().nullable(),
  description: z.string().nullable(),
  parentId: z.string().nullable(),
  headId: z.string().nullable(),
  orderIndex: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DepartmentDto = z.infer<typeof departmentSchema>;

/* ------------------------------------------------------------------ Employees (work information) */

/** Most secondary positions one person can hold. */
export const MAX_SECONDARY_POSITIONS = 10;

/** A secondary (concurrent) position: another department, its own job title and, optionally, a manager there. */
export const employeePositionInputSchema = z.object({
  departmentId: z.string().min(1, 'Chọn phòng ban cho vị trí kiêm nhiệm'),
  jobTitle: optionalText(160),
  managerId: z
    .string()
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
});
export type EmployeePositionInput = z.input<typeof employeePositionInputSchema>;

/** The whole list of secondary positions; sending it replaces what was there. */
const positionsInput = z
  .array(employeePositionInputSchema)
  .max(MAX_SECONDARY_POSITIONS, `Tối đa ${MAX_SECONDARY_POSITIONS} vị trí kiêm nhiệm`)
  .refine(
    (list) => new Set(list.map((p) => p.departmentId)).size === list.length,
    'Mỗi phòng ban chỉ chọn một lần cho vị trí kiêm nhiệm',
  );

export const employeePositionSchema = z.object({
  id: z.string(),
  departmentId: z.string(),
  jobTitle: z.string().nullable(),
  managerId: z.string().nullable(),
});
export type EmployeePositionDto = z.infer<typeof employeePositionSchema>;

export const createEmployeeSchema = z.object({
  fullName: z.string().trim().min(1).max(160),
  userId: z
    .string()
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  employeeCode: optionalText(40),
  jobTitle: optionalText(160),
  departmentId: z
    .string()
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  managerId: z
    .string()
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  workEmail: z
    .union([z.string().trim().email().max(254), z.literal('')])
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  workPhone: optionalText(40),
  startDate: z
    .union([calendarDateSchema, z.literal('')])
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  endDate: z
    .union([calendarDateSchema, z.literal('')])
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  contractType: z.enum(CONTRACT_TYPES).optional(),
  status: z.enum(EMPLOYMENT_STATUSES).optional(),
  positions: positionsInput.optional(),
});
export type CreateEmployeeInput = z.input<typeof createEmployeeSchema>;

export const updateEmployeeSchema = z.object({
  fullName: z.string().trim().min(1).max(160).optional(),
  userId: clearableId,
  employeeCode: clearableText(40),
  jobTitle: clearableText(160),
  departmentId: clearableId,
  managerId: clearableId,
  workEmail: z
    .union([z.string().trim().email().max(254), z.literal('')])
    .nullable()
    .optional()
    .transform((v) => (v === '' ? null : v)),
  workPhone: clearableText(40),
  startDate: clearableDate,
  endDate: clearableDate,
  contractType: z.enum(CONTRACT_TYPES).nullable().optional(),
  status: z.enum(EMPLOYMENT_STATUSES).optional(),
  positions: positionsInput.optional(),
});
export type UpdateEmployeeInput = z.input<typeof updateEmployeeSchema>;

export const employeeSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  userId: z.string().nullable(),
  employeeCode: z.string().nullable(),
  fullName: z.string(),
  jobTitle: z.string().nullable(),
  departmentId: z.string().nullable(),
  managerId: z.string().nullable(),
  workEmail: z.string().nullable(),
  workPhone: z.string().nullable(),
  startDate: z.string().nullable(), // YYYY-MM-DD
  endDate: z.string().nullable(),
  contractType: z.enum(CONTRACT_TYPES).nullable(),
  status: z.enum(EMPLOYMENT_STATUSES),
  /** Secondary positions, in the order they were entered. */
  positions: z.array(employeePositionSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EmployeeDto = z.infer<typeof employeeSchema>;

/** Result of creating records for every organization member who has none yet. */
export const syncMembersResultSchema = z.object({ created: z.number().int() });
export type SyncMembersResultDto = z.infer<typeof syncMembersResultSchema>;

/* ------------------------------------------------------------------ Personal & identity information */

export const upsertEmployeePersonalSchema = z.object({
  dateOfBirth: clearableDate,
  gender: z.enum(GENDERS).nullable().optional(),
  address: clearableText(500),
  personalPhone: clearableText(40),
  personalEmail: z
    .union([z.string().trim().email().max(254), z.literal('')])
    .nullable()
    .optional()
    .transform((v) => (v === '' ? null : v)),
  emergencyContactName: clearableText(160),
  emergencyContactRelation: clearableText(80),
  emergencyContactPhone: clearableText(40),
  idNumber: clearableText(40),
  idIssueDate: clearableDate,
  idIssuePlace: clearableText(200),
  taxCode: clearableText(40),
  socialInsuranceNumber: clearableText(40),
  bankAccountNumber: clearableText(40),
  bankName: clearableText(160),
});
export type UpsertEmployeePersonalInput = z.input<typeof upsertEmployeePersonalSchema>;

/** The identity numbers that are encrypted at rest. */
export const EMPLOYEE_ENCRYPTED_FIELDS = [
  'idNumber',
  'taxCode',
  'socialInsuranceNumber',
  'bankAccountNumber',
] as const;

export const employeePersonalSchema = z.object({
  employeeId: z.string(),
  dateOfBirth: z.string().nullable(),
  gender: z.enum(GENDERS).nullable(),
  address: z.string().nullable(),
  personalPhone: z.string().nullable(),
  personalEmail: z.string().nullable(),
  emergencyContactName: z.string().nullable(),
  emergencyContactRelation: z.string().nullable(),
  emergencyContactPhone: z.string().nullable(),
  idNumber: z.string().nullable(),
  idIssueDate: z.string().nullable(),
  idIssuePlace: z.string().nullable(),
  taxCode: z.string().nullable(),
  socialInsuranceNumber: z.string().nullable(),
  bankAccountNumber: z.string().nullable(),
  bankName: z.string().nullable(),
  /** False when the server has no PII_ENCRYPTION_KEY: identity numbers can then be neither read nor saved. */
  identityAvailable: z.boolean(),
  updatedAt: z.string().nullable(),
});
export type EmployeePersonalDto = z.infer<typeof employeePersonalSchema>;

/* Parsed (post-transform) bodies, as the API receives them. */
export type CreateDepartmentData = z.output<typeof createDepartmentSchema>;
export type UpdateDepartmentData = z.output<typeof updateDepartmentSchema>;
export type CreateEmployeeData = z.output<typeof createEmployeeSchema>;
export type UpdateEmployeeData = z.output<typeof updateEmployeeSchema>;
export type UpsertEmployeePersonalData = z.output<typeof upsertEmployeePersonalSchema>;
export type EmployeePositionData = z.output<typeof employeePositionInputSchema>;
