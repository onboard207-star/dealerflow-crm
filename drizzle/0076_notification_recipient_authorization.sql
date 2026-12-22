-- R44-01: allow only the restricted application role to invoke the
-- SECURITY DEFINER recipient-authorization helper used by notification
-- triggers and the team communication provider.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dealerflow_app') THEN
    RAISE EXCEPTION 'dealerflow_app role is required before notification authorization migration';
  END IF;
END
$$;

REVOKE ALL ON FUNCTION public.notification_recipient_is_active(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notification_recipient_is_active(text, text, text) TO dealerflow_app;
