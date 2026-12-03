import type { Request } from 'express';
import { AuditLog } from '../models/AuditLog.js';

export async function recordAuditLog(params: {
  userId?: string;
  action: string;
  metadata?: Record<string, unknown>;
  req?: Request;
}): Promise<void> {
  try {
    await AuditLog.create({
      userId: params.userId,
      action: params.action,
      metadata: params.metadata,
      ip: params.req?.ip,
      userAgent: params.req?.get('user-agent'),
    });
  } catch (err) {
    console.error('[audit] Failed to persist audit log:', err);
  }
}
