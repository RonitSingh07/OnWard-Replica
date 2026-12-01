/**
 * Validation rules for request bodies and query strings.
 */

import { z } from 'zod';

const filePath = z.string().trim().min(1).max(200);

export const createSessionBody = z.object({
  studentName: z.string().trim().min(2, 'Please enter your name.').max(60),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  roleId: z.enum(['frontend-developer', 'backend-developer']).default('backend-developer'),
});

export const discoveryRequest = z.object({
  roleId: z.enum(['frontend-developer', 'backend-developer']),
  language: z.enum(['javascript', 'typescript']),
});

export const openSourceSessionBody = z.object({
  studentName: z.string().trim().min(2, 'Please enter your name.').max(60).default('Guest'),
  roleId: z.enum(['frontend-developer', 'backend-developer']),
  language: z.enum(['javascript', 'typescript']),
  difficulty: z.enum(['easy', 'medium', 'hard']),
});

export const ticketParams = z.object({ ticketId: z.string().regex(/^oss_[0-9a-f]{16}$/) });

export const chatMessageBody = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty.').max(1000),
});

export const teammateMessageBody = z.object({
  teammate: z.enum(['alex', 'sarah', 'daniel']).default('alex'),
  message: z.string().trim().max(1000).default(''),
  filePath: filePath.optional(),
  requestHint: z.boolean().default(false),
});

export const copyQuery = z.object({ download: z.string().regex(/^[0-9a-f]{16}$/) });

export const importBody = copyQuery.extend({
  files: z
    .array(z.object({ path: filePath, content: z.string(), baseHash: z.string().regex(/^([0-9a-f]{16})?$/) }))
    .min(1, 'Choose at least one file.')
    .max(200, 'At most 200 files can be imported at once.'),
});

export const speechQuery = z.object({
  who: z.enum(['manager', 'alex', 'sarah', 'daniel']),
  index: z.coerce.number().int().min(0).max(1000),
});

export const filePathQuery = z.object({
  path: filePath,
});

export const saveFileBody = z.object({
  path: filePath,
  content: z.string(),
  /** The content the edit started from. Without it the file is written as it is. */
  baseHash: z.string().regex(/^[0-9a-f]{16}$/).optional(),
});

/** A signed record copy kept by the browser or a shared link. The signature check decides if it is real. */
export const restoreRecordBody = z.object({
  record: z.looseObject({
    id: z.string().regex(/^rec_[A-Za-z0-9_-]{4,40}$/),
    issuedAt: z.string().max(40),
    signature: z.string().regex(/^[0-9a-f]{64}$/),
  }),
});
