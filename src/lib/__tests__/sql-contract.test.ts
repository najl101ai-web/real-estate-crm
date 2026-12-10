import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function extractFunctionBody(sql: string, fnName: string): string {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${fnName}(`);
  expect(start).toBeGreaterThan(-1);
  const nextFn = sql.indexOf('CREATE OR REPLACE FUNCTION public.', start + 1);
  return nextFn === -1 ? sql.slice(start) : sql.slice(start, nextFn);
}

describe('07a_business_operations.sql security & contract invariants', () => {
  const sqlPath = path.resolve(process.cwd(), '07a_business_operations.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  it('uses SECURITY DEFINER and empty search_path on all RPC functions', () => {
    const fnCount = (sql.match(/CREATE OR REPLACE FUNCTION public\./g) ?? []).length;
    const secDefinerCount = (sql.match(/^\s*SECURITY DEFINER$/gm) ?? []).length;
    const searchPathCount = (sql.match(/^\s*SET search_path = ''$/gm) ?? []).length;

    expect(fnCount).toBe(12);
    expect(secDefinerCount).toBe(fnCount);
    expect(searchPathCount).toBe(fnCount);
  });

  it('revokes from PUBLIC and anon and grants execute only to authenticated', () => {
    expect(sql).toContain('FROM PUBLIC, anon;');
    expect(sql).toContain('TO authenticated;');
    expect(sql).not.toMatch(/GRANT\s+EXECUTE.*TO\s+anon/i);
    expect(sql).not.toMatch(/GRANT\s+EXECUTE.*TO\s+PUBLIC/i);
  });

  it('hardens salespersons column-level SELECT to exclude telegram_chat_id and auth_user_id', () => {
    expect(sql).toContain('REVOKE SELECT ON public.salespersons FROM anon, authenticated;');
    const grantMatch = sql.match(/GRANT SELECT \(([\s\S]*?)\) ON public\.salespersons TO authenticated;/);
    expect(grantMatch).not.toBeNull();
    const grantedCols = grantMatch?.[1] ?? '';
    expect(grantedCols).not.toContain('telegram_chat_id');
    expect(grantedCols).not.toContain('auth_user_id');
    expect(grantedCols).toContain('availability_status');
  });

  it('uses null-safe IS DISTINCT FROM comparisons rather than <> inside RPC bodies', () => {
    const firstFnIdx = sql.indexOf('CREATE OR REPLACE FUNCTION public.');
    const bodies = sql.slice(firstFnIdx);
    expect(bodies).not.toContain('<>');
    expect(bodies).toContain('IS DISTINCT FROM');
  });

  it('acquires leads FOR UPDATE lock before dependent activity or visit locks', () => {
    for (const fnName of ['crm_update_own_ongoing_activity', 'crm_update_followup_status']) {
      const body = extractFunctionBody(sql, fnName);
      const leadLockIdx = body.indexOf('FROM public.leads\n  WHERE id = v_lead_id\n  FOR UPDATE');
      const actLockIdx = body.indexOf(
        'FROM public.lead_activities\n  WHERE id = p_activity_id AND lead_id = v_lead_id\n  FOR UPDATE',
      );
      expect(leadLockIdx).toBeGreaterThan(-1);
      expect(actLockIdx).toBeGreaterThan(leadLockIdx);
    }

    const visitUpdateBody = extractFunctionBody(sql, 'crm_update_site_visit');
    const leadLockIdx = visitUpdateBody.indexOf(
      'FROM public.leads\n  WHERE id = v_lead_id\n  FOR UPDATE',
    );
    const visitLockIdx = visitUpdateBody.indexOf(
      'FROM public.site_visits\n  WHERE id = p_visit_id AND lead_id = v_lead_id\n  FOR UPDATE',
    );
    expect(leadLockIdx).toBeGreaterThan(-1);
    expect(visitLockIdx).toBeGreaterThan(leadLockIdx);
  });

  it('enforces active check on resolved site visit salesperson (explicit and implicit)', () => {
    const body = extractFunctionBody(sql, 'crm_schedule_site_visit');
    const coalesceIdx = body.indexOf('coalesce(v_current_owner_id, v_actor.id)');
    const activeCheckIdx = body.indexOf(
      'FROM public.salespersons\n  WHERE id = v_visit_salesperson_id AND is_active = true',
    );
    expect(coalesceIdx).toBeGreaterThan(-1);
    expect(activeCheckIdx).toBeGreaterThan(coalesceIdx);
  });

  it('enforces site visit lifecycle guards, future scheduled_at, DNC/availability checks on initiate/reschedule, and visit ownership', () => {
    const scheduleBody = extractFunctionBody(sql, 'crm_schedule_site_visit');
    expect(scheduleBody).toContain('IF p_scheduled_at <= v_now THEN');

    const body = extractFunctionBody(sql, 'crm_update_site_visit');
    expect(body).toContain("IF v_visit.status = 'ongoing' AND v_target_status = 'scheduled'");
    expect(body).toContain('IF v_is_initiating OR v_is_rescheduling THEN');
    expect(body).toContain('IF p_scheduled_at <= v_now THEN');
    expect(body).toContain('v_visit.salesperson_id IS DISTINCT FROM v_actor.id');
  });

  it('allows previous owners to finalize own ongoing activity while protecting reassigned leads and terminal follow-ups', () => {
    const body = extractFunctionBody(sql, 'crm_update_own_ongoing_activity');
    expect(body).toContain("IF NOT v_has_current_access AND v_status = 'ongoing'");
    expect(body).toContain("IF v_activity.followup_status IN ('completed', 'cancelled')");
    expect(body).toContain('IF v_has_current_access THEN\n    UPDATE public.leads');
  });

  it('references only tables present in database_schema.csv and contains no hard deletes', () => {
    const schemaCsv = fs.readFileSync(
      path.resolve(process.cwd(), 'database_schema.csv'),
      'utf8',
    );
    const validTables = new Set(
      schemaCsv
        .trim()
        .split(/\r?\n/)
        .slice(1)
        .map((line) => line.split(',')[0]),
    );
    const referencedTables = [...sql.matchAll(/public\.([a-z_]+)%ROWTYPE|INTO public\.([a-z_]+)/g)]
      .map((m) => m[1] ?? m[2])
      .filter(Boolean);
    for (const table of referencedTables) {
      expect(validTables.has(table)).toBe(true);
    }
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
  });
});

describe('08_site_visit_datetime_validation.sql minimal idempotent migration', () => {
  const sqlPath = path.resolve(process.cwd(), '08_site_visit_datetime_validation.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  it('replaces only crm_schedule_site_visit and crm_update_site_visit with matching security and grants', () => {
    const fnNames = [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z_]+)\(/g)].map(
      (m) => m[1],
    );
    expect(fnNames).toEqual(['crm_schedule_site_visit', 'crm_update_site_visit']);
    expect((sql.match(/^\s*SECURITY DEFINER$/gm) ?? []).length).toBe(2);
    expect((sql.match(/^\s*SET search_path = ''$/gm) ?? []).length).toBe(2);
    expect(sql).toContain('FROM PUBLIC, anon;');
    expect(sql).toContain('TO authenticated;');
  });

  it('enforces future scheduled_at without destructive DDL/DML', () => {
    const sqlStatements = sql
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');
    expect(sqlStatements).toContain('IF p_scheduled_at <= v_now THEN');
    expect(sqlStatements).not.toMatch(/\b(DELETE\s+FROM|TRUNCATE|DROP\s+(TABLE|FUNCTION|POLICY)|ALTER\s+(TABLE|FUNCTION))\b/i);
  });
});

describe('09_followup_datetime_validation.sql minimal idempotent migration & hygiene invariants', () => {
  const sqlPath = path.resolve(process.cwd(), '09_followup_datetime_validation.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  it('replaces only crm_record_lead_interaction and crm_update_own_ongoing_activity with matching security and grants', () => {
    const fnNames = [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z_]+)\(/g)].map(
      (m) => m[1],
    );
    expect(fnNames).toEqual(['crm_record_lead_interaction', 'crm_update_own_ongoing_activity']);
    expect((sql.match(/^\s*SECURITY DEFINER$/gm) ?? []).length).toBe(2);
    expect((sql.match(/^\s*SET search_path = ''$/gm) ?? []).length).toBe(2);
    expect(sql).toContain('FROM PUBLIC, anon;');
    expect(sql).toContain('TO authenticated;');
  });

  it('enforces future due dates for new pending follow-ups without destructive DDL/DML', () => {
    const sqlStatements = sql
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');
    expect(sqlStatements).toContain('IF p_next_action_due_at <= v_now THEN');
    expect(sqlStatements).toContain('AND v_next_due <= v_now THEN');
    expect(sqlStatements).not.toMatch(/\b(DELETE\s+FROM|TRUNCATE|DROP\s+(TABLE|FUNCTION|POLICY)|ALTER\s+(TABLE|FUNCTION))\b/i);
  });

  it('excludes secret env files, archives, and backups in .gitignore while keeping .env.example clean', () => {
    const gitignore = fs.readFileSync(path.resolve(process.cwd(), '.gitignore'), 'utf8');
    expect(gitignore).toContain('.env*');
    expect(gitignore).toContain('!.env.example');
    expect(gitignore).toContain('*.zip');
    expect(gitignore).toContain('*.bak');
    expect(gitignore).toContain('/.next/');

    const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
    expect(envExample).toContain('NEXT_PUBLIC_SUPABASE_URL=');
    expect(envExample).toContain('N8N_WEBHOOK_SECRET=');
    expect(envExample).not.toMatch(/=[A-Za-z0-9]{12,}/);
  });
});
