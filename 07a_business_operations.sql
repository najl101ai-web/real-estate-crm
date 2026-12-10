-- 07a_business_operations.sql
-- Reviewable PostgreSQL RPC functions and column-privilege hardening for Real Estate Sales Operations CRM.
-- Do NOT execute automatically; review and run in Supabase SQL Editor after 01 and 02.

BEGIN;

-- ============================================================================
-- 0. Harden salespersons column-level SELECT privileges
-- Prevent direct PostgREST/table queries by authenticated users (including
-- managers) from retrieving sensitive telegram_chat_id or auth_user_id fields.
-- SECURITY DEFINER helpers (crm_staff_id, crm_is_manager) and RPCs continue
-- to resolve auth_user_id safely on the server side.
-- ============================================================================
REVOKE SELECT ON public.salespersons FROM anon, authenticated;
GRANT SELECT (
  id,
  full_name,
  email,
  phone,
  specialization,
  service_areas,
  is_active,
  role,
  availability_status,
  availability_updated_at,
  created_at,
  updated_at
) ON public.salespersons TO authenticated;

-- ============================================================================
-- 1. Update own staff availability (server timestamp, validated enum)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.crm_update_own_availability(
  p_availability_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor public.salespersons%ROWTYPE;
  v_status text := lower(trim(coalesce(p_availability_status, '')));
  v_updated_at timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_actor
  FROM public.salespersons
  WHERE auth_user_id = v_uid AND is_active = true
  FOR UPDATE;

  IF NOT FOUND OR v_actor.role NOT IN ('manager', 'salesperson') THEN
    RAISE EXCEPTION 'Active CRM staff profile required' USING ERRCODE = '42501';
  END IF;

  IF v_status NOT IN ('unknown', 'available', 'with_customer', 'at_site_visit', 'on_break', 'unavailable') THEN
    RAISE EXCEPTION 'Invalid availability status: %', p_availability_status USING ERRCODE = '22023';
  END IF;

  UPDATE public.salespersons
  SET
    availability_status = v_status,
    availability_updated_at = v_updated_at,
    updated_at = v_updated_at
  WHERE id = v_actor.id;

  RETURN jsonb_build_object(
    'id', v_actor.id,
    'availability_status', v_status,
    'availability_updated_at', v_updated_at
  );
END;
$$;

-- ============================================================================
-- 2. Manager-only atomic lead assignment / reassignment / unassignment
-- Lock order: leads -> lead_assignments -> salespersons/site_visits
-- ============================================================================
CREATE OR REPLACE FUNCTION public.crm_assign_lead(
  p_lead_id uuid,
  p_salesperson_id uuid DEFAULT NULL,
  p_assignment_reason text DEFAULT NULL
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
  v_target public.salespersons%ROWTYPE;
  v_current public.lead_assignments%ROWTYPE;
  v_reason text := nullif(trim(coalesce(p_assignment_reason, '')), '');
  v_now timestamptz := now();
  v_new_id uuid;
  v_pending_visit_review integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_actor
  FROM public.salespersons
  WHERE auth_user_id = v_uid AND is_active = true;

  IF NOT FOUND OR v_actor.role IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Manager authorization required for lead assignment' USING ERRCODE = '42501';
  END IF;

  IF p_lead_id IS NULL THEN
    RAISE EXCEPTION 'Lead ID is required' USING ERRCODE = '22023';
  END IF;

  IF v_reason IS NOT NULL AND char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Assignment reason must be 500 characters or fewer' USING ERRCODE = '22023';
  END IF;

  -- Acquire lead row lock first
  SELECT * INTO v_lead
  FROM public.leads
  WHERE id = p_lead_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_current
  FROM public.lead_assignments
  WHERE lead_id = p_lead_id AND unassigned_at IS NULL
  FOR UPDATE;

  -- Unassign path
  IF p_salesperson_id IS NULL THEN
    IF v_current.id IS NULL THEN
      RETURN jsonb_build_object(
        'changed', false,
        'action', 'noop',
        'lead_id', p_lead_id,
        'salesperson_id', NULL,
        'pending_visit_review_count', 0
      );
    END IF;

    UPDATE public.lead_assignments
    SET unassigned_at = v_now
    WHERE id = v_current.id;

    UPDATE public.leads
    SET updated_at = v_now
    WHERE id = p_lead_id;

    SELECT count(*)::integer INTO v_pending_visit_review
    FROM public.site_visits
    WHERE lead_id = p_lead_id
      AND salesperson_id = v_current.salesperson_id
      AND status IN ('scheduled', 'ongoing', 'rescheduled');

    RETURN jsonb_build_object(
      'changed', true,
      'action', 'unassigned',
      'lead_id', p_lead_id,
      'previous_salesperson_id', v_current.salesperson_id,
      'salesperson_id', NULL,
      'pending_visit_review_count', v_pending_visit_review
    );
  END IF;

  -- Validate target active staff member (managers may assign to themselves)
  SELECT * INTO v_target
  FROM public.salespersons
  WHERE id = p_salesperson_id AND is_active = true
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target salesperson must be an active staff member' USING ERRCODE = '22023';
  END IF;

  -- Same owner is a safe no-op
  IF v_current.id IS NOT NULL AND v_current.salesperson_id IS NOT DISTINCT FROM p_salesperson_id THEN
    RETURN jsonb_build_object(
      'changed', false,
      'action', 'noop',
      'lead_id', p_lead_id,
      'assignment_id', v_current.id,
      'salesperson_id', p_salesperson_id,
      'pending_visit_review_count', 0
    );
  END IF;

  -- Close previous active assignment if present
  IF v_current.id IS NOT NULL THEN
    UPDATE public.lead_assignments
    SET unassigned_at = v_now
    WHERE id = v_current.id;

    SELECT count(*)::integer INTO v_pending_visit_review
    FROM public.site_visits
    WHERE lead_id = p_lead_id
      AND salesperson_id = v_current.salesperson_id
      AND status IN ('scheduled', 'ongoing', 'rescheduled');
  END IF;

  INSERT INTO public.lead_assignments (
    lead_id,
    salesperson_id,
    assigned_by,
    assigned_at,
    assignment_reason
  )
  VALUES (
    p_lead_id,
    p_salesperson_id,
    v_actor.full_name,
    v_now,
    v_reason
  )
  RETURNING id INTO v_new_id;

  UPDATE public.leads
  SET updated_at = v_now
  WHERE id = p_lead_id;

  RETURN jsonb_build_object(
    'changed', true,
    'action', CASE WHEN v_current.id IS NOT NULL THEN 'reassigned' ELSE 'assigned' END,
    'lead_id', p_lead_id,
    'assignment_id', v_new_id,
    'previous_salesperson_id', v_current.salesperson_id,
    'salesperson_id', p_salesperson_id,
    'assigned_by', v_actor.full_name,
    'assigned_at', v_now,
    'pending_visit_review_count', v_pending_visit_review
  );
END;
$$;

-- ============================================================================
-- 3. Record lead interaction (and optional explicit follow-up)
-- Lock order: leads -> lead_assignments -> insert lead_activities
-- ============================================================================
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

-- ============================================================================
-- 4. Update own ongoing lead activity (strictly own; no manager impersonation)
-- Lock order: resolve lead_id -> lock leads FOR UPDATE -> lock lead_activities FOR UPDATE
-- Previous owners may finalize (complete/cancel) their own historical ongoing
-- work, without permission to schedule follow-ups or modify the reassigned lead.
-- Terminal follow-up history (completed/cancelled) is always preserved.
-- ============================================================================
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

-- ============================================================================
-- 5. Complete or cancel a pending follow-up explicitly
-- Lock order: resolve lead_id -> lock leads FOR UPDATE -> lock lead_activities FOR UPDATE
-- ============================================================================
CREATE OR REPLACE FUNCTION public.crm_update_followup_status(
  p_activity_id uuid,
  p_followup_status text,
  p_notes text DEFAULT NULL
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
  v_target_status text := lower(trim(coalesce(p_followup_status, '')));
  v_note text := nullif(trim(coalesce(p_notes, '')), '');
  v_now timestamptz := now();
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

  -- Non-locking lookup to enforce lock order: leads -> lead_activities
  SELECT lead_id INTO v_lead_id
  FROM public.lead_activities
  WHERE id = p_activity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Follow-up activity not found' USING ERRCODE = 'P0002';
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
    RAISE EXCEPTION 'Follow-up activity not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.lead_assignments
    WHERE lead_id = v_lead.id AND salesperson_id = v_actor.id AND unassigned_at IS NULL
  ) INTO v_is_owner;

  IF v_actor.role IS DISTINCT FROM 'manager' AND NOT v_is_owner THEN
    RAISE EXCEPTION 'Only manager or current lead owner may update follow-up status' USING ERRCODE = '42501';
  END IF;

  IF v_activity.followup_status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Only pending follow-ups can be completed or cancelled' USING ERRCODE = '22023';
  END IF;

  IF v_target_status NOT IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Follow-up status must be completed or cancelled' USING ERRCODE = '22023';
  END IF;

  IF v_note IS NOT NULL AND char_length(v_note) > 2000 THEN
    RAISE EXCEPTION 'Follow-up note must be 2000 characters or fewer' USING ERRCODE = '22023';
  END IF;

  UPDATE public.lead_activities
  SET
    followup_status = v_target_status,
    notes = CASE
      WHEN v_note IS NULL THEN notes
      WHEN notes IS NULL OR trim(notes) = '' THEN v_note
      ELSE left(notes || E'\n[Follow-up ' || v_target_status || ']: ' || v_note, 8000)
    END
  WHERE id = v_activity.id
  RETURNING * INTO v_activity;

  UPDATE public.leads
  SET updated_at = v_now
  WHERE id = v_lead.id;

  RETURN to_jsonb(v_activity);
END;
$$;

-- ============================================================================
-- 6. Manual lead status and opt-out (do_not_contact) update
-- ============================================================================
CREATE OR REPLACE FUNCTION public.crm_update_lead_status(
  p_lead_id uuid,
  p_status text DEFAULT NULL,
  p_do_not_contact boolean DEFAULT NULL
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
  v_new_status text;
  v_new_dnc boolean;
  v_now timestamptz := now();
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

  IF p_status IS NULL AND p_do_not_contact IS NULL THEN
    RAISE EXCEPTION 'At least one field (status or do_not_contact) must be provided' USING ERRCODE = '22023';
  END IF;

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
    RAISE EXCEPTION 'Only manager or current lead owner may update lead status or opt-out' USING ERRCODE = '42501';
  END IF;

  IF p_status IS NOT NULL THEN
    v_new_status := lower(trim(p_status));
    IF v_new_status NOT IN (
      'new', 'contact_attempted', 'discussion_in_progress', 'awaiting_response',
      'followup_scheduled', 'site_visit_scheduled', 'negotiation',
      'won', 'lost', 'dormant', 'closed'
    ) THEN
      RAISE EXCEPTION 'Invalid lead status: %', p_status USING ERRCODE = '22023';
    END IF;
  ELSE
    v_new_status := v_lead.status;
  END IF;

  v_new_dnc := coalesce(p_do_not_contact, v_lead.do_not_contact);

  UPDATE public.leads
  SET
    status = v_new_status,
    do_not_contact = v_new_dnc,
    updated_at = v_now
  WHERE id = p_lead_id
  RETURNING * INTO v_lead;

  RETURN to_jsonb(v_lead);
END;
$$;

-- ============================================================================
-- 7. General staff activity: start and complete/cancel (no forced durations)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.crm_start_staff_activity(
  p_activity_type text,
  p_description text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor public.salespersons%ROWTYPE;
  v_type text := lower(trim(coalesce(p_activity_type, '')));
  v_desc text := trim(coalesce(p_description, ''));
  v_now timestamptz := now();
  v_row public.staff_activities%ROWTYPE;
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

  IF v_type = '' OR char_length(v_type) > 80 THEN
    RAISE EXCEPTION 'Activity type must be 1-80 characters' USING ERRCODE = '22023';
  END IF;

  IF v_desc = '' OR char_length(v_desc) > 1000 THEN
    RAISE EXCEPTION 'Description must be 1-1000 characters' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.staff_activities (
    salesperson_id,
    activity_type,
    description,
    status,
    started_at
  )
  VALUES (
    v_actor.id,
    v_type,
    v_desc,
    'ongoing',
    v_now
  )
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_update_staff_activity(
  p_activity_id uuid,
  p_status text,
  p_description text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor public.salespersons%ROWTYPE;
  v_row public.staff_activities%ROWTYPE;
  v_status text := lower(trim(coalesce(p_status, '')));
  v_desc text;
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
    RAISE EXCEPTION 'Staff activity ID is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row
  FROM public.staff_activities
  WHERE id = p_activity_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Staff activity not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.salesperson_id IS DISTINCT FROM v_actor.id THEN
    RAISE EXCEPTION 'You may only update your own general staff activities' USING ERRCODE = '42501';
  END IF;

  IF v_row.status IS DISTINCT FROM 'ongoing' THEN
    RAISE EXCEPTION 'Only ongoing staff activities can be updated' USING ERRCODE = '22023';
  END IF;

  IF v_status NOT IN ('ongoing', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid staff activity status: %', p_status USING ERRCODE = '22023';
  END IF;

  v_desc := CASE WHEN p_description IS NULL THEN v_row.description ELSE trim(p_description) END;
  IF v_desc = '' OR char_length(v_desc) > 1000 THEN
    RAISE EXCEPTION 'Description must be 1-1000 characters' USING ERRCODE = '22023';
  END IF;

  IF v_status = 'completed' THEN
    v_completed_at := GREATEST(v_now, v_row.started_at);
  END IF;

  UPDATE public.staff_activities
  SET
    status = v_status,
    description = v_desc,
    completed_at = v_completed_at
  WHERE id = v_row.id
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

-- ============================================================================
-- 8. Manager-only Property CRUD (no hard deletes)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.crm_create_property(
  p_property_name text,
  p_property_type text,
  p_location text,
  p_price numeric,
  p_bedrooms integer DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_features text DEFAULT NULL,
  p_availability_status text DEFAULT 'available'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor public.salespersons%ROWTYPE;
  v_name text := trim(coalesce(p_property_name, ''));
  v_type text := trim(coalesce(p_property_type, ''));
  v_loc text := trim(coalesce(p_location, ''));
  v_desc text := nullif(trim(coalesce(p_description, '')), '');
  v_features text := nullif(trim(coalesce(p_features, '')), '');
  v_status text := lower(trim(coalesce(p_availability_status, 'available')));
  v_now timestamptz := now();
  v_row public.properties%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_actor
  FROM public.salespersons
  WHERE auth_user_id = v_uid AND is_active = true;

  IF NOT FOUND OR v_actor.role IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Manager authorization required for property creation' USING ERRCODE = '42501';
  END IF;

  IF v_name = '' OR char_length(v_name) > 200 THEN
    RAISE EXCEPTION 'Property name must be 1-200 characters' USING ERRCODE = '22023';
  END IF;

  IF v_type = '' OR char_length(v_type) > 100 THEN
    RAISE EXCEPTION 'Property type must be 1-100 characters' USING ERRCODE = '22023';
  END IF;

  IF v_loc = '' OR char_length(v_loc) > 200 THEN
    RAISE EXCEPTION 'Location must be 1-200 characters' USING ERRCODE = '22023';
  END IF;

  IF p_price IS NULL OR p_price <= 0 OR p_price > 999999999999.99 THEN
    RAISE EXCEPTION 'Price must be positive and within bounds' USING ERRCODE = '22023';
  END IF;

  IF p_bedrooms IS NOT NULL AND (p_bedrooms < 0 OR p_bedrooms > 50) THEN
    RAISE EXCEPTION 'Bedrooms must be between 0 and 50' USING ERRCODE = '22023';
  END IF;

  IF v_desc IS NOT NULL AND char_length(v_desc) > 4000 THEN
    RAISE EXCEPTION 'Description must be 4000 characters or fewer' USING ERRCODE = '22023';
  END IF;

  IF v_features IS NOT NULL AND char_length(v_features) > 2000 THEN
    RAISE EXCEPTION 'Features must be 2000 characters or fewer' USING ERRCODE = '22023';
  END IF;

  IF v_status NOT IN ('available', 'reserved', 'sold', 'unavailable') THEN
    RAISE EXCEPTION 'Invalid property availability status: %', p_availability_status USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.properties (
    property_name,
    property_type,
    location,
    price,
    bedrooms,
    description,
    features,
    availability_status,
    created_at,
    updated_at
  )
  VALUES (
    v_name,
    v_type,
    v_loc,
    round(p_price, 2),
    p_bedrooms,
    v_desc,
    v_features,
    v_status,
    v_now,
    v_now
  )
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_update_property(
  p_property_id uuid,
  p_property_name text,
  p_property_type text,
  p_location text,
  p_price numeric,
  p_bedrooms integer DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_features text DEFAULT NULL,
  p_availability_status text DEFAULT 'available'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor public.salespersons%ROWTYPE;
  v_row public.properties%ROWTYPE;
  v_name text := trim(coalesce(p_property_name, ''));
  v_type text := trim(coalesce(p_property_type, ''));
  v_loc text := trim(coalesce(p_location, ''));
  v_desc text := nullif(trim(coalesce(p_description, '')), '');
  v_features text := nullif(trim(coalesce(p_features, '')), '');
  v_status text := lower(trim(coalesce(p_availability_status, 'available')));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_actor
  FROM public.salespersons
  WHERE auth_user_id = v_uid AND is_active = true;

  IF NOT FOUND OR v_actor.role IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Manager authorization required for property updates' USING ERRCODE = '42501';
  END IF;

  IF p_property_id IS NULL THEN
    RAISE EXCEPTION 'Property ID is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row
  FROM public.properties
  WHERE id = p_property_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Property not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_name = '' OR char_length(v_name) > 200 THEN
    RAISE EXCEPTION 'Property name must be 1-200 characters' USING ERRCODE = '22023';
  END IF;

  IF v_type = '' OR char_length(v_type) > 100 THEN
    RAISE EXCEPTION 'Property type must be 1-100 characters' USING ERRCODE = '22023';
  END IF;

  IF v_loc = '' OR char_length(v_loc) > 200 THEN
    RAISE EXCEPTION 'Location must be 1-200 characters' USING ERRCODE = '22023';
  END IF;

  IF p_price IS NULL OR p_price <= 0 OR p_price > 999999999999.99 THEN
    RAISE EXCEPTION 'Price must be positive and within bounds' USING ERRCODE = '22023';
  END IF;

  IF p_bedrooms IS NOT NULL AND (p_bedrooms < 0 OR p_bedrooms > 50) THEN
    RAISE EXCEPTION 'Bedrooms must be between 0 and 50' USING ERRCODE = '22023';
  END IF;

  IF v_desc IS NOT NULL AND char_length(v_desc) > 4000 THEN
    RAISE EXCEPTION 'Description must be 4000 characters or fewer' USING ERRCODE = '22023';
  END IF;

  IF v_features IS NOT NULL AND char_length(v_features) > 2000 THEN
    RAISE EXCEPTION 'Features must be 2000 characters or fewer' USING ERRCODE = '22023';
  END IF;

  IF v_status NOT IN ('available', 'reserved', 'sold', 'unavailable') THEN
    RAISE EXCEPTION 'Invalid property availability status: %', p_availability_status USING ERRCODE = '22023';
  END IF;

  UPDATE public.properties
  SET
    property_name = v_name,
    property_type = v_type,
    location = v_loc,
    price = round(p_price, 2),
    bedrooms = p_bedrooms,
    description = v_desc,
    features = v_features,
    availability_status = v_status,
    updated_at = now()
  WHERE id = p_property_id
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

-- ============================================================================
-- 9. Site Visits: schedule & update/reschedule (no hard deletes)
-- Lock order: leads -> lead_assignments / site_visits -> properties / salespersons
-- ============================================================================
CREATE OR REPLACE FUNCTION public.crm_schedule_site_visit(
  p_lead_id uuid,
  p_property_id uuid,
  p_scheduled_at timestamptz,
  p_salesperson_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL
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
  v_property public.properties%ROWTYPE;
  v_current_owner_id uuid;
  v_visit_salesperson_id uuid;
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
  v_now timestamptz := now();
  v_row public.site_visits%ROWTYPE;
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

  IF p_lead_id IS NULL OR p_property_id IS NULL OR p_scheduled_at IS NULL THEN
    RAISE EXCEPTION 'Lead, property, and scheduled timestamp are required' USING ERRCODE = '22023';
  END IF;

  IF p_scheduled_at <= v_now THEN
    RAISE EXCEPTION 'Site visit date and time must be in the future' USING ERRCODE = '22023';
  END IF;

  IF v_notes IS NOT NULL AND char_length(v_notes) > 2000 THEN
    RAISE EXCEPTION 'Notes must be 2000 characters or fewer' USING ERRCODE = '22023';
  END IF;

  -- Acquire lead row lock first
  SELECT * INTO v_lead
  FROM public.leads
  WHERE id = p_lead_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_lead.do_not_contact IS TRUE THEN
    RAISE EXCEPTION 'Cannot schedule site visit when Do Not Contact is active' USING ERRCODE = '22023';
  END IF;

  IF v_lead.status IN ('won', 'lost', 'dormant', 'closed') THEN
    RAISE EXCEPTION 'Cannot schedule site visit for a terminal/closed lead' USING ERRCODE = '22023';
  END IF;

  SELECT salesperson_id INTO v_current_owner_id
  FROM public.lead_assignments
  WHERE lead_id = p_lead_id AND unassigned_at IS NULL
  LIMIT 1;

  IF v_actor.role IS DISTINCT FROM 'manager' AND v_current_owner_id IS DISTINCT FROM v_actor.id THEN
    RAISE EXCEPTION 'Only manager or current lead owner may schedule site visits' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_property
  FROM public.properties
  WHERE id = p_property_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Property not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_property.availability_status IS DISTINCT FROM 'available' THEN
    RAISE EXCEPTION 'Site visits can only be scheduled for available properties' USING ERRCODE = '22023';
  END IF;

  IF v_actor.role IS DISTINCT FROM 'manager' THEN
    IF p_salesperson_id IS NOT NULL AND p_salesperson_id IS DISTINCT FROM v_actor.id THEN
      RAISE EXCEPTION 'Salespersons can only schedule visits for themselves' USING ERRCODE = '42501';
    END IF;
    v_visit_salesperson_id := v_actor.id;
  ELSE
    IF p_salesperson_id IS NULL THEN
      v_visit_salesperson_id := coalesce(v_current_owner_id, v_actor.id);
    ELSE
      IF p_salesperson_id IS DISTINCT FROM v_actor.id AND p_salesperson_id IS DISTINCT FROM v_current_owner_id THEN
        RAISE EXCEPTION 'Manager may only assign visit to current lead owner or self' USING ERRCODE = '22023';
      END IF;
      v_visit_salesperson_id := p_salesperson_id;
    END IF;
  END IF;

  -- Always verify the resolved visit salesperson is active (whether selected explicitly or implicitly)
  PERFORM 1
  FROM public.salespersons
  WHERE id = v_visit_salesperson_id AND is_active = true
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected visit salesperson must be an active staff member' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.site_visits (
    lead_id,
    property_id,
    salesperson_id,
    scheduled_at,
    status,
    notes,
    created_at,
    updated_at
  )
  VALUES (
    p_lead_id,
    p_property_id,
    v_visit_salesperson_id,
    p_scheduled_at,
    'scheduled',
    v_notes,
    v_now,
    v_now
  )
  RETURNING * INTO v_row;

  UPDATE public.leads
  SET updated_at = v_now
  WHERE id = p_lead_id;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_update_site_visit(
  p_visit_id uuid,
  p_status text DEFAULT NULL,
  p_scheduled_at timestamptz DEFAULT NULL,
  p_outcome text DEFAULT NULL,
  p_notes text DEFAULT NULL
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
  v_visit public.site_visits%ROWTYPE;
  v_property public.properties%ROWTYPE;
  v_is_owner boolean := false;
  v_target_status text;
  v_scheduled_at timestamptz;
  v_outcome text;
  v_notes text;
  v_started_at timestamptz;
  v_completed_at timestamptz;
  v_is_initiating boolean := false;
  v_is_rescheduling boolean := false;
  v_now timestamptz := now();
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

  IF p_visit_id IS NULL THEN
    RAISE EXCEPTION 'Site visit ID is required' USING ERRCODE = '22023';
  END IF;

  -- Non-locking lookup to standardize lock order: leads -> site_visits -> properties
  SELECT lead_id INTO v_lead_id
  FROM public.site_visits
  WHERE id = p_visit_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Site visit not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_lead
  FROM public.leads
  WHERE id = v_lead_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_visit
  FROM public.site_visits
  WHERE id = p_visit_id AND lead_id = v_lead_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Site visit not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.lead_assignments
    WHERE lead_id = v_lead.id AND salesperson_id = v_actor.id AND unassigned_at IS NULL
  ) INTO v_is_owner;

  IF v_actor.role IS DISTINCT FROM 'manager' THEN
    IF NOT v_is_owner THEN
      RAISE EXCEPTION 'Only manager or current lead owner may update site visits' USING ERRCODE = '42501';
    END IF;
    -- Never allow a new lead owner to silently record/alter another salesperson's visit
    IF v_visit.salesperson_id IS DISTINCT FROM v_actor.id THEN
      RAISE EXCEPTION 'This site visit belongs to another salesperson and requires manager review' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_visit.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Completed or cancelled site visits cannot be modified' USING ERRCODE = '22023';
  END IF;

  v_target_status := lower(trim(coalesce(
    p_status,
    CASE WHEN p_scheduled_at IS NOT NULL THEN 'scheduled' ELSE v_visit.status END
  )));

  IF v_target_status NOT IN ('scheduled', 'ongoing', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid site visit status: %', v_target_status USING ERRCODE = '22023';
  END IF;

  -- Prevent invalid backward status transitions (e.g., ongoing -> scheduled)
  IF v_visit.status = 'ongoing' AND v_target_status = 'scheduled' THEN
    RAISE EXCEPTION 'Ongoing site visits cannot be moved back to scheduled' USING ERRCODE = '22023';
  END IF;

  v_is_initiating := (v_visit.status IN ('scheduled', 'rescheduled') AND v_target_status = 'ongoing');
  v_is_rescheduling := (p_scheduled_at IS NOT NULL);

  IF v_is_rescheduling THEN
    IF v_visit.status NOT IN ('scheduled', 'rescheduled') OR v_target_status IS DISTINCT FROM 'scheduled' THEN
      RAISE EXCEPTION 'Only scheduled visits may be rescheduled' USING ERRCODE = '22023';
    END IF;
    IF p_scheduled_at <= v_now THEN
      RAISE EXCEPTION 'Rescheduled site visit date and time must be in the future' USING ERRCODE = '22023';
    END IF;
    v_scheduled_at := p_scheduled_at;
  ELSE
    v_scheduled_at := v_visit.scheduled_at;
  END IF;

  -- Enforce DNC, terminal lead status, and property availability when rescheduling or initiating.
  -- Legitimate cancellation and completion of existing visits remain permitted.
  IF v_is_initiating OR v_is_rescheduling THEN
    IF v_lead.do_not_contact IS TRUE THEN
      RAISE EXCEPTION 'Cannot initiate or reschedule site visit when Do Not Contact is active' USING ERRCODE = '22023';
    END IF;

    IF v_lead.status IN ('won', 'lost', 'dormant', 'closed') THEN
      RAISE EXCEPTION 'Cannot initiate or reschedule site visit for a terminal/closed lead' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_property
    FROM public.properties
    WHERE id = v_visit.property_id
    FOR SHARE;

    IF NOT FOUND OR v_property.availability_status IS DISTINCT FROM 'available' THEN
      RAISE EXCEPTION 'Cannot initiate or reschedule site visit because property is not available' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_outcome := nullif(trim(coalesce(p_outcome, v_visit.outcome, '')), '');
  IF v_outcome IS NOT NULL AND char_length(v_outcome) > 200 THEN
    RAISE EXCEPTION 'Visit outcome must be 200 characters or fewer' USING ERRCODE = '22023';
  END IF;

  v_notes := CASE WHEN p_notes IS NULL THEN v_visit.notes ELSE nullif(trim(p_notes), '') END;
  IF v_notes IS NOT NULL AND char_length(v_notes) > 2000 THEN
    RAISE EXCEPTION 'Visit notes must be 2000 characters or fewer' USING ERRCODE = '22023';
  END IF;

  v_started_at := v_visit.started_at;
  v_completed_at := v_visit.completed_at;

  IF v_target_status = 'ongoing' THEN
    v_started_at := coalesce(v_visit.started_at, v_now);
    v_completed_at := NULL;
  ELSIF v_target_status = 'completed' THEN
    IF v_outcome IS NULL THEN
      RAISE EXCEPTION 'Outcome is required when completing a site visit' USING ERRCODE = '22023';
    END IF;
    v_started_at := coalesce(v_visit.started_at, v_now);
    v_completed_at := GREATEST(v_now, v_started_at);
  ELSIF v_target_status = 'cancelled' THEN
    v_completed_at := NULL;
  END IF;

  UPDATE public.site_visits
  SET
    status = v_target_status,
    scheduled_at = v_scheduled_at,
    started_at = v_started_at,
    completed_at = v_completed_at,
    outcome = v_outcome,
    notes = v_notes,
    updated_at = v_now
  WHERE id = v_visit.id
  RETURNING * INTO v_visit;

  UPDATE public.leads
  SET updated_at = v_now
  WHERE id = v_lead.id;

  RETURN to_jsonb(v_visit);
END;
$$;

-- ============================================================================
-- Explicit execute permissions (authenticated only; revoke PUBLIC & anon)
-- ============================================================================
REVOKE ALL ON FUNCTION
  public.crm_update_own_availability(text),
  public.crm_assign_lead(uuid, uuid, text),
  public.crm_record_lead_interaction(uuid, text, text, text, text, text, text, timestamptz, text),
  public.crm_update_own_ongoing_activity(uuid, text, text, text, text, timestamptz, text),
  public.crm_update_followup_status(uuid, text, text),
  public.crm_update_lead_status(uuid, text, boolean),
  public.crm_start_staff_activity(text, text),
  public.crm_update_staff_activity(uuid, text, text),
  public.crm_create_property(text, text, text, numeric, integer, text, text, text),
  public.crm_update_property(uuid, text, text, text, numeric, integer, text, text, text),
  public.crm_schedule_site_visit(uuid, uuid, timestamptz, uuid, text),
  public.crm_update_site_visit(uuid, text, timestamptz, text, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.crm_update_own_availability(text),
  public.crm_assign_lead(uuid, uuid, text),
  public.crm_record_lead_interaction(uuid, text, text, text, text, text, text, timestamptz, text),
  public.crm_update_own_ongoing_activity(uuid, text, text, text, text, timestamptz, text),
  public.crm_update_followup_status(uuid, text, text),
  public.crm_update_lead_status(uuid, text, boolean),
  public.crm_start_staff_activity(text, text),
  public.crm_update_staff_activity(uuid, text, text),
  public.crm_create_property(text, text, text, numeric, integer, text, text, text),
  public.crm_update_property(uuid, text, text, text, numeric, integer, text, text, text),
  public.crm_schedule_site_visit(uuid, uuid, timestamptz, uuid, text),
  public.crm_update_site_visit(uuid, text, timestamptz, text, text)
TO authenticated;

COMMIT;
