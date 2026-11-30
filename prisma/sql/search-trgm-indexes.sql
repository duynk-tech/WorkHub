-- Index tìm kiếm mờ (ILIKE '%...%') cho các ô search chính.
-- Prisma chưa khai được GIN trigram trong schema, nên chạy tay một lần trên DB:
--   psql "$DATABASE_URL" -f prisma/sql/search-trgm-indexes.sql
-- Câu lệnh idempotent, chạy lại không sao.
--
-- pg_trgm nằm ở schema `extensions` (không để ở public: Supabase Advisor cảnh báo "Extension in Public").
-- DB cũ đã cài ở public thì chuyển sang; index cũ vẫn dùng được vì gắn theo OID, không theo tên schema.
-- Không chuyển được (thiếu quyền) thì chỉ báo NOTICE, không làm hỏng bản build.
CREATE SCHEMA IF NOT EXISTS extensions;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    CREATE EXTENSION pg_trgm WITH SCHEMA extensions;
  ELSIF EXISTS (
    SELECT 1 FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'pg_trgm' AND n.nspname = 'public'
  ) THEN
    BEGIN
      ALTER EXTENSION pg_trgm SET SCHEMA extensions;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Không chuyển được pg_trgm sang schema extensions: %', SQLERRM;
    END;
  END IF;
END $$;
-- gin_trgm_ops tìm được dù pg_trgm đang ở schema nào
SET search_path = public, extensions;

CREATE INDEX IF NOT EXISTS "Customer_name_trgm_idx"  ON "Customer" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Customer_phone_trgm_idx" ON "Customer" USING gin ("phone" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Task_title_trgm_idx"     ON "Task"     USING gin ("title" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "CustomerOrder_orderCode_trgm_idx" ON "CustomerOrder" USING gin ("orderCode" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "CustomerQuotation_quoteCode_trgm_idx" ON "CustomerQuotation" USING gin ("quoteCode" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "InventoryItem_name_trgm_idx" ON "InventoryItem" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "InventoryItem_itemCode_trgm_idx" ON "InventoryItem" USING gin ("itemCode" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "ServiceTicket_title_trgm_idx" ON "ServiceTicket" USING gin ("title" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Employee_fullName_trgm_idx" ON "Employee" USING gin ("fullName" gin_trgm_ops);
