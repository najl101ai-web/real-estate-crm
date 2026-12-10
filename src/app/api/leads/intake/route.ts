import { NextRequest, NextResponse } from 'next/server';
import { authorizeMutation, parseValidatedBody } from '@/lib/api-helpers';
import { leadIntakeSchema } from '@/lib/validation';

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const auth = await authorizeMutation(request, { managerOnly: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseValidatedBody(request, leadIntakeSchema);
  if (!parsed.ok) return parsed.response;

  const webhookUrl = process.env.N8N_LEAD_INTAKE_URL;
  const webhookSecret = process.env.N8N_WEBHOOK_SECRET;

  if (!webhookUrl || !webhookSecret) {
    return NextResponse.json(
      { ok: false, message: 'Lead intake integration is not configured on the server.' },
      { status: 503 },
    );
  }

  const payload = {
    full_name: parsed.data.full_name,
    phone: parsed.data.phone,
    email: parsed.data.email,
    lead_source: parsed.data.lead_source,
    property_type: parsed.data.property_type,
    preferred_location: parsed.data.preferred_location,
    budget_min: parsed.data.budget_min,
    budget_max: parsed.data.budget_max,
    purchase_timeline: parsed.data.purchase_timeline,
    requirements_notes: parsed.data.requirements_notes,
  };

  try {
    // No automatic retry: n8n responds immediately and processes asynchronously.
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-crm-secret': webhookSecret,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      return NextResponse.json(
        {
          ok: false,
          submitted: false,
          message:
            'Lead intake webhook rejected the submission. Check n8n execution logs before resubmitting.',
        },
        { status: 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      submitted: true,
      message:
        'Submitted to lead intake workflow. Refresh leads shortly to confirm creation; check n8n if processing fails.',
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        submitted: false,
        message:
          'Unable to reach the lead intake workflow. Check n8n before retrying manually.',
      },
      { status: 502 },
    );
  }
}
