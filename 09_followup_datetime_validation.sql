-- 09_followup_datetime_validation.sql
-- Minimal, non-destructive, idempotent migration updating only
-- public.crm_record_lead_interaction and public.crm_update_own_ongoing_activity
-- to enforce future timestamps when confirming new pending follow-ups while
-- preserving existing overdue follow-ups and historical records.
--
-- Review and execute manually in the Supabase SQL Editor after
-- 07a_business_operations.sql and 08_site_visit_datetime_validation.sql.

BEGIN;

CREATE OR REPLACE FUNCTION public.crm_record_lead_interaction(
  p_lead_id uuid,
  p_contact_method text,
  p_activity_type text DEFAULT 'interaction',
  p_activity_status text DEFAULT 'completed',
  p_outcome text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_next_action text DEFAULT NULL,
  p_next_action_due_at timestamptz DEFAULT NULL,
  p_followup_status text DEFAULT 'none'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor public.salespersons%ROWTYPE;
  v_lead public.leads%ROWTYPE;
  v_is_owner boolean := false;
  v_method text := lower(trim(coalesce(p_contact_method, '')));
  v_type text := lower(trim(coalesce(p_activity_type, 'interaction')));
  v_status text := lower(trim(coalesce(p_activity_status, 'completed')));
  v_outcome text := nullif(trim(coalesce(p_outcome, '')), '');
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
  v_next_action text := nullif(trim(coalesce(p_next_action, '')), '');
  v_followup_status text := lower(trim(coalesce(p_followup_status, 'none')));
  v_now timestamptz := now();
  v_completed_at timestamptz := NULL;
  v_row public.lead_activities%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_actor
  FROM public.salespersons
  WHERE auth_user_id = v_uid AND is_active = true;

  IF NOT FOUND OR v_actor.role NOT IN ('manager', 'salesperson') THEN
    RAISE EXCEPTION 'Active CRM staff profile required' USING ERRCODE = '42501';
  END IF;

  IF p_lead_id IS NULL THEN
    RAISE EXCEPTION 'Lead ID is required' USING ERRCODE = '22023';
  END IF;

  -- Acquire lead row lock first
  SELECT * INTO v_lead
  FROM public.leads
  WHERE id = p_lead_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.lead_assignments
    WHERE lead_id = p_lead_id AND salesperson_id = v_actor.id AND unassigned_at IS NULL
  ) INTO v_is_owner;

  IF v_actor.role IS DISTINCT FROM 'manager' AND NOT v_is_owner THEN
    RAISE EXCEPTION 'Only manager or current lead owner may record interactions' USING ERRCODE = '42501';
  END IF;

  IF v_method NOT IN ('phone', 'whatsapp', 'email', 'in_person', 'non_contact') THEN
    RAISE EXCEPTION 'Invalid contact method: %', p_contact_method USING ERRCODE = '22023';
  END IF;

  IF v_type NOT IN ('interaction', 'preparation', 'research', 'documentation', 'internal_review') THEN
    RAISE EXCEPTION 'Invalid activity type: %', p_activity_type USING ERRCODE = '22023';
  END IF;

  IF v_status NOT IN ('ongoing', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid activity status: %', p_activity_status USING ERRCODE = '22023';
  END IF;

  IF v_outcome IS NOT NULL AND char_length(v_outcome) > 120 THEN
    RAISE EXCEPTION 'Outcome must be 120 characters or fewer' USING ERRCODE = '22023';
  END IF;

  IF lower(coalesce(v_outcome, '')) = 'repeat_enquiry' THEN
    RAISE EXCEPTION 'Manual interactions cannot use repeat_enquiry outcome' USING ERRCODE = '22023';
  END IF;

  IF v_status = 'completed' AND v_method IN ('phone', 'whatsapp', 'email', 'in_person') AND v_outcome IS NULL THEN
    RAISE EXCEPTION 'Outcome is required for completed contact interactions' USING ERRCODE = '22023';
  END IF;

  IF v_notes IS NOT NULL AND char_length(v_notes) > 8000 THEN
    RAISE EXCEPTION 'Notes must be 8000 characters or fewer' USING ERRCODE = '22023';
  END IF;

  IF v_followup_status NOT IN ('none', 'pending') THEN
    RAISE EXCEPTION 'Invalid initial followup status: %', p_followup_status USING ERRCODE = '22023';
  END IF;

  IF v_followup_status = 'pending' THEN
    IF v_status = 'cancelled' THEN
      RAISE EXCEPTION 'Cannot schedule follow-up on a cancelled activity' USING ERRCODE = '22023';
    END IF;
    IF v_lead.do_not_contact IS TRUE THEN
      RAISE EXCEPTION 'Cannot schedule outreach follow-up when Do Not Contact is active' USING ERRCODE = '22023';
    END IF;
    IF v_lead.status IN ('won', 'lost', 'dormant', 'closed') THEN
      RAISE EXCEPTION 'Cannot schedule outreach follow-up on a closed/terminal lead' USING ERRCODE = '22023';
    END IF;
    IF v_next_action IS NULL OR char_length(v_next_action) > 500 THEN
      RAISE EXCEPTION 'Next action is required (1-500 chars) when confirming follow-up' USING ERRCODE = '22023';
    END IF;
    IF p_next_action_due_at IS NULL THEN
      RAISE EXCEPTION 'Follow-up due timestamp is required when confirming follow-up' USING ERRCODE = '22023';
    END IF;
    IF p_next_action_due_at <= v_now THEN
      RAISE EXCEPTION 'Follow-up date and time must be in the future' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_next_action := NULL;
    p_next_action_due_at := NULL;
  END IF;

  IF v_status = 'completed' THEN
    v_completed_at := v_now;
  END IF;

  INSERT INTO public.lead_activities (
    lead_id,
    salesperson_id,
    contact_method,
    outcome,
    notes,
    next_action,
    next_action_due_at,
    activity_type,
    activity_status,
    started_at,
    completed_at,
    followup_status
  )
  VALUES (
    p_lead_id,
    v_actor.id,
    v_method,
    v_outcome,
    v_notes,
    v_next_action,
    p_next_action_due_at,
    v_type,
    v_status,
    v_now,
    v_completed_at,
    v_followup_status
  )
  RETURNING * INTO v_row;

  UPDATE public.leads
  SET updated_at = v_now
  WHERE id = p_lead_id;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_update_own_ongoing_activity(
  p_activity_id uuid,
  p_activity_status text,
  p_outcome text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_next_action text DEFAULT NULL,
  p_next_action_due_at timestamptz DEFAULT NULL,
  p_followup_status text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor public.salespersons%ROWTYPE;
  v_lead_id uuid;
  v_lead public.leads%ROWTYPE;
  v_activity public.lead_activities%ROWTYPE;
  v_is_owner boolean := false;
  v_has_current_access boolean := false;
  v_status text := lower(trim(coalesce(p_activity_status, '')));
  v_outcome text;
  v_notes text;
  v_req_followup text := CASE WHEN p_followup_status IS NULL THEN NULL ELSE lower(trim(p_followup_status)) END;
  v_followup_status text;
  v_next_action text;
  v_next_due timestamptz;
  v_now timestamptz := now();
  v_completed_at timestamptz := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_actor
  FROM public.salespersons
  WHERE auth_user_id = v_uid AND is_active = true;

  IF NOT FOUND OR v_actor.role NOT IN ('manager', 'salesperson') THEN
    RAISE EXCEPTION 'Active CRM staff profile required' USING ERRCODE = '42501';
  END IF;

  IF p_activity_id IS NULL THEN
    RAISE EXCEPTION 'Activity ID is required' USING ERRCODE = '22023';
  END IF;

  -- Non-locking lookup to standardize lock order: leads -> lead_activities
  SELECT lead_id INTO v_lead_id
  FROM public.lead_activities
  WHERE id = p_activity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Activity not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_lead
  FROM public.leads
  WHERE id = v_lead_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_activity
  FROM public.lead_activities
  WHERE id = p_activity_id AND lead_id = v_lead_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Activity not found' USING ERRCODE = 'P0002';
  END IF;

  -- Strict null-safe ownership check (no manager impersonation)
  IF v_activity.salesperson_id IS DISTINCT FROM v_actor.id THEN
    RAISE EXCEPTION 'You may only update your own ongoing activity' USING ERRCODE = '42501';
  END IF;

  IF v_activity.activity_status IS DISTINCT FROM 'ongoing' THEN
    RAISE EXCEPTION 'Only ongoing activities may be updated through this operation' USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.lead_assignments
    WHERE lead_id = v_lead.id AND salesperson_id = v_actor.id AND unassigned_at IS NULL
  ) INTO v_is_owner;

  v_has_current_access := (v_actor.role = 'manager') OR v_is_owner;

  IF v_status NOT IN ('ongoing', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid activity status: %', p_activity_status USING ERRCODE = '22023';
  END IF;

  -- Reassigned previous owners can finalize (complete/cancel) historical ongoing work,
  -- but cannot keep an ongoing session active or schedule new outreach on the reassigned lead.
  IF NOT v_has_current_access AND v_status = 'ongoing' THEN
    RAISE EXCEPTION 'Lead is no longer assigned to you; you may only complete or cancel this historical activity' USING ERRCODE = '42501';
  END IF;

  v_outcome := nullif(trim(coalesce(p_outcome, v_activity.outcome, '')), '');
  v_notes := CASE WHEN p_notes IS NULL THEN v_activity.notes ELSE nullif(trim(p_notes), '') END;

  IF v_notes IS NOT NULL AND char_length(v_notes) > 8000 THEN
    RAISE EXCEPTION 'Notes must be 8000 characters or fewer' USING ERRCODE = '22023';
  END IF;

  IF v_outcome IS NOT NULL AND char_length(v_outcome) > 120 THEN
    RAISE EXCEPTION 'Outcome must be 120 characters or fewer' USING ERRCODE = '22023';
  END IF;

  IF lower(coalesce(v_outcome, '')) = 'repeat_enquiry' THEN
    RAISE EXCEPTION 'Outcome cannot be repeat_enquiry' USING ERRCODE = '22023';
  END IF;

  IF v_status = 'completed'
     AND v_activity.contact_method IN ('phone', 'whatsapp', 'email', 'in_person')
     AND v_outcome IS NULL THEN
    RAISE EXCEPTION 'Outcome is required when completing a contact interaction' USING ERRCODE = '22023';
  END IF;

  -- Preserve completed/cancelled follow-up history; never reset or reopen terminal follow-up records
  IF v_activity.followup_status IN ('completed', 'cancelled') THEN
    IF v_req_followup IS NOT NULL AND v_req_followup IS DISTINCT FROM v_activity.followup_status THEN
      RAISE EXCEPTION 'Completed or cancelled follow-up records cannot be reset or reopened' USING ERRCODE = '22023';
    END IF;
    IF p_next_action IS NOT NULL OR p_next_action_due_at IS NOT NULL THEN
      RAISE EXCEPTION 'Completed or cancelled follow-up details cannot be modified' USING ERRCODE = '22023';
    END IF;
    v_followup_status := v_activity.followup_status;
    v_next_action := v_activity.next_action;
    v_next_due := v_activity.next_action_due_at;
  ELSE
    v_followup_status := coalesce(v_req_followup, v_activity.followup_status);
    IF v_followup_status NOT IN ('none', 'pending') THEN
      RAISE EXCEPTION 'Invalid followup status: %', v_followup_status USING ERRCODE = '22023';
    END IF;

    IF v_followup_status = 'pending' THEN
      IF NOT v_has_current_access AND (
        v_activity.followup_status IS DISTINCT FROM 'pending'
        OR p_next_action IS NOT NULL
        OR p_next_action_due_at IS NOT NULL
      ) THEN
        RAISE EXCEPTION 'Previous owners cannot schedule or modify follow-ups on a reassigned lead' USING ERRCODE = '42501';
      END IF;
      IF v_status = 'cancelled' THEN
        RAISE EXCEPTION 'Cannot keep pending follow-up on a cancelled activity' USING ERRCODE = '22023';
      END IF;
      IF v_has_current_access THEN
        IF v_lead.do_not_contact IS TRUE THEN
          RAISE EXCEPTION 'Cannot schedule outreach follow-up when Do Not Contact is active' USING ERRCODE = '22023';
        END IF;
        IF v_lead.status IN ('won', 'lost', 'dormant', 'closed') THEN
          RAISE EXCEPTION 'Cannot schedule outreach follow-up on a closed/terminal lead' USING ERRCODE = '22023';
        END IF;
      END IF;
      v_next_action := nullif(trim(coalesce(p_next_action, v_activity.next_action, '')), '');
      v_next_due := coalesce(p_next_action_due_at, v_activity.next_action_due_at);
      IF v_next_action IS NULL OR char_length(v_next_action) > 500 OR v_next_due IS NULL THEN
        RAISE EXCEPTION 'Next action and due timestamp are required for pending follow-up' USING ERRCODE = '22023';
      END IF;
      IF (p_next_action_due_at IS NOT NULL OR v_activity.followup_status IS DISTINCT FROM 'pending')
         AND v_next_due <= v_now THEN
        RAISE EXCEPTION 'Follow-up date and time must be in the future' USING ERRCODE = '22023';
      END IF;
    ELSE
      IF v_activity.followup_status = 'pending' AND NOT v_has_current_access THEN
        RAISE EXCEPTION 'Previous owners cannot clear follow-ups on a reassigned lead' USING ERRCODE = '42501';
      END IF;
      v_next_action := NULL;
      v_next_due := NULL;
    END IF;
  END IF;

  IF v_status = 'completed' THEN
    v_completed_at := GREATEST(v_now, coalesce(v_activity.started_at, v_now));
  END IF;

  UPDATE public.lead_activities
  SET
    activity_status = v_status,
    outcome = v_outcome,
    notes = v_notes,
    next_action = v_next_action,
    next_action_due_at = v_next_due,
    followup_status = v_followup_status,
    completed_at = v_completed_at
  WHERE id = v_activity.id
  RETURNING * INTO v_activity;

  -- Only update parent lead timestamp if actor currently owns the lead or is manager
  IF v_has_current_access THEN
    UPDATE public.leads
    SET updated_at = v_now
    WHERE id = v_lead.id;
  END IF;

  RETURN to_jsonb(v_activity);
END;
$$;

REVOKE ALL ON FUNCTION
  public.crm_record_lead_interaction(uuid, text, text, text, text, text, text, timestamptz, text),
  public.crm_update_own_ongoing_activity(uuid, text, text, text, text, timestamptz, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.crm_record_lead_interaction(uuid, text, text, text, text, text, text, timestamptz, text),
  public.crm_update_own_ongoing_activity(uuid, text, text, text, text, timestamptz, text)
TO authenticated;

COMMIT;
