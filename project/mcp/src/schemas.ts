import { z } from 'zod';

export const marksShape = z
  .object({
    dogEaredAt: z.string().optional().describe('Dog-eared: ISO time it was dog-eared.'),
    pinnedAt: z.string().optional().describe('Pinned: ISO time; pinned QuKis list first, most recently pinned first.'),
    order: z.number().optional().describe('Place in a Manual-order notebook.'),
    sortAt: z.string().optional(),
    sortAtFor: z.string().optional(),
    lockedAt: z.string().optional().describe('Locked (read-only) since this ISO time.'),
    lockAllowsChecks: z.boolean().optional(),
    expiresAt: z.string().optional().describe('Self-destruct time: at this time the QuKi goes to Trash.'),
    caret: z.number().optional(),
  })
  .describe("The QuKi's marks; only the fields that are set.");

export const notebookTagShape = {
  notebookId: z.string().describe('The notebook holding the QuKi: its folder name, or "" for the main QuKi folder.'),
  notebookLabel: z.string(),
  notebookName: z.string().nullable(),
  locked: z.boolean().describe('True when the QuKi is locked: it cannot be edited, trashed or moved until unlocked.'),
};

export const quKiSummaryShape = {
  ...notebookTagShape,
  marks: marksShape,
  id: z.string(),
  filename: z.string(),
  createdAt: z.string().describe('ISO 8601 timestamp. Intrinsic; falls back to a filesystem timestamp if the sidecar is missing.'),
  modifiedAt: z.string().describe('ISO 8601 timestamp, always read from the file on disk - never from a cached value.'),
};

export const trashedQuKiSummaryShape = {
  ...quKiSummaryShape,
  deletedAt: z
    .string()
    .nullable()
    .describe('ISO 8601 timestamp the QuKi was trashed, or null if unknown (in which case it is never auto-purged).'),
};

export const listActiveOutputShape = {
  qukis: z.array(z.object(quKiSummaryShape)),
};

export const listTrashOutputShape = {
  qukis: z.array(z.object(trashedQuKiSummaryShape)),
};

export const searchOutputShape = {
  results: z.array(
    z.object({
      ...quKiSummaryShape,
      deletedAt: z.string().nullable().optional().describe('Present only for a trashed match.'),
      snippet: z.unknown().describe('The text around the first match, or null for an empty query.'),
    }),
  ),
};

export const notebookShape = {
  id: z.string().describe("\"\" for the main QuKi folder, otherwise the notebook's folder name."),
  label: z.string(),
  name: z.string().nullable(),
  colour: z.string(),
  listOrder: z.enum(['newest', 'manual']),
};

export const quKiDetailShape = {
  ...notebookTagShape,
  marks: marksShape,
  id: z.string(),
  filename: z.string(),
  body: z.string(),
  createdAt: z.string(),
  modifiedAt: z.string(),
};

export const saveResultShape = {
  status: z.enum(['saved', 'skipped-empty', 'conflict']),
  id: z.string().nullable(),
  notebookId: z.string().describe('The notebook the QuKi is in.'),
  filename: z.string().optional(),
  createdAt: z.string().optional(),
  modifiedAt: z.string().optional(),
  reason: z.enum(['modified', 'deleted']).optional().describe('Present only when status is "conflict".'),
  currentModifiedAt: z.string().nullable().optional().describe('The file\'s actual modifiedAt, present only on conflict.'),
  currentBody: z.string().nullable().optional().describe('The file\'s actual current body, present only on conflict.'),
};

export const writeImageOutputShape = {
  relativePath: z.string(),
  absolutePath: z.string(),
};

export const exportOutputShape = {
  path: z.string().describe('The absolute path the gzipped tar archive was written to.'),
  activeCount: z.number(),
  trashCount: z.number(),
  mediaCount: z.number(),
};
