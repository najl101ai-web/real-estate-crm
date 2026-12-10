import { NextRequest, NextResponse } from 'next/server';
import { authorizeMutation, parseValidatedBody } from '@/lib/api-helpers';
import { aiAnalysisResponseSchema, aiAnalysisSchema } from '@/lib/validation';

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const auth = await authorizeMutation(request);
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, aiAnalysisSchema);
  if (!parsed.ok) return parsed.response;

  if (parsed.data.leadId) {
    const { data: leadRow, error: leadErr } = await auth.session.supabase
      .from('leads')
      .select('id')
      .eq('id', parsed.data.leadId)
      .maybeSingle();

    if (leadErr || !leadRow) {
      return NextResponse.json(
        { ok: false, message: 'Lead not found or not accessible to your account.' },
        { status: 403 },
      );
    }
  }

  const webhookUrl = process.env.N8N_AI_ANALYSIS_URL;
  const webhookSecret = process.env.N8N_WEBHOOK_SECRET;

  if (!webhookUrl || !webhookSecret) {
    return NextResponse.json({
      ok: false,
      advisory_only: true,
      message: 'AI analysis endpoint is not configured. Continue with manual notes and follow-up.',
    });
  }

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-crm-secret': webhookSecret,
      },
      body: JSON.stringify({ notes: parsed.data.notes }),
      signal: AbortSignal.timeout(30000),
    });

    if (!response.ok) {
      return NextResponse.json({
        ok: false,
        advisory_only: true,
        message: 'AI unavailable. Continue with manual notes and follow-up.',
      });
    }

    const rawJson: unknown = await response.json();
    const validated = aiAnalysisResponseSchema.safeParse(rawJson);

    if (!validated.success) {
      return NextResponse.json({
        ok: false,
        advisory_only: true,
        message: 'AI returned an unexpected format. Continue with manual notes and follow-up.',
      });
    }

    if (!validated.data.ok || !validated.data.analysis) {
      return NextResponse.json({
        ok: false,
        advisory_only: true,
        message:
          validated.data.message ?? 'AI unavailable. Continue with manual notes and follow-up.',
      });
    }

    return NextResponse.json({
      ok: true,
      advisory_only: true,
      analysis: validated.data.analysis,
    });
  } catch {
    return NextResponse.json({
      ok: false,
      advisory_only: true,
      message: 'AI request timed out or failed. Continue with manual notes and follow-up.',
    });
  }
}
