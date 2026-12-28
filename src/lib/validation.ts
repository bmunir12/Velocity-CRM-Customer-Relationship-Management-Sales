import { z } from 'zod';
import {
  ACTIVITY_TYPES,
  CUSTOM_FIELD_MODULES,
  CUSTOM_FIELD_TYPES,
  EVENT_TYPES,
  LEAD_RATINGS,
  PRIORITIES,
  PRODUCT_STATUSES,
  PRODUCT_TYPES,
  QUOTE_STATUSES,
  RECURRENCES,
  TASK_STATUSES,
} from '@/lib/constants';

// ---------------------------------------------------------------------------
// Primitive helpers
// ---------------------------------------------------------------------------

export const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

export const emailSchema = z
  .string()
  .trim()
  .max(254, 'Email is too long')
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address');

export const idSchema = z.string().trim().min(1, 'Required').max(64);

export const optionalString = (max = 5000) =>
  z.preprocess(emptyToNull, z.string().trim().max(max, `Must be ${max} characters or fewer`).nullable().optional());

export const requiredString = (label: string, max = 255) =>
  z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`).max(max, `${label} must be ${max} characters or fewer`);

export const optionalEmail = z.preprocess(emptyToNull, emailSchema.nullable().optional());

export const optionalNumber = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? null : typeof v === 'string' ? Number(v) : v),
  z.number({ error: 'Enter a valid number' }).finite('Enter a valid number').nullable().optional(),
);

export const requiredNumber = (label: string) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v),
    z.number({ error: `${label} is required` }).finite('Enter a valid number'),
  );

export const optionalDate = z.preprocess(emptyToNull, z.coerce.date({ error: 'Enter a valid date' }).nullable().optional());

export const requiredDate = (label: string) =>
  z.preprocess((v) => (v === '' ? null : v), z.coerce.date({ error: `${label} is required` }));

export const optionalId = z.preprocess(emptyToNull, z.string().trim().max(64).nullable().optional());

export const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a valid hex colour like #7657F6');

export const tagNames = z.array(z.string().trim().min(1).max(40)).max(30).optional();

export const customFieldsInput = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional();

const passwordBase = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password must be at most 128 characters long')
  .regex(/\d/, 'Password must include at least one number');

// ---------------------------------------------------------------------------
// Authentication & account
// ---------------------------------------------------------------------------

export const registerSchema = z.object({
  firstName: requiredString('First name', 80),
  lastName: requiredString('Last name', 80),
  email: emailSchema,
  password: passwordBase,
  organizationName: requiredString('Organization name', 120),
  industry: optionalString(80),
  country: optionalString(80),
  currency: z.string().trim().length(3).optional(),
  timezone: optionalString(64),
  inviteToken: optionalString(200),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(128),
  rememberMe: z.boolean().optional(),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(10, 'Reset token is missing or invalid'),
  password: passwordBase,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: passwordBase,
});

export const verifyEmailSchema = z.object({ token: z.string().min(10, 'Verification token is missing or invalid') });

export const twoFactorVerifySchema = z.object({
  challengeToken: z.string().min(10),
  code: z.string().trim().min(6, 'Enter the 6-digit code').max(20, 'Invalid code'),
  rememberMe: z.boolean().optional(),
});

export const twoFactorEnableSchema = z.object({
  secret: z.string().min(16, 'Setup secret missing — restart two-factor setup'),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app'),
});

export const twoFactorDisableSchema = z.object({
  password: z.string().min(1, 'Password is required'),
  code: z.string().trim().min(6, 'Enter a code from your authenticator app or a recovery code').max(20),
});

export const acceptInvitationSchema = z.object({
  token: z.string().min(10, 'Invitation token is missing'),
  firstName: requiredString('First name', 80),
  lastName: requiredString('Last name', 80),
  password: passwordBase,
});

export const updateProfileSchema = z.object({
  firstName: requiredString('First name', 80),
  lastName: requiredString('Last name', 80),
  email: emailSchema,
  phone: optionalString(40),
  jobTitle: optionalString(120),
  timezone: optionalString(64),
  avatarUrl: optionalString(600_000),
});

export const switchOrganizationSchema = z.object({ organizationId: idSchema });

// ---------------------------------------------------------------------------
// Organization, members, roles, teams, targets
// ---------------------------------------------------------------------------

export const organizationUpdateSchema = z.object({
  name: requiredString('Organization name', 120),
  logoUrl: z.preprocess(emptyToNull, z.string().max(700_000).nullable().optional()),
  email: optionalEmail,
  phone: optionalString(40),
  website: optionalString(200),
  industry: optionalString(80),
  addressLine1: optionalString(200),
  addressLine2: optionalString(200),
  city: optionalString(100),
  state: optionalString(100),
  country: optionalString(100),
  postalCode: optionalString(30),
  currency: z.string().trim().length(3).default('USD'),
  timezone: z.string().trim().min(1).default('UTC'),
  dateFormat: z.string().trim().min(1).max(30).default('MMM d, yyyy'),
  fiscalYearStart: z.coerce.number().int().min(1).max(12).default(1),
  scoringWarmThreshold: z.coerce.number().int().min(0).max(10000).optional(),
  scoringHotThreshold: z.coerce.number().int().min(0).max(10000).optional(),
});

export const securitySettingsSchema = z.object({
  sessionDurationHours: z.coerce.number().int().min(1).max(720),
  passwordMinLength: z.coerce.number().int().min(8).max(64),
  passwordRequireNumber: z.boolean(),
  passwordRequireMixedCase: z.boolean(),
  maxLoginAttempts: z.coerce.number().int().min(3).max(20),
  lockoutMinutes: z.coerce.number().int().min(1).max(240),
});

export const invitationCreateSchema = z.object({
  email: emailSchema,
  roleId: idSchema,
  title: optionalString(120),
});

export const memberUpdateSchema = z.object({
  roleId: idSchema.optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  title: optionalString(120),
});

export const roleSchema = z.object({
  name: requiredString('Role name', 60),
  description: optionalString(300),
  permissions: z.array(z.string().min(1)).min(1, 'Select at least one permission'),
});

export const teamSchema = z.object({
  name: requiredString('Team name', 80),
  description: optionalString(300),
  managerId: optionalId,
  memberIds: z.array(idSchema).optional(),
});

export const targetSchema = z.object({
  userId: optionalId,
  teamId: optionalId,
  period: z.string().regex(/^\d{4}-\d{2}$/, 'Period must look like 2026-03'),
  amount: requiredNumber('Target amount').refine((v) => v >= 0, 'Target must be zero or more'),
});

export const lookupSchema = z.object({
  type: requiredString('Type', 40),
  name: requiredString('Name', 80),
  color: z.preprocess(emptyToNull, hexColor.nullable().optional()),
  position: z.coerce.number().int().min(0).max(999).optional(),
});

export const tagSchema = z.object({
  name: requiredString('Tag name', 40),
  color: hexColor.optional(),
});

export const customFieldSchema = z.object({
  module: z.enum(CUSTOM_FIELD_MODULES),
  name: z
    .string()
    .trim()
    .min(1, 'Field key is required')
    .max(50)
    .regex(/^[a-z][a-z0-9_]*$/, 'Use lowercase letters, numbers and underscores (start with a letter)'),
  label: requiredString('Label', 80),
  fieldType: z.enum(CUSTOM_FIELD_TYPES),
  options: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  isRequired: z.boolean().optional(),
  defaultValue: optionalString(500),
  position: z.coerce.number().int().min(0).max(999).optional(),
  isVisible: z.boolean().optional(),
});

export const scoringRuleSchema = z.object({
  name: requiredString('Rule name', 100),
  field: requiredString('Field', 40),
  operator: z.enum(['equals', 'not_equals', 'contains', 'greater_than', 'less_than', 'is_empty', 'not_empty']),
  value: optionalString(120),
  points: z.coerce.number().int().min(-500).max(500),
  isActive: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// CRM records
// ---------------------------------------------------------------------------

export const leadSchema = z.object({
  firstName: requiredString('First name', 80),
  lastName: requiredString('Last name', 80),
  email: optionalEmail,
  phone: optionalString(40),
  mobile: optionalString(40),
  companyName: optionalString(150),
  jobTitle: optionalString(120),
  website: optionalString(200),
  address: optionalString(250),
  city: optionalString(100),
  state: optionalString(100),
  country: optionalString(100),
  industry: optionalString(80),
  source: optionalString(80),
  status: optionalString(40),
  rating: z.enum(LEAD_RATINGS).optional(),
  ownerId: optionalId,
  teamId: optionalId,
  estimatedBudget: optionalNumber,
  expectedPurchaseDate: optionalDate,
  description: optionalString(5000),
  tags: tagNames,
  customFields: customFieldsInput,
});

export const leadUpdateSchema = leadSchema.partial();

export const contactSchema = z.object({
  firstName: requiredString('First name', 80),
  lastName: requiredString('Last name', 80),
  email: optionalEmail,
  secondaryEmail: optionalEmail,
  phone: optionalString(40),
  mobile: optionalString(40),
  jobTitle: optionalString(120),
  department: optionalString(120),
  companyId: optionalId,
  ownerId: optionalId,
  address: optionalString(250),
  city: optionalString(100),
  state: optionalString(100),
  country: optionalString(100),
  linkedin: optionalString(200),
  website: optionalString(200),
  description: optionalString(5000),
  tags: tagNames,
  customFields: customFieldsInput,
});

export const contactUpdateSchema = contactSchema.partial();

export const companySchema = z.object({
  name: requiredString('Company name', 150),
  website: optionalString(200),
  industry: optionalString(80),
  size: optionalString(40),
  annualRevenue: optionalNumber,
  phone: optionalString(40),
  email: optionalEmail,
  address: optionalString(250),
  city: optionalString(100),
  state: optionalString(100),
  country: optionalString(100),
  taxNumber: optionalString(60),
  ownerId: optionalId,
  description: optionalString(5000),
  tags: tagNames,
  customFields: customFieldsInput,
});

export const companyUpdateSchema = companySchema.partial();

export const pipelineStageInputSchema = z.object({
  id: idSchema.optional(),
  name: requiredString('Stage name', 60),
  color: hexColor,
  probability: z.coerce.number().int().min(0).max(100),
  isWon: z.boolean().optional(),
  isLost: z.boolean().optional(),
});

export const pipelineSchema = z.object({
  name: requiredString('Pipeline name', 80),
  description: optionalString(300),
  isDefault: z.boolean().optional(),
  stages: z.array(pipelineStageInputSchema).min(2, 'A pipeline needs at least two stages').max(20).optional(),
});

export const pipelineUpdateSchema = z.object({
  name: requiredString('Pipeline name', 80).optional(),
  description: optionalString(300),
  isDefault: z.boolean().optional(),
  stages: z.array(pipelineStageInputSchema).min(2, 'A pipeline needs at least two stages').max(20).optional(),
});

export const dealProductInputSchema = z.object({
  productId: idSchema,
  quantity: z.coerce.number().positive('Quantity must be greater than zero'),
  unitPrice: z.coerce.number().min(0),
  discountPercent: z.coerce.number().min(0).max(100).optional(),
  taxRate: z.coerce.number().min(0).max(100).optional(),
});

export const dealSchema = z.object({
  name: requiredString('Deal name', 150),
  leadId: optionalId,
  contactId: optionalId,
  companyId: optionalId,
  ownerId: optionalId,
  pipelineId: optionalId,
  stageId: optionalId,
  value: z.coerce.number().min(0, 'Value cannot be negative').default(0),
  currency: z.string().trim().length(3).optional(),
  probability: z.coerce.number().int().min(0).max(100).optional(),
  expectedCloseDate: optionalDate,
  source: optionalString(80),
  type: optionalString(80),
  priority: z.enum(PRIORITIES).optional(),
  description: optionalString(5000),
  tags: tagNames,
  customFields: customFieldsInput,
  products: z.array(dealProductInputSchema).optional(),
});

export const dealUpdateSchema = dealSchema.partial();

export const stageChangeSchema = z.object({
  stageId: idSchema,
  note: optionalString(500),
  lostReason: optionalString(300),
  value: optionalNumber,
});

export const activitySchema = z.object({
  type: z.enum(ACTIVITY_TYPES),
  title: requiredString('Title', 150),
  description: optionalString(5000),
  leadId: optionalId,
  contactId: optionalId,
  companyId: optionalId,
  dealId: optionalId,
  assignedToId: optionalId,
  startAt: optionalDate,
  dueAt: optionalDate,
  priority: z.enum(PRIORITIES).optional(),
  status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  reminderAt: optionalDate,
  outcome: optionalString(2000),
  durationMinutes: z.preprocess((v) => (v === '' || v === null || v === undefined ? null : Number(v)), z.number().int().min(0).max(1440).nullable().optional()),
  direction: z.preprocess(emptyToNull, z.enum(['INBOUND', 'OUTBOUND']).nullable().optional()),
  callResult: optionalString(80),
});

export const activityUpdateSchema = activitySchema.partial();

export const taskSchema = z.object({
  title: requiredString('Title', 150),
  description: optionalString(5000),
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  dueDate: optionalDate,
  reminderAt: optionalDate,
  assignedToId: optionalId,
  leadId: optionalId,
  contactId: optionalId,
  companyId: optionalId,
  dealId: optionalId,
  recurrence: z.enum(RECURRENCES).optional(),
  recurrenceUntil: optionalDate,
});

export const taskUpdateSchema = taskSchema.partial();

export const eventAttendeeSchema = z.object({
  userId: optionalId,
  name: optionalString(120),
  email: optionalString(120),
});

export const eventSchema = z.object({
  title: requiredString('Title', 150),
  description: optionalString(5000),
  type: z.enum(EVENT_TYPES).optional(),
  startAt: requiredDate('Start time'),
  endAt: requiredDate('End time'),
  allDay: z.boolean().optional(),
  location: optionalString(200),
  meetingUrl: optionalString(300),
  recurrence: z.enum(RECURRENCES).optional(),
  recurrenceUntil: optionalDate,
  notes: optionalString(5000),
  outcome: optionalString(2000),
  leadId: optionalId,
  contactId: optionalId,
  companyId: optionalId,
  dealId: optionalId,
  attendees: z.array(eventAttendeeSchema).max(50).optional(),
});

export const eventUpdateSchema = eventSchema.partial();

export const noteSchema = z.object({
  body: requiredString('Note', 5000),
  leadId: optionalId,
  contactId: optionalId,
  companyId: optionalId,
  dealId: optionalId,
  taskId: optionalId,
});

export const noteUpdateSchema = z.object({ body: requiredString('Note', 5000) });

// ---------------------------------------------------------------------------
// Products, quotes, communication
// ---------------------------------------------------------------------------

export const productSchema = z.object({
  name: requiredString('Product name', 150),
  sku: requiredString('SKU', 60),
  description: optionalString(3000),
  category: optionalString(80),
  type: z.enum(PRODUCT_TYPES).optional(),
  unitPrice: z.coerce.number().min(0, 'Unit price cannot be negative').default(0),
  costPrice: z.coerce.number().min(0, 'Cost price cannot be negative').default(0),
  currency: z.string().trim().length(3).optional(),
  taxRate: z.coerce.number().min(0).max(100).optional(),
  status: z.enum(PRODUCT_STATUSES).optional(),
  imageUrl: optionalString(600_000),
});

export const productUpdateSchema = productSchema.partial();

export const quoteItemSchema = z.object({
  productId: optionalId,
  name: requiredString('Item name', 150),
  description: optionalString(500),
  quantity: z.coerce.number().positive('Quantity must be greater than zero'),
  unitPrice: z.coerce.number().min(0, 'Unit price cannot be negative'),
  discountPercent: z.coerce.number().min(0).max(100).optional(),
  taxRate: z.coerce.number().min(0).max(100).optional(),
});

export const quoteSchema = z.object({
  title: requiredString('Quote title', 150),
  dealId: optionalId,
  contactId: optionalId,
  companyId: optionalId,
  currency: z.string().trim().length(3).optional(),
  issueDate: optionalDate,
  validUntil: optionalDate,
  terms: optionalString(5000),
  notes: optionalString(5000),
  items: z.array(quoteItemSchema).min(1, 'Add at least one line item'),
});

export const quoteUpdateSchema = quoteSchema.partial();

export const quoteStatusSchema = z.object({ status: z.enum(QUOTE_STATUSES) });

export const emailSendSchema = z.object({
  to: emailSchema,
  cc: optionalString(500),
  bcc: optionalString(500),
  subject: requiredString('Subject', 250),
  bodyHtml: requiredString('Message', 50_000),
  leadId: optionalId,
  contactId: optionalId,
  companyId: optionalId,
  dealId: optionalId,
  quoteId: optionalId,
});

export const emailTemplateSchema = z.object({
  name: requiredString('Template name', 100),
  subject: requiredString('Subject', 250),
  body: requiredString('Body', 20_000),
  category: optionalString(60),
});

export const emailSignatureSchema = z.object({
  name: requiredString('Signature name', 100),
  body: requiredString('Signature', 2000),
  isDefault: z.boolean().optional(),
});

export const smtpConfigSchema = z.object({
  host: requiredString('SMTP host', 200),
  port: z.coerce.number().int().min(1).max(65535).default(587),
  secure: z.boolean().optional(),
  username: requiredString('Username', 200),
  password: optionalString(500),
  fromName: requiredString('Sender name', 120),
  fromEmail: emailSchema,
  isEnabled: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Automation
// ---------------------------------------------------------------------------

export const automationConditionRuleSchema = z.object({
  field: requiredString('Field', 60),
  operator: z.enum(['equals', 'not_equals', 'contains', 'is_empty', 'not_empty', 'greater_than', 'less_than', 'date_before', 'date_after']),
  value: z.preprocess((v) => (v === null || v === undefined ? '' : typeof v === 'number' ? String(v) : v), z.string().max(500)),
});

export const automationConditionsSchema = z.object({
  logic: z.enum(['AND', 'OR']).default('AND'),
  rules: z.array(automationConditionRuleSchema).max(20).default([]),
});

export const automationActionSchema = z.object({
  type: z.enum([
    'assign_lead',
    'assign_deal',
    'change_status',
    'change_stage',
    'create_task',
    'create_activity',
    'create_followup',
    'send_email',
    'send_notification',
    'notify_manager',
    'add_tag',
    'update_field',
  ]),
  userId: optionalId,
  status: optionalString(60),
  stageId: optionalId,
  title: optionalString(150),
  description: optionalString(500),
  dueInDays: z.preprocess((v) => (v === '' || v === null || v === undefined ? undefined : Number(v)), z.number().int().min(0).max(365).optional()),
  priority: optionalString(20),
  activityType: optionalString(20),
  templateId: optionalId,
  subject: optionalString(250),
  body: optionalString(5000),
  to: optionalString(200),
  message: optionalString(1000),
  tag: optionalString(40),
  field: optionalString(60),
  value: optionalString(200),
  recipient: optionalString(40),
});

export const automationSchema = z.object({
  name: requiredString('Automation name', 120),
  description: optionalString(400),
  triggerType: z.string().min(1, 'Select a trigger'),
  conditions: automationConditionsSchema.optional(),
  actions: z.array(automationActionSchema).min(1, 'Add at least one action').max(10),
  isActive: z.boolean().optional(),
});

export const automationUpdateSchema = automationSchema.partial();

// ---------------------------------------------------------------------------
// Preferences, saved reports, import, bulk
// ---------------------------------------------------------------------------

export const preferenceUpdateSchema = z.object({
  theme: z.enum(['LIGHT', 'DARK', 'SYSTEM']).optional(),
  sidebarCollapsed: z.boolean().optional(),
  accent: z.enum(['violet', 'indigo', 'cyan', 'emerald', 'amber', 'rose']).optional(),
  density: z.enum(['comfortable', 'compact']).optional(),
  dashboardWidgets: z.array(z.string()).optional(),
  notificationPrefs: z.record(z.string(), z.object({ inApp: z.boolean(), email: z.boolean() })).optional(),
  recentSearches: z.array(z.string().max(120)).max(10).optional(),
});

export const savedReportSchema = z.object({
  name: requiredString('Report name', 100),
  reportType: z.enum(['sales', 'leads', 'activities', 'customers']),
  filters: z.record(z.string(), z.string()).optional(),
});

export const bulkActionSchema = z.object({
  ids: z.array(idSchema).min(1, 'Select at least one record').max(500),
  action: z.enum(['delete', 'restore', 'assign', 'update', 'add_tag']),
  ownerId: optionalId,
  tag: optionalString(40),
  fields: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).optional(),
});

export const mergeSchema = z.object({
  primaryId: idSchema,
  duplicateIds: z.array(idSchema).min(1, 'Select at least one duplicate').max(10),
});

export const convertLeadSchema = z.object({
  createDeal: z.boolean().optional(),
  dealName: optionalString(150),
  dealValue: optionalNumber,
  dealPipelineId: optionalId,
  dealStageId: optionalId,
  expectedCloseDate: optionalDate,
  contactId: optionalId,
  companyId: optionalId,
  contact: z
    .object({
      firstName: optionalString(80),
      lastName: optionalString(80),
      email: optionalEmail,
      phone: optionalString(40),
      jobTitle: optionalString(120),
    })
    .optional(),
  company: z
    .object({
      name: optionalString(150),
      website: optionalString(200),
      industry: optionalString(80),
      phone: optionalString(40),
    })
    .optional(),
});

export const importRequestSchema = z.object({
  module: z.enum(['leads', 'contacts', 'companies', 'deals', 'products']),
  mode: z.enum(['validate', 'commit']),
  rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))).max(5000),
  mapping: z.record(z.string(), z.string()).optional(),
  duplicateStrategy: z.enum(['skip', 'import']).optional(),
});

export const reportQuerySchema = z.object({
  from: optionalString(40),
  to: optionalString(40),
  userId: optionalString(64),
  teamId: optionalString(64),
  pipelineId: optionalString(64),
  format: z.enum(['json', 'csv', 'xlsx', 'pdf']).optional(),
});
