-- Leave historical failures undated: creation time is not a safe cooldown anchor.
ALTER TABLE public.broadcast_recipients ADD COLUMN IF NOT EXISTS failed_at timestamptz;

CREATE OR REPLACE FUNCTION public.stamp_broadcast_failure()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  -- A retry may fail again without an intermediate status change.
  IF NEW.status = 'failed' THEN
    NEW.failed_at := statement_timestamp();
  ELSE
    NEW.failed_at := NULL;
    NEW.meta_error_code := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS stamp_broadcast_failure ON public.broadcast_recipients;
CREATE TRIGGER stamp_broadcast_failure
BEFORE INSERT OR UPDATE OF status ON public.broadcast_recipients
FOR EACH ROW EXECUTE FUNCTION public.stamp_broadcast_failure();
