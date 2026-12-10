-- Run after migration 01. Creates restricted access and demo inventory.
BEGIN;
CREATE OR REPLACE FUNCTION public.crm_staff_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT id FROM public.salespersons WHERE auth_user_id=auth.uid() AND is_active LIMIT 1 $$;
CREATE OR REPLACE FUNCTION public.crm_is_manager() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT EXISTS(SELECT 1 FROM public.salespersons WHERE auth_user_id=auth.uid() AND is_active AND role='manager') $$;
CREATE OR REPLACE FUNCTION public.crm_can_access_lead(p_lead uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public.crm_is_manager() OR EXISTS(SELECT 1 FROM public.lead_assignments WHERE lead_id=p_lead AND salesperson_id=public.crm_staff_id() AND unassigned_at IS NULL) $$;
REVOKE ALL ON FUNCTION public.crm_staff_id(), public.crm_is_manager(), public.crm_can_access_lead(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.crm_staff_id(), public.crm_is_manager(), public.crm_can_access_lead(uuid) TO authenticated;
-- Replace policies on CRM tables only; service role remains available to trusted backend.
DO $$ DECLARE t text; p record; BEGIN
 FOREACH t IN ARRAY ARRAY['customers','leads','salespersons','lead_assignments','lead_activities','staff_activities','properties','site_visits','reminder_logs','notification_failures'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 FOR p IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename=t LOOP EXECUTE format('DROP POLICY %I ON public.%I',p.policyname,t); END LOOP;
 EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated',t);
 EXECUTE format('GRANT SELECT ON public.%I TO authenticated',t);
 END LOOP;
END $$;
CREATE POLICY crm_staff_read ON public.salespersons FOR SELECT TO authenticated USING(public.crm_is_manager() OR id=public.crm_staff_id());
CREATE POLICY crm_leads_read ON public.leads FOR SELECT TO authenticated USING(public.crm_can_access_lead(id));
CREATE POLICY crm_customers_read ON public.customers FOR SELECT TO authenticated USING(public.crm_is_manager() OR EXISTS(SELECT 1 FROM public.leads l WHERE l.customer_id=customers.id AND public.crm_can_access_lead(l.id)));
CREATE POLICY crm_assignments_read ON public.lead_assignments FOR SELECT TO authenticated USING(public.crm_is_manager() OR salesperson_id=public.crm_staff_id());
CREATE POLICY crm_activities_read ON public.lead_activities FOR SELECT TO authenticated USING(public.crm_can_access_lead(lead_id) OR salesperson_id=public.crm_staff_id());
CREATE POLICY crm_general_read ON public.staff_activities FOR SELECT TO authenticated USING(public.crm_is_manager() OR salesperson_id=public.crm_staff_id());
CREATE POLICY crm_properties_read ON public.properties FOR SELECT TO authenticated USING(public.crm_staff_id() IS NOT NULL);
CREATE POLICY crm_visits_read ON public.site_visits FOR SELECT TO authenticated USING(public.crm_can_access_lead(lead_id) OR salesperson_id=public.crm_staff_id());
CREATE POLICY crm_reminders_read ON public.reminder_logs FOR SELECT TO authenticated USING(public.crm_is_manager() OR salesperson_id=public.crm_staff_id());
CREATE POLICY crm_failures_read ON public.notification_failures FOR SELECT TO authenticated USING(public.crm_is_manager());
-- Staff may update only their own availability, never their role or auth mapping.
GRANT UPDATE(availability_status,availability_updated_at) ON public.salespersons TO authenticated;
CREATE POLICY crm_availability_write ON public.salespersons FOR UPDATE TO authenticated USING(id=public.crm_staff_id()) WITH CHECK(id=public.crm_staff_id());
-- Other mutations must use authorized server operations; no broad browser writes.
INSERT INTO public.salespersons(full_name,role,availability_status) SELECT 'Demo Manager','manager','unknown' WHERE NOT EXISTS(SELECT 1 FROM public.salespersons WHERE role='manager');
INSERT INTO public.properties(property_name,property_type,location,price,bedrooms,description)
SELECT v.* FROM (VALUES ('Demo Villa A','Villa','Kozhikode',9500000,3,'Synthetic portfolio listing'),('Demo Apartment B','Apartment','Malappuram',5500000,2,'Synthetic portfolio listing'),('Demo Plot C','Residential Plot','Kozhikode',4500000,NULL,'Synthetic portfolio listing')) v(name,type,location,price,bedrooms,description)
WHERE NOT EXISTS(SELECT 1 FROM public.properties p WHERE p.property_name=v.name);
COMMIT;
SELECT id,full_name,role,auth_user_id FROM public.salespersons ORDER BY role,full_name;
