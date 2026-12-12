import { z } from 'zod';

export const ConstraintTypeSchema = z.enum([
  'PIN_ROWS',
  'PIN_ZONE',
  'SEPARATE_PAIR',
  'PAIR_TOGETHER',
  'NO_REPEAT_PARTNER',
  'BALANCE_GROUP',
]);

export const ConstraintPrioritySchema = z.enum(['HARD', 'SOFT']);

export const ConstraintParamsSchema = z.object({
  rows: z.array(z.number().int().min(1).max(12)).optional(),
  zone: z.enum(['WINDOW', 'AISLE', 'CENTER', 'EXCLUDE_WINDOW', 'FRONT_CENTER']).optional(),
  cols: z.array(z.number().int().min(1).max(12)).optional(),
  minDistance: z.number().int().min(1).max(5).optional(),
  includeDiagonal: z.boolean().optional(),
  sameGroupForbidden: z.boolean().optional(),
  lookbackMonths: z.number().int().min(1).max(12).optional(),
  attribute: z.enum(['genderTag', 'traitTag']).optional(),
});

export const ParsedConstraintItemSchema = z.object({
  id: z.string().min(1),
  type: ConstraintTypeSchema,
  priority: ConstraintPrioritySchema,
  targets: z.array(z.number().int().min(1)).default([]),
  params: ConstraintParamsSchema.default({}),
  label: z.string().min(1),
});

export const Stage1ResponseSchema = z.object({
  constraints: z.array(ParsedConstraintItemSchema),
  notes: z.string().optional(),
});

export const Stage2AssignmentEntrySchema = z.object({
  seatId: z.string().min(1),
  anonId: z.number().int().min(1),
});

export const Stage2PlanSchema = z.object({
  planId: z.enum(['A', 'B', 'C']),
  title: z.string().min(1),
  assignments: z.array(Stage2AssignmentEntrySchema),
  hardViolations: z.number().int().min(0).default(0),
  softScore: z.number().min(0).max(100).default(100),
  fairnessSummary: z.string().default(''),
});

export const Stage2ConflictSchema = z.object({
  constraintIds: z.array(z.string()),
  reason: z.string(),
  suggestion: z.string(),
});

export const Stage2ResponseSchema = z.object({
  feasible: z.boolean(),
  plans: z.array(Stage2PlanSchema).default([]),
  conflicts: z.array(Stage2ConflictSchema).default([]),
});

/**
 * JSON Schema passed to Gemini Interactions API Stage 1 (response_format.schema)
 */
export const constraintSetJsonSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    constraints: {
      type: 'array',
      description: 'Extracted structured seating constraints using ONLY anonymous student numbers.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Unique short id such as C1, C2, C3' },
          type: {
            type: 'string',
            enum: ['PIN_ROWS', 'PIN_ZONE', 'SEPARATE_PAIR', 'PAIR_TOGETHER', 'NO_REPEAT_PARTNER', 'BALANCE_GROUP'],
          },
          priority: {
            type: 'string',
            enum: ['HARD', 'SOFT'],
          },
          targets: {
            type: 'array',
            items: { type: 'integer' },
            description: 'Anonymous student numbers involved in this constraint (empty for global rules).',
          },
          params: {
            type: 'object',
            properties: {
              rows: {
                type: 'array',
                items: { type: 'integer' },
                description: '1-indexed allowed row numbers for PIN_ROWS (1 is front row).',
              },
              zone: {
                type: 'string',
                enum: ['WINDOW', 'AISLE', 'CENTER', 'EXCLUDE_WINDOW', 'FRONT_CENTER'],
                description: 'Classroom zone for PIN_ZONE (WINDOW=col 1, AISLE=col cols or aisle edge, CENTER=middle cols, EXCLUDE_WINDOW=not col 1, FRONT_CENTER=front 1~2 rows + center cols).',
              },
              cols: {
                type: 'array',
                items: { type: 'integer' },
                description: 'Optional explicit 1-indexed allowed columns for PIN_ZONE.',
              },
              minDistance: {
                type: 'integer',
                description: 'Minimum grid distance for SEPARATE_PAIR (1 = not adjacent).',
              },
              includeDiagonal: {
                type: 'boolean',
                description: 'True if diagonal adjacency is forbidden.',
              },
              sameGroupForbidden: {
                type: 'boolean',
                description: 'True if being in the same group is forbidden.',
              },
              lookbackMonths: {
                type: 'integer',
                description: 'How many past months to avoid repeating partners/groups.',
              },
              attribute: {
                type: 'string',
                enum: ['genderTag', 'traitTag'],
              },
            },
          },
          label: {
            type: 'string',
            description: 'Concise Korean description using ONLY anonymous numbers (e.g., "3번, 11번 앞줄(1~2행) 고정").',
          },
        },
        required: ['id', 'type', 'priority', 'targets', 'params', 'label'],
      },
    },
    notes: {
      type: 'string',
      description: 'Optional brief note in Korean if any rule was ambiguous.',
    },
  },
  required: ['constraints'],
};

/**
 * JSON Schema passed to Gemini Interactions API Stage 2 (response_format.schema)
 */
export const seatingSolutionsJsonSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    feasible: {
      type: 'boolean',
      description: 'True if at least one assignment satisfies ALL HARD constraints with 0 violations.',
    },
    plans: {
      type: 'array',
      description: 'Up to 3 distinct valid plans (A, B, C) with 0 HARD violations.',
      items: {
        type: 'object',
        properties: {
          planId: { type: 'string', enum: ['A', 'B', 'C'] },
          title: { type: 'string' },
          assignments: {
            type: 'array',
            description: 'Array of { seatId, anonId } mapping every active seat to a unique student.',
            items: {
              type: 'object',
              properties: {
                seatId: { type: 'string' },
                anonId: { type: 'integer' },
              },
              required: ['seatId', 'anonId'],
            },
          },
          hardViolations: { type: 'integer' },
          softScore: { type: 'number' },
          fairnessSummary: { type: 'string' },
        },
        required: ['planId', 'title', 'assignments', 'hardViolations', 'softScore', 'fairnessSummary'],
      },
    },
    conflicts: {
      type: 'array',
      description: 'Populated when feasible is false: conflicting constraint IDs and relaxation advice.',
      items: {
        type: 'object',
        properties: {
          constraintIds: {
            type: 'array',
            items: { type: 'string' },
          },
          reason: { type: 'string' },
          suggestion: { type: 'string' },
        },
        required: ['constraintIds', 'reason', 'suggestion'],
      },
    },
  },
  required: ['feasible', 'plans', 'conflicts'],
};
