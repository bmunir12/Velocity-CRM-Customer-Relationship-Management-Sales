/**
 * Shared constants for Velocity CRM — safe to import from client and server.
 */

export const APP_NAME = 'Velocity CRM';
export const APP_TAGLINE = 'Customer Relationship Management & Sales';

export const CURRENCIES = [
  { code: 'USD', label: 'US Dollar (USD)', symbol: '$' },
  { code: 'EUR', label: 'Euro (EUR)', symbol: '€' },
  { code: 'GBP', label: 'British Pound (GBP)', symbol: '£' },
  { code: 'PKR', label: 'Pakistani Rupee (PKR)', symbol: 'Rs' },
  { code: 'INR', label: 'Indian Rupee (INR)', symbol: '₹' },
  { code: 'AED', label: 'UAE Dirham (AED)', symbol: 'AED' },
  { code: 'SAR', label: 'Saudi Riyal (SAR)', symbol: 'SAR' },
  { code: 'CAD', label: 'Canadian Dollar (CAD)', symbol: 'C$' },
  { code: 'AUD', label: 'Australian Dollar (AUD)', symbol: 'A$' },
  { code: 'SGD', label: 'Singapore Dollar (SGD)', symbol: 'S$' },
  { code: 'JPY', label: 'Japanese Yen (JPY)', symbol: '¥' },
  { code: 'ZAR', label: 'South African Rand (ZAR)', symbol: 'R' },
];

export const DATE_FORMATS = [
  { value: 'MMM d, yyyy', label: 'Mar 15, 2026' },
  { value: 'dd/MM/yyyy', label: '15/03/2026' },
  { value: 'MM/dd/yyyy', label: '03/15/2026' },
  { value: 'yyyy-MM-dd', label: '2026-03-15' },
  { value: 'd MMM yyyy', label: '15 Mar 2026' },
];

export const TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Amsterdam',
  'Europe/Madrid',
  'Africa/Lagos',
  'Africa/Johannesburg',
  'Asia/Dubai',
  'Asia/Karachi',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Pacific/Auckland',
];

// ---------------------------------------------------------------------------
// Sales pipeline
// ---------------------------------------------------------------------------

export const STAGE_COLORS = {
  new_lead: '#64748B',
  contacted: '#0EA5E9',
  qualified: '#7657F6',
  meeting_scheduled: '#8B5CF6',
  proposal_sent: '#A78BFA',
  negotiation: '#F59E0B',
  won: '#16A36A',
  lost: '#EF4444',
} as const;

export const DEFAULT_PIPELINE_STAGES = [
  { name: 'New Lead', color: STAGE_COLORS.new_lead, probability: 10, isWon: false, isLost: false },
  { name: 'Contacted', color: STAGE_COLORS.contacted, probability: 20, isWon: false, isLost: false },
  { name: 'Qualified', color: STAGE_COLORS.qualified, probability: 40, isWon: false, isLost: false },
  { name: 'Meeting Scheduled', color: STAGE_COLORS.meeting_scheduled, probability: 55, isWon: false, isLost: false },
  { name: 'Proposal Sent', color: STAGE_COLORS.proposal_sent, probability: 70, isWon: false, isLost: false },
  { name: 'Negotiation', color: STAGE_COLORS.negotiation, probability: 85, isWon: false, isLost: false },
  { name: 'Won', color: STAGE_COLORS.won, probability: 100, isWon: true, isLost: false },
  { name: 'Lost', color: STAGE_COLORS.lost, probability: 0, isWon: false, isLost: true },
] as const;

export const DEFAULT_PIPELINE_STAGE_NAMES = DEFAULT_PIPELINE_STAGES.map((s) => s.name);

// ---------------------------------------------------------------------------
// CRM option lists
// ---------------------------------------------------------------------------

export const LEAD_STATUSES = ['New', 'Contacted', 'Working', 'Qualified', 'Unqualified', 'Converted', 'Lost'] as const;
export const LEAD_RATINGS = ['COLD', 'WARM', 'HOT'] as const;
export const LEAD_RATING_LABELS: Record<string, string> = { COLD: 'Cold', WARM: 'Warm', HOT: 'Hot' };
export const LEAD_SOURCES = [
  'Website',
  'Referral',
  'Social Media',
  'Email Campaign',
  'Cold Call',
  'Trade Show',
  'Partner',
  'Advertisement',
  'Webinar',
  'Other',
];
export const INDUSTRIES = [
  'Technology',
  'Software & SaaS',
  'Financial Services',
  'Healthcare',
  'Manufacturing',
  'Retail & E-commerce',
  'Education',
  'Real Estate',
  'Professional Services',
  'Telecommunications',
  'Logistics',
  'Hospitality',
  'Media & Entertainment',
  'Energy',
  'Other',
];
export const COMPANY_SIZES = ['1-10', '11-50', '51-200', '201-500', '501-1000', '1001-5000', '5000+'];
export const DEAL_TYPES = ['New Business', 'Existing Business', 'Renewal', 'Upsell', 'Cross-sell'];
export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export const PRIORITY_LABELS: Record<string, string> = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', URGENT: 'Urgent' };

export const ACTIVITY_TYPES = ['CALL', 'MEETING', 'EMAIL', 'TASK', 'FOLLOW_UP', 'NOTE', 'OTHER'] as const;
export const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  CALL: 'Call',
  MEETING: 'Meeting',
  EMAIL: 'Email',
  TASK: 'Task',
  FOLLOW_UP: 'Follow-up',
  NOTE: 'Note',
  OTHER: 'Other',
};
export const ACTIVITY_STATUSES = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
export const ACTIVITY_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};
export const CALL_DIRECTIONS = ['INBOUND', 'OUTBOUND'] as const;
export const CALL_RESULTS = ['Connected', 'No Answer', 'Voicemail', 'Busy', 'Wrong Number', 'Follow-up Needed'];

export const TASK_STATUSES = ['NOT_STARTED', 'IN_PROGRESS', 'WAITING', 'COMPLETED', 'CANCELLED'] as const;
export const TASK_STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: 'Not Started',
  IN_PROGRESS: 'In Progress',
  WAITING: 'Waiting',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};
export const RECURRENCES = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'] as const;
export const RECURRENCE_LABELS: Record<string, string> = {
  NONE: 'Does not repeat',
  DAILY: 'Daily',
  WEEKLY: 'Weekly',
  MONTHLY: 'Monthly',
};

export const EVENT_TYPES = ['MEETING', 'CALL', 'FOLLOW_UP', 'TASK', 'OTHER'] as const;
export const EVENT_TYPE_LABELS: Record<string, string> = {
  MEETING: 'Meeting',
  CALL: 'Call',
  FOLLOW_UP: 'Follow-up',
  TASK: 'Task',
  OTHER: 'Other',
};

export const PRODUCT_TYPES = ['PRODUCT', 'SERVICE'] as const;
export const PRODUCT_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export const QUOTE_STATUSES = ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED'] as const;
export const QUOTE_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  SENT: 'Sent',
  ACCEPTED: 'Accepted',
  REJECTED: 'Rejected',
  EXPIRED: 'Expired',
};

export const CUSTOM_FIELD_MODULES = ['LEAD', 'CONTACT', 'COMPANY', 'DEAL'] as const;
export const CUSTOM_FIELD_MODULE_LABELS: Record<string, string> = {
  LEAD: 'Leads',
  CONTACT: 'Contacts',
  COMPANY: 'Companies',
  DEAL: 'Deals',
};
export const CUSTOM_FIELD_TYPES = [
  'TEXT',
  'LONG_TEXT',
  'NUMBER',
  'CURRENCY',
  'PERCENTAGE',
  'EMAIL',
  'PHONE',
  'URL',
  'DATE',
  'DATETIME',
  'CHECKBOX',
  'DROPDOWN',
  'MULTI_SELECT',
  'RADIO',
  'USER',
] as const;
export const CUSTOM_FIELD_TYPE_LABELS: Record<string, string> = {
  TEXT: 'Text',
  LONG_TEXT: 'Long Text',
  NUMBER: 'Number',
  CURRENCY: 'Currency',
  PERCENTAGE: 'Percentage',
  EMAIL: 'Email',
  PHONE: 'Phone',
  URL: 'URL',
  DATE: 'Date',
  DATETIME: 'Date & Time',
  CHECKBOX: 'Checkbox',
  DROPDOWN: 'Dropdown',
  MULTI_SELECT: 'Multi-select',
  RADIO: 'Radio',
  USER: 'User selection',
};

export const LOOKUP_TYPES = ['LEAD_STATUS', 'LEAD_SOURCE', 'DEAL_TYPE', 'INDUSTRY', 'LOST_REASON'] as const;
export const LOOKUP_TYPE_LABELS: Record<string, string> = {
  LEAD_STATUS: 'Lead Statuses',
  LEAD_SOURCE: 'Lead Sources',
  DEAL_TYPE: 'Deal Types',
  INDUSTRY: 'Industries',
  LOST_REASON: 'Lost Reasons',
};

export const NOTIFICATION_TYPES = [
  'lead_assigned',
  'lead_converted',
  'deal_assigned',
  'deal_stage_changed',
  'deal_won',
  'deal_lost',
  'task_assigned',
  'task_due_soon',
  'task_overdue',
  'meeting_approaching',
  'note_mention',
  'org_invitation',
  'automation_failed',
  'quote_status',
  'system',
] as const;

export const DEFAULT_NOTIFICATION_PREFS: Record<string, { inApp: boolean; email: boolean }> = {
  lead_assigned: { inApp: true, email: false },
  lead_converted: { inApp: true, email: false },
  deal_assigned: { inApp: true, email: false },
  deal_stage_changed: { inApp: true, email: false },
  deal_won: { inApp: true, email: false },
  deal_lost: { inApp: true, email: false },
  task_assigned: { inApp: true, email: true },
  task_due_soon: { inApp: true, email: true },
  task_overdue: { inApp: true, email: true },
  meeting_approaching: { inApp: true, email: true },
  note_mention: { inApp: true, email: false },
  org_invitation: { inApp: true, email: true },
  automation_failed: { inApp: true, email: true },
  quote_status: { inApp: true, email: false },
};

// ---------------------------------------------------------------------------
// Dashboard widgets
// ---------------------------------------------------------------------------

export const DASHBOARD_WIDGETS = [
  { id: 'recent_leads', label: 'Recent Leads' },
  { id: 'recent_deals', label: 'Recent Deals' },
  { id: 'upcoming_activities', label: 'Upcoming Activities' },
  { id: 'overdue_tasks', label: 'Overdue Tasks' },
  { id: 'upcoming_meetings', label: 'Upcoming Meetings' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'top_reps', label: 'Top Sales Representatives' },
  { id: 'recent_interactions', label: 'Recent Customer Interactions' },
] as const;

export const DASHBOARD_CHARTS = [
  { id: 'revenue_overview', label: 'Revenue Overview' },
  { id: 'sales_performance', label: 'Sales Performance' },
  { id: 'lead_conversion_funnel', label: 'Lead Conversion Funnel' },
  { id: 'deals_by_stage', label: 'Deals by Stage' },
  { id: 'pipeline_distribution', label: 'Pipeline Distribution' },
  { id: 'won_vs_lost', label: 'Monthly Won vs Lost' },
  { id: 'lead_source_performance', label: 'Lead Source Performance' },
  { id: 'rep_performance', label: 'Sales Representative Performance' },
  { id: 'revenue_forecast', label: 'Revenue Forecast' },
  { id: 'recent_activities', label: 'Recent Activities' },
] as const;

// ---------------------------------------------------------------------------
// RBAC permission catalog
// ---------------------------------------------------------------------------

export interface PermissionDef {
  id: string;
  module: string;
  action: string;
  description: string;
}

const PERMISSION_DEFS: Array<[string, string, string[]]> = [
  ['dashboard', 'Dashboard', ['view']],
  ['leads', 'Leads', ['view', 'create', 'update', 'delete', 'import', 'export', 'manage_all']],
  ['contacts', 'Contacts', ['view', 'create', 'update', 'delete', 'import', 'export', 'manage_all']],
  ['companies', 'Companies', ['view', 'create', 'update', 'delete', 'import', 'export', 'manage_all']],
  ['deals', 'Deals', ['view', 'create', 'update', 'delete', 'import', 'export', 'manage_all']],
  ['pipelines', 'Sales Pipelines', ['view', 'create', 'update', 'delete']],
  ['activities', 'Activities', ['view', 'create', 'update', 'delete']],
  ['tasks', 'Tasks', ['view', 'create', 'update', 'delete']],
  ['calendar', 'Calendar', ['view', 'create', 'update', 'delete']],
  ['communications', 'Communications', ['view', 'send', 'manage']],
  ['products', 'Products & Services', ['view', 'create', 'update', 'delete', 'import', 'export']],
  ['quotes', 'Quotations', ['view', 'create', 'update', 'delete']],
  ['reports', 'Reports & Analytics', ['view', 'export']],
  ['automation', 'Automation', ['view', 'create', 'update', 'delete']],
  ['team', 'Sales Team', ['view', 'manage']],
  ['notifications', 'Notifications', ['view']],
  ['settings', 'Organization Settings', ['view', 'update']],
  ['users', 'Members & Invitations', ['view', 'manage']],
  ['roles', 'Roles & Permissions', ['view', 'manage']],
  ['custom_fields', 'Custom Fields', ['view', 'manage']],
  ['scoring', 'Lead Scoring', ['view', 'manage']],
  ['audit', 'Audit Logs', ['view']],
];

const ACTION_LABELS: Record<string, string> = {
  view: 'View',
  create: 'Create',
  update: 'Edit',
  delete: 'Delete',
  import: 'Import',
  export: 'Export',
  manage: 'Manage',
  manage_all: 'Manage all records',
  send: 'Send',
};

export const PERMISSIONS: PermissionDef[] = PERMISSION_DEFS.flatMap(([module, moduleLabel, actions]) =>
  actions.map((action) => ({
    id: `${module}.${action}`,
    module: moduleLabel,
    action,
    description: `${ACTION_LABELS[action] || action} — ${moduleLabel}`,
  })),
);

export const ALL_PERMISSION_IDS = PERMISSIONS.map((p) => p.id);

export const ROLE_TEMPLATES: Array<{ name: string; description: string; permissions: string[] }> = [
  {
    name: 'Super Administrator',
    description: 'Full access to every module, record and setting in the organization.',
    permissions: ALL_PERMISSION_IDS,
  },
  {
    name: 'Organization Owner',
    description: 'The organization owner has complete access to all CRM data and settings.',
    permissions: ALL_PERMISSION_IDS,
  },
  {
    name: 'Administrator',
    description: 'Administrative access to CRM data, users, roles and settings.',
    permissions: ALL_PERMISSION_IDS,
  },
  {
    name: 'Sales Manager',
    description: 'Manages the sales team, pipeline, deals, forecasting and reports.',
    permissions: [
      'dashboard.view',
      'leads.view', 'leads.create', 'leads.update', 'leads.delete', 'leads.import', 'leads.export', 'leads.manage_all',
      'contacts.view', 'contacts.create', 'contacts.update', 'contacts.delete', 'contacts.import', 'contacts.export', 'contacts.manage_all',
      'companies.view', 'companies.create', 'companies.update', 'companies.delete', 'companies.import', 'companies.export', 'companies.manage_all',
      'deals.view', 'deals.create', 'deals.update', 'deals.delete', 'deals.import', 'deals.export', 'deals.manage_all',
      'pipelines.view', 'pipelines.create', 'pipelines.update', 'pipelines.delete',
      'activities.view', 'activities.create', 'activities.update', 'activities.delete',
      'tasks.view', 'tasks.create', 'tasks.update', 'tasks.delete',
      'calendar.view', 'calendar.create', 'calendar.update', 'calendar.delete',
      'communications.view', 'communications.send',
      'products.view',
      'quotes.view', 'quotes.create', 'quotes.update', 'quotes.delete',
      'reports.view', 'reports.export',
      'automation.view', 'automation.create', 'automation.update', 'automation.delete',
      'team.view', 'team.manage',
      'notifications.view',
      'custom_fields.view',
      'scoring.view', 'scoring.manage',
      'audit.view',
    ],
  },
  {
    name: 'Sales Representative',
    description: 'Works leads, deals and activities; can edit records they own or that are unassigned.',
    permissions: [
      'dashboard.view',
      'leads.view', 'leads.create', 'leads.update', 'leads.delete', 'leads.export',
      'contacts.view', 'contacts.create', 'contacts.update', 'contacts.delete', 'contacts.export',
      'companies.view', 'companies.create', 'companies.update', 'companies.delete', 'companies.export',
      'deals.view', 'deals.create', 'deals.update', 'deals.delete', 'deals.export',
      'pipelines.view',
      'activities.view', 'activities.create', 'activities.update', 'activities.delete',
      'tasks.view', 'tasks.create', 'tasks.update', 'tasks.delete',
      'calendar.view', 'calendar.create', 'calendar.update', 'calendar.delete',
      'communications.view', 'communications.send',
      'products.view',
      'quotes.view', 'quotes.create', 'quotes.update', 'quotes.delete',
      'reports.view',
      'team.view',
      'notifications.view',
    ],
  },
  {
    name: 'Marketing Manager',
    description: 'Owns lead generation, campaigns, lead scoring and automation.',
    permissions: [
      'dashboard.view',
      'leads.view', 'leads.create', 'leads.update', 'leads.delete', 'leads.import', 'leads.export', 'leads.manage_all',
      'contacts.view', 'contacts.create', 'contacts.update', 'contacts.delete', 'contacts.import', 'contacts.export',
      'companies.view', 'companies.create', 'companies.update', 'companies.delete', 'companies.import', 'companies.export',
      'deals.view',
      'pipelines.view',
      'activities.view', 'activities.create', 'activities.update', 'activities.delete',
      'tasks.view', 'tasks.create', 'tasks.update', 'tasks.delete',
      'calendar.view', 'calendar.create', 'calendar.update', 'calendar.delete',
      'communications.view', 'communications.send', 'communications.manage',
      'products.view',
      'reports.view', 'reports.export',
      'automation.view', 'automation.create', 'automation.update', 'automation.delete',
      'team.view',
      'notifications.view',
      'custom_fields.view', 'custom_fields.manage',
      'scoring.view', 'scoring.manage',
    ],
  },
  {
    name: 'Support Agent',
    description: 'Supports customers and coordinates follow-ups on accounts and deals.',
    permissions: [
      'dashboard.view',
      'leads.view',
      'contacts.view', 'contacts.create', 'contacts.update',
      'companies.view', 'companies.update',
      'deals.view',
      'pipelines.view',
      'activities.view', 'activities.create', 'activities.update', 'activities.delete',
      'tasks.view', 'tasks.create', 'tasks.update', 'tasks.delete',
      'calendar.view', 'calendar.create', 'calendar.update', 'calendar.delete',
      'communications.view', 'communications.send',
      'products.view',
      'quotes.view',
      'reports.view',
      'team.view',
      'notifications.view',
    ],
  },
  {
    name: 'Viewer',
    description: 'Read-only access to CRM data, reports and dashboards.',
    permissions: [
      'dashboard.view',
      'leads.view',
      'contacts.view',
      'companies.view',
      'deals.view',
      'pipelines.view',
      'activities.view',
      'tasks.view',
      'calendar.view',
      'communications.view',
      'products.view',
      'quotes.view',
      'reports.view',
      'team.view',
      'notifications.view',
    ],
  },
];

export const SYSTEM_ROLE_NAMES = ROLE_TEMPLATES.map((r) => r.name);

// ---------------------------------------------------------------------------
// Automation catalog
// ---------------------------------------------------------------------------

export const AUTOMATION_TRIGGERS = [
  { value: 'lead.created', label: 'Lead Created', entity: 'lead' },
  { value: 'lead.updated', label: 'Lead Updated', entity: 'lead' },
  { value: 'lead.status_changed', label: 'Lead Status Changed', entity: 'lead' },
  { value: 'lead.assigned', label: 'Lead Assigned', entity: 'lead' },
  { value: 'lead.converted', label: 'Lead Converted', entity: 'lead' },
  { value: 'contact.created', label: 'Contact Created', entity: 'contact' },
  { value: 'deal.created', label: 'Deal Created', entity: 'deal' },
  { value: 'deal.updated', label: 'Deal Updated', entity: 'deal' },
  { value: 'deal.stage_changed', label: 'Deal Stage Changed', entity: 'deal' },
  { value: 'deal.won', label: 'Deal Won', entity: 'deal' },
  { value: 'deal.lost', label: 'Deal Lost', entity: 'deal' },
  { value: 'task.created', label: 'Task Created', entity: 'task' },
  { value: 'task.overdue', label: 'Task Overdue', entity: 'task' },
  { value: 'activity.completed', label: 'Activity Completed', entity: 'activity' },
  { value: 'deal.close_date_approaching', label: 'Expected Close Date Approaching', entity: 'deal' },
] as const;

export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number]['value'];

export const CONDITION_OPERATORS = [
  { value: 'equals', label: 'Equals' },
  { value: 'not_equals', label: 'Does Not Equal' },
  { value: 'contains', label: 'Contains' },
  { value: 'is_empty', label: 'Is Empty' },
  { value: 'not_empty', label: 'Is Not Empty' },
  { value: 'greater_than', label: 'Greater Than' },
  { value: 'less_than', label: 'Less Than' },
  { value: 'date_before', label: 'Date Before' },
  { value: 'date_after', label: 'Date After' },
] as const;

/** Fields available for automation conditions, keyed by entity. */
export const AUTOMATION_FIELDS: Record<string, Array<{ value: string; label: string; type: string }>> = {
  lead: [
    { value: 'status', label: 'Status', type: 'select' },
    { value: 'source', label: 'Lead Source', type: 'select' },
    { value: 'rating', label: 'Rating', type: 'select' },
    { value: 'industry', label: 'Industry', type: 'select' },
    { value: 'jobTitle', label: 'Job Title', type: 'text' },
    { value: 'companyName', label: 'Company Name', type: 'text' },
    { value: 'estimatedBudget', label: 'Estimated Budget', type: 'number' },
    { value: 'score', label: 'Lead Score', type: 'number' },
    { value: 'email', label: 'Email', type: 'text' },
    { value: 'country', label: 'Country', type: 'text' },
    { value: 'ownerId', label: 'Owner', type: 'user' },
    { value: 'expectedPurchaseDate', label: 'Expected Purchase Date', type: 'date' },
    { value: 'createdAt', label: 'Created Date', type: 'date' },
  ],
  contact: [
    { value: 'jobTitle', label: 'Job Title', type: 'text' },
    { value: 'department', label: 'Department', type: 'text' },
    { value: 'country', label: 'Country', type: 'text' },
    { value: 'city', label: 'City', type: 'text' },
    { value: 'ownerId', label: 'Owner', type: 'user' },
    { value: 'email', label: 'Email', type: 'text' },
  ],
  deal: [
    { value: 'value', label: 'Deal Value', type: 'number' },
    { value: 'probability', label: 'Probability', type: 'number' },
    { value: 'priority', label: 'Priority', type: 'select' },
    { value: 'source', label: 'Deal Source', type: 'select' },
    { value: 'type', label: 'Deal Type', type: 'select' },
    { value: 'stageId', label: 'Stage', type: 'stage' },
    { value: 'pipelineId', label: 'Pipeline', type: 'text' },
    { value: 'expectedCloseDate', label: 'Expected Close Date', type: 'date' },
    { value: 'ownerId', label: 'Owner', type: 'user' },
    { value: 'name', label: 'Deal Name', type: 'text' },
  ],
  task: [
    { value: 'status', label: 'Status', type: 'select' },
    { value: 'priority', label: 'Priority', type: 'select' },
    { value: 'title', label: 'Title', type: 'text' },
    { value: 'assignedToId', label: 'Assignee', type: 'user' },
    { value: 'dueDate', label: 'Due Date', type: 'date' },
  ],
  activity: [
    { value: 'type', label: 'Type', type: 'select' },
    { value: 'status', label: 'Status', type: 'select' },
    { value: 'priority', label: 'Priority', type: 'select' },
    { value: 'title', label: 'Title', type: 'text' },
    { value: 'assignedToId', label: 'Assignee', type: 'user' },
  ],
};

export const AUTOMATION_ACTION_TYPES = [
  { value: 'assign_lead', label: 'Assign Lead', entity: 'lead' },
  { value: 'assign_deal', label: 'Assign Deal', entity: 'deal' },
  { value: 'change_status', label: 'Change Lead Status', entity: 'lead' },
  { value: 'change_stage', label: 'Change Deal Stage', entity: 'deal' },
  { value: 'create_task', label: 'Create Task', entity: '*' },
  { value: 'create_activity', label: 'Create Activity', entity: '*' },
  { value: 'create_followup', label: 'Create Follow-up', entity: '*' },
  { value: 'send_email', label: 'Send Email', entity: '*' },
  { value: 'send_notification', label: 'Send Notification', entity: '*' },
  { value: 'notify_manager', label: 'Notify Manager', entity: '*' },
  { value: 'add_tag', label: 'Add Tag', entity: '*' },
  { value: 'update_field', label: 'Update Field', entity: '*' },
] as const;

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

export const REPORT_TYPES = [
  { id: 'sales', label: 'Sales Reports', description: 'Revenue, pipeline, conversion, forecast, targets & representative performance.' },
  { id: 'leads', label: 'Lead Reports', description: 'Sources, conversion, status, aging, assignment & scoring.' },
  { id: 'activities', label: 'Activity Reports', description: 'Calls, meetings, tasks, overdue activities & productivity.' },
  { id: 'customers', label: 'Customer Reports', description: 'Contact & company growth, segmentation, acquisition & interactions.' },
] as const;

export type ReportType = (typeof REPORT_TYPES)[number]['id'];

// ---------------------------------------------------------------------------
// UI colour helpers (safe for CSS variables / inline styles)
// ---------------------------------------------------------------------------

export const CHART_PALETTE = ['#7657F6', '#22D3EE', '#16A36A', '#F59E0B', '#8B5CF6', '#0EA5E9', '#EF4444', '#A78BFA'];

export const INDUSTRY_COLOR_SEED = ['#7657F6', '#0EA5E9', '#16A36A', '#F59E0B', '#8B5CF6', '#EC4899', '#14B8A6'];
