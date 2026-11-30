-- Khoá quyền truy cập trực tiếp vào bảng qua Supabase Data API (anon / authenticated).
-- Ứng dụng đọc/ghi bằng Prisma với role sở hữu bảng nên không bị ảnh hưởng: RLS không áp dụng
-- cho chủ bảng khi KHÔNG dùng FORCE. Script dừng và hoàn tác nếu điều đó không đúng.
-- Chạy lại nhiều lần được. Không đụng schema realtime, storage, auth.
DO $$
DECLARE
  rel record;
  api_role text;
BEGIN
  -- Chờ khoá tối đa 5 giây rồi huỷ, để không làm nghẽn hệ thống đang chạy
  PERFORM set_config('lock_timeout', '5s', true);

  IF EXISTS (
    SELECT 1 FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'S')
      AND NOT pg_has_role(current_user, c.relowner, 'USAGE')
      -- Đối tượng do extension tạo (vd. PostGIS) thuộc role khác, được kiểm tra riêng bên dưới
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
  ) THEN
    RAISE EXCEPTION 'Có bảng hoặc sequence trong schema public không thuộc role %, dừng để tránh khoá nhầm', current_user;
  END IF;

  FOR rel IN
    SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
  LOOP
    IF rel.relforcerowsecurity THEN
      RAISE EXCEPTION 'Bảng % đang bật FORCE RLS, ứng dụng sẽ không đọc được', rel.relname;
    END IF;
    IF NOT rel.relrowsecurity THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', rel.relname);
    END IF;
  END LOOP;

  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    -- Database thử nghiệm không phải Supabase thì không có hai role này
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role);
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', api_role);
    EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', api_role);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', api_role);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', api_role);
  END LOOP;
END
$$;
