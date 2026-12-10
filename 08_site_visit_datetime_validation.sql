-- 08_site_visit_datetime_validation.sql
-- Minimal, non-destructive, idempotent migration updating only
-- public.crm_schedule_site_visit and public.crm_update_site_visit
-- to enforce future timestamps on scheduling and rescheduling while
-- preserving historical visit completion, initiation, and cancellation.
--
-- Review and run manually in the Supabase SQL Editor after 07a_business_operations.sql.

BEGIN;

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

REVOKE ALL ON FUNCTION
  public.crm_schedule_site_visit(uuid, uuid, timestamptz, uuid, text),
  public.crm_update_site_visit(uuid, text, timestamptz, text, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.crm_schedule_site_visit(uuid, uuid, timestamptz, uuid, text),
  public.crm_update_site_visit(uuid, text, timestamptz, text, text)
TO authenticated;

COMMIT;
