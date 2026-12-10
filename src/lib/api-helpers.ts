import { NextRequest, NextResponse } from 'next/server';
import { ZodType } from 'zod';
import { getStaffSession, type StaffSessionContext } from '@/lib/auth';
import { getSafeErrorMessage, isSameOriginRequest } from '@/lib/security';

export interface AuthorizedMutationContext {
  session: StaffSessionContext;
}

export async function authorizeMutation(
  request: NextRequest,
  options: { managerOnly?: boolean } = {},
): Promise<{ ok: true; session: StaffSessionContext } | { ok: false; response: NextResponse }> {
  if (!isSameOriginRequest(request)) {
    return {
      ok: false,
      response: NextResponse.json({ ok: false, message: 'Invalid request origin' }, { status: 403 }),
    };
  }

  const auth = await getStaffSession();
  if (auth.status === 'unauthenticated') {
    return {
      ok: false,
      response: NextResponse.json({ ok: false, message: 'Authentication required' }, { status: 401 }),
    };
  }
  if (auth.status === 'unmapped_or_inactive') {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, message: 'Active CRM staff profile required' },
        { status: 403 },
      ),
    };
  }

  if (options.managerOnly && auth.context.staff.role !== 'manager') {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, message: 'Manager authorization required' },
        { status: 403 },
      ),
    };
  }

  return { ok: true, session: auth.context };
}

export async function parseValidatedBody<T>(
  request: NextRequest,
  schema: ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ ok: false, message: 'Invalid JSON request body' }, { status: 400 }),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, message: firstIssue?.message ?? 'Validation failed' },
        { status: 400 },
      ),
    };
  }

  return { ok: true, data: parsed.data };
}

export function rpcErrorResponse(error: unknown, fallback: string) {
  const message = getSafeErrorMessage(error, fallback);
  const status =
    message.includes('Authorization') ||
    message.includes('authorization') ||
    message.includes('Only manager') ||
    message.includes('only update your own')
      ? 403
      : message.includes('not found')
        ? 404
        : 400;
  return NextResponse.json({ ok: false, message }, { status });
}
