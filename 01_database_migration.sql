-- Run in Supabase SQL Editor as database owner. Existing CRM required.
BEGIN;
ALTER TABLE public.salespersons ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'salesperson' CHECK (role IN ('manager','salesperson')),
 ADD COLUMN IF NOT EXISTS auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
 ADD COLUMN IF NOT EXISTS availability_status text NOT NULL DEFAULT 'unknown' CHECK (availability_status IN ('unknown','available','with_customer','at_site_visit','on_break','unavailable')),
 ADD COLUMN IF NOT EXISTS availability_updated_at timestamptz;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS do_not_contact boolean NOT NULL DEFAULT false;
ALTER TABLE public.lead_activities ADD COLUMN IF NOT EXISTS activity_type text NOT NULL DEFAULT 'interaction',
 ADD COLUMN IF NOT EXISTS activity_status text NOT NULL DEFAULT 'completed' CHECK (activity_status IN ('ongoing','completed','cancelled')),
 ADD COLUMN IF NOT EXISTS started_at timestamptz,
 ADD COLUMN IF NOT EXISTS completed_at timestamptz,
 ADD COLUMN IF NOT EXISTS followup_status text NOT NULL DEFAULT 'none' CHECK (followup_status IN ('none','pending','completed','cancelled'));
UPDATE public.lead_activities SET activity_type='repeat_enquiry' WHERE contact_method='inbound_enquiry';
UPDATE public.lead_activities SET completed_at=created_at WHERE activity_status='completed' AND completed_at IS NULL;
CREATE TABLE IF NOT EXISTS public.staff_activities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salesperson_id uuid NOT NULL REFERENCES public.salespersons(id),
 activity_type text NOT NULL, description text NOT NULL, status text NOT NULL DEFAULT 'ongoing' CHECK(status IN ('ongoing','completed','cancelled')),
 started_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), CHECK(completed_at IS NULL OR completed_at>=started_at));
CREATE TABLE IF NOT EXISTS public.properties (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), property_name text NOT NULL, property_type text NOT NULL, location text NOT NULL,
 price numeric(14,2) NOT NULL CHECK(price>0), bedrooms integer CHECK(bedrooms>=0), description text, features text,
 availability_status text NOT NULL DEFAULT 'available' CHECK(availability_status IN ('available','reserved','sold','unavailable')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.site_visits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid NOT NULL REFERENCES public.leads(id), property_id uuid NOT NULL REFERENCES public.properties(id),
 salesperson_id uuid NOT NULL REFERENCES public.salespersons(id), scheduled_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','ongoing','completed','cancelled','rescheduled')),
 started_at timestamptz, completed_at timestamptz, outcome text, notes text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), CHECK(completed_at IS NULL OR started_at IS NULL OR completed_at>=started_at));
ALTER TABLE public.notification_failures ALTER COLUMN lead_id DROP NOT NULL;
-- Preserve historical reminder types; extend allowed values without deleting logs.
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT conname FROM pg_constraint WHERE conrelid='public.reminder_logs'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%reminder_type%' LOOP
 EXECUTE format('ALTER TABLE public.reminder_logs DROP CONSTRAINT %I',r.conname); END LOOP;
END $$;
ALTER TABLE public.reminder_logs ADD CONSTRAINT crm_reminder_type_check CHECK(reminder_type IN ('assignment_overdue','first_contact_overdue','first_contact_escalation','first_contact_review','followup_upcoming','followup_overdue','followup_escalation','site_visit_upcoming','site_visit_review'));
CREATE UNIQUE INDEX IF NOT EXISTS one_active_assignment_per_lead ON public.lead_assignments(lead_id) WHERE unassigned_at IS NULL;
CREATE INDEX IF NOT EXISTS crm_followup_due_idx ON public.lead_activities(next_action_due_at) WHERE followup_status='pending';
CREATE INDEX IF NOT EXISTS crm_visit_due_idx ON public.site_visits(scheduled_at) WHERE status='scheduled';
CREATE INDEX IF NOT EXISTS crm_staff_activity_idx ON public.staff_activities(salesperson_id,started_at);
-- RLS: deny direct browser access until role policies are installed in phase 2.
ALTER TABLE public.staff_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_visits ENABLE ROW LEVEL SECURITY;
COMMIT;
-- Verify all ten tables and new columns.
SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position;
