import { z } from 'zod';

const optionalTrimmedString = (max: number) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === null || val === undefined) return null;
      const t = val.trim();
      return t.length === 0 ? null : t;
    })
    .refine((val) => val === null || val.length <= max, {
      message: `Must be ${max} characters or fewer`,
    });

const optionalPositiveNumber = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((val, ctx) => {
    if (val === null || val === undefined || val === '') return null;
    const num = typeof val === 'number' ? val : Number(String(val).trim());
    if (!Number.isFinite(num) || num <= 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Budget must be a positive number' });
      return z.NEVER;
    }
    return num;
  });

export const phoneInputSchema = z
  .string()
  .trim()
  .min(7, 'Phone number is required')
  .max(25, 'Phone number is too long')
  .refine(
    (val) => {
      let cleaned = val.replace(/[\s()-]/g, '');
      if (cleaned.startsWith('00')) cleaned = '+' + cleaned.slice(2);
      if (/^[6-9]\d{9}$/.test(cleaned)) return true;
      return /^\+[1-9]\d{6,14}$/.test(cleaned);
    },
    { message: 'Enter a valid 10-digit Indian mobile or international +E.164 phone number' },
  );

export const leadIntakeSchema = z
  .object({
    full_name: z.string().trim().min(1, 'Customer name is required').max(200),
    phone: phoneInputSchema,
    email: z
      .union([z.string(), z.null()])
      .optional()
      .transform((val) => {
        if (!val) return null;
        const t = val.trim().toLowerCase();
        return t.length === 0 ? null : t;
      })
      .refine((val) => val === null || z.string().email().safeParse(val).success, {
        message: 'Enter a valid email address',
      }),
    lead_source: optionalTrimmedString(100),
    property_type: optionalTrimmedString(100),
    preferred_location: optionalTrimmedString(200),
    budget_min: optionalPositiveNumber,
    budget_max: optionalPositiveNumber,
    purchase_timeline: optionalTrimmedString(60),
    requirements_notes: optionalTrimmedString(4000),
  })
  .refine(
    (data) =>
      data.budget_min === null ||
      data.budget_max === null ||
      data.budget_min <= data.budget_max,
    {
      message: 'Minimum budget cannot exceed maximum budget',
      path: ['budget_max'],
    },
  );

export type LeadIntakeInput = z.infer<typeof leadIntakeSchema>;

export const aiAnalysisSchema = z.object({
  notes: z
    .string()
    .trim()
    .min(1, 'Notes must contain 1–8000 characters')
    .max(8000, 'Notes must contain 1–8000 characters'),
  leadId: z.string().uuid().optional().nullable(),
});

export const aiAnalysisResponseSchema = z.object({
  ok: z.boolean(),
  advisory_only: z.boolean().optional(),
  message: z.string().optional(),
  analysis: z
    .object({
      summary: z.string(),
      requirements: z.array(z.string()),
      suggested_next_action: z.string(),
      requested_followup: z.string().nullable(),
      human_review: z.boolean(),
    })
    .optional(),
});

export const availabilityUpdateSchema = z.object({
  availability_status: z.enum([
    'unknown',
    'available',
    'with_customer',
    'at_site_visit',
    'on_break',
    'unavailable',
  ]),
});

export const assignLeadSchema = z.object({
  lead_id: z.string().uuid(),
  salesperson_id: z.string().uuid().nullable(),
  assignment_reason: optionalTrimmedString(500),
});

export const recordInteractionSchema = z
  .object({
    lead_id: z.string().uuid(),
    contact_method: z.enum(['phone', 'whatsapp', 'email', 'in_person', 'non_contact']),
    activity_type: z
      .enum(['interaction', 'preparation', 'research', 'documentation', 'internal_review'])
      .default('interaction'),
    activity_status: z.enum(['ongoing', 'completed', 'cancelled']).default('completed'),
    outcome: optionalTrimmedString(120),
    notes: optionalTrimmedString(8000),
    followup_status: z.enum(['none', 'pending']).default('none'),
    next_action: optionalTrimmedString(500),
    next_action_due_at: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.outcome && data.outcome.toLowerCase() === 'repeat_enquiry') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Manual interactions cannot use repeat_enquiry outcome',
        path: ['outcome'],
      });
    }
    const isContactChannel = ['phone', 'whatsapp', 'email', 'in_person'].includes(
      data.contact_method,
    );
    if (data.activity_status === 'completed' && isContactChannel && !data.outcome) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Outcome is required for completed contact interactions',
        path: ['outcome'],
      });
    }
    if (data.followup_status === 'pending') {
      if (data.activity_status === 'cancelled') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Cannot confirm a follow-up on a cancelled activity',
          path: ['followup_status'],
        });
      }
      if (!data.next_action) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Next action is required when confirming a follow-up',
          path: ['next_action'],
        });
      }
      if (!data.next_action_due_at) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Follow-up date and time is required',
          path: ['next_action_due_at'],
        });
      } else if (Date.parse(data.next_action_due_at) <= Date.now()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Follow-up date and time must be in the future (IST).',
          path: ['next_action_due_at'],
        });
      }
    }
  });

export const updateOngoingActivitySchema = z
  .object({
    activity_id: z.string().uuid(),
    activity_status: z.enum(['ongoing', 'completed', 'cancelled']),
    outcome: optionalTrimmedString(120),
    notes: optionalTrimmedString(8000),
    followup_status: z.enum(['none', 'pending']).optional(),
    next_action: optionalTrimmedString(500),
    next_action_due_at: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.followup_status === 'pending' &&
      data.next_action_due_at &&
      Date.parse(data.next_action_due_at) <= Date.now()
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Follow-up date and time must be in the future (IST).',
        path: ['next_action_due_at'],
      });
    }
  });

export const updateFollowupStatusSchema = z.object({
  activity_id: z.string().uuid(),
  followup_status: z.enum(['completed', 'cancelled']),
  notes: optionalTrimmedString(2000),
});

export const updateLeadStatusSchema = z
  .object({
    lead_id: z.string().uuid(),
    status: z
      .enum([
        'new',
        'contact_attempted',
        'discussion_in_progress',
        'awaiting_response',
        'followup_scheduled',
        'site_visit_scheduled',
        'negotiation',
        'won',
        'lost',
        'dormant',
        'closed',
      ])
      .optional(),
    do_not_contact: z.boolean().optional(),
  })
  .refine((d) => d.status !== undefined || d.do_not_contact !== undefined, {
    message: 'Provide status or do_not_contact update',
  });

export const startStaffActivitySchema = z.object({
  activity_type: z.string().trim().min(1, 'Activity type is required').max(80),
  description: z.string().trim().min(1, 'Description is required').max(1000),
});

export const updateStaffActivitySchema = z.object({
  activity_id: z.string().uuid(),
  status: z.enum(['ongoing', 'completed', 'cancelled']),
  description: z.string().trim().min(1).max(1000).optional(),
});

export const propertySchema = z.object({
  property_name: z.string().trim().min(1, 'Property name is required').max(200),
  property_type: z.string().trim().min(1, 'Property type is required').max(100),
  location: z.string().trim().min(1, 'Location is required').max(200),
  price: z
    .union([z.number(), z.string()])
    .transform((val) => Number(val))
    .refine((n) => Number.isFinite(n) && n > 0 && n <= 999999999999.99, {
      message: 'Price must be positive',
    }),
  bedrooms: z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === null || val === undefined || val === '') return null;
      const n = Number(val);
      return Number.isInteger(n) ? n : NaN;
    })
    .refine((n) => n === null || (Number.isInteger(n) && n >= 0 && n <= 50), {
      message: 'Bedrooms must be an integer between 0 and 50',
    }),
  description: optionalTrimmedString(4000),
  features: optionalTrimmedString(2000),
  availability_status: z.enum(['available', 'reserved', 'sold', 'unavailable']).default('available'),
});

export const updatePropertySchema = propertySchema.extend({
  property_id: z.string().uuid(),
});

export const scheduleSiteVisitSchema = z.object({
  lead_id: z.string().uuid(),
  property_id: z.string().uuid(),
  scheduled_at: z
    .string()
    .datetime({ offset: true })
    .refine((val) => Date.parse(val) > Date.now(), {
      message: 'Site visit date and time must be in the future (IST).',
    }),
  salesperson_id: z.string().uuid().nullable().optional(),
  notes: optionalTrimmedString(2000),
});

export const updateSiteVisitSchema = z
  .object({
    visit_id: z.string().uuid(),
    status: z.enum(['scheduled', 'ongoing', 'completed', 'cancelled']).optional(),
    scheduled_at: z.string().datetime({ offset: true }).nullable().optional(),
    outcome: optionalTrimmedString(200),
    notes: optionalTrimmedString(2000),
  })
  .superRefine((data, ctx) => {
    if (data.scheduled_at && Date.parse(data.scheduled_at) <= Date.now()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Rescheduled site visit date and time must be in the future (IST).',
        path: ['scheduled_at'],
      });
    }
    if (data.status === 'completed' && !data.outcome) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Outcome is required when completing a site visit',
        path: ['outcome'],
      });
    }
  });
