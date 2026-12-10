-- Satır tetikleyicileri TRUNCATE'te çalışmaz; geçmiş tabloları toplu komuta karşı da korunur.
DO $$
DECLARE
  protected text;
BEGIN
  FOREACH protected IN ARRAY ARRAY[
    'theme_versions', 'application_status_history', 'earning_adjustments',
    'attendance_changes', 'event_archives', 'earnings'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION reject_change()',
      protected || '_no_truncate', protected
    );
  END LOOP;
END;
$$;
--> statement-breakpoint

-- Onaylı hakedişte tutarın yanında kimin, ne zaman onayladığı da sabittir. Ödenen kaydın ödeme tarihi de değişmez.
CREATE OR REPLACE FUNCTION protect_approved_earning() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Onaylı hakediş silinemez' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status = 'pending'
     OR (OLD.status = 'paid' AND (NEW.status, NEW.paid_at) IS DISTINCT FROM (OLD.status, OLD.paid_at))
     OR (NEW.user_id, NEW.training_staff_id, NEW.event_id, NEW.planned_minutes, NEW.approved_minutes,
         NEW.hourly_rate_kurus, NEW.amount_kurus, NEW.approved_by, NEW.approved_at)
        IS DISTINCT FROM
        (OLD.user_id, OLD.training_staff_id, OLD.event_id, OLD.planned_minutes, OLD.approved_minutes,
         OLD.hourly_rate_kurus, OLD.amount_kurus, OLD.approved_by, OLD.approved_at)
  THEN
    RAISE EXCEPTION 'Onaylı hakediş değiştirilemez, düzeltme kaydı eklenmeli' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
