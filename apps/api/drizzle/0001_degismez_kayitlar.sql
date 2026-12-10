-- Geçmişi koruyan tetikleyiciler. Uygulama kodunda hata olsa bile bu satırlar değişmez.

CREATE FUNCTION reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% tablosundaki kayıtlar değiştirilemez ve silinemez', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION reject_change();
--> statement-breakpoint
CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION reject_change();
--> statement-breakpoint
CREATE TRIGGER theme_versions_immutable BEFORE UPDATE OR DELETE ON theme_versions
  FOR EACH ROW EXECUTE FUNCTION reject_change();
--> statement-breakpoint
CREATE TRIGGER application_status_history_immutable BEFORE UPDATE OR DELETE ON application_status_history
  FOR EACH ROW EXECUTE FUNCTION reject_change();
--> statement-breakpoint
CREATE TRIGGER earning_adjustments_immutable BEFORE UPDATE OR DELETE ON earning_adjustments
  FOR EACH ROW EXECUTE FUNCTION reject_change();
--> statement-breakpoint
CREATE TRIGGER attendance_changes_immutable BEFORE UPDATE OR DELETE ON attendance_changes
  FOR EACH ROW EXECUTE FUNCTION reject_change();
--> statement-breakpoint
CREATE TRIGGER event_archives_immutable BEFORE UPDATE OR DELETE ON event_archives
  FOR EACH ROW EXECUTE FUNCTION reject_change();
--> statement-breakpoint

-- Onaylanan hakedişin süresi, tarifesi ve tutarı sabittir; düzeltme earning_adjustments'a yazılır.
CREATE FUNCTION protect_approved_earning() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Onaylı hakediş silinemez' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status = 'pending'
     OR (OLD.status = 'paid' AND NEW.status <> 'paid')
     OR (NEW.user_id, NEW.training_staff_id, NEW.event_id, NEW.approved_minutes, NEW.hourly_rate_kurus, NEW.amount_kurus)
        IS DISTINCT FROM
        (OLD.user_id, OLD.training_staff_id, OLD.event_id, OLD.approved_minutes, OLD.hourly_rate_kurus, OLD.amount_kurus)
  THEN
    RAISE EXCEPTION 'Onaylı hakediş değiştirilemez, düzeltme kaydı eklenmeli' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER earnings_protect_approved BEFORE UPDATE OR DELETE ON earnings
  FOR EACH ROW WHEN (OLD.status <> 'pending') EXECUTE FUNCTION protect_approved_earning();
