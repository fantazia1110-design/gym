-- 0003_immutability_triggers.sql
-- Database-enforced protection against silent edits/deletes of audit, financial and historical records.

-- 1) Pure append-only tables (no UPDATE, no DELETE for any application role).
CREATE TRIGGER trg_audit_logs_no_update BEFORE UPDATE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END;

CREATE TRIGGER trg_audit_logs_no_delete BEFORE DELETE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END;

CREATE TRIGGER trg_schema_migrations_no_update BEFORE UPDATE ON schema_migrations
BEGIN SELECT RAISE(ABORT, 'schema_migrations is append-only'); END;

CREATE TRIGGER trg_schema_migrations_no_delete BEFORE DELETE ON schema_migrations
BEGIN SELECT RAISE(ABORT, 'schema_migrations is append-only'); END;

CREATE TRIGGER trg_payments_no_update BEFORE UPDATE ON payments
BEGIN SELECT RAISE(ABORT, 'payments cannot be modified; post a reversal payment'); END;

CREATE TRIGGER trg_payments_no_delete BEFORE DELETE ON payments
BEGIN SELECT RAISE(ABORT, 'payments cannot be deleted; post a reversal payment'); END;

CREATE TRIGGER trg_cash_tx_posted_no_update BEFORE UPDATE ON cash_transactions
WHEN OLD.status = 'posted'
BEGIN SELECT RAISE(ABORT, 'posted cash_transactions cannot be modified; post a reversal entry'); END;

CREATE TRIGGER trg_cash_tx_pending_guard BEFORE UPDATE ON cash_transactions
WHEN OLD.status = 'pending_approval' AND (
  NEW.status NOT IN ('posted', 'rejected')
  OR NEW.id <> OLD.id OR NEW.entry_no <> OLD.entry_no
  OR NEW.cashbox_id <> OLD.cashbox_id
  OR NEW.direction <> OLD.direction
  OR NEW.entry_kind <> OLD.entry_kind
  OR NEW.amount_minor <> OLD.amount_minor
  OR NEW.signed_amount_minor <> OLD.signed_amount_minor
  OR NEW.currency_code <> OLD.currency_code
  OR NEW.source_type <> OLD.source_type
  OR coalesce(NEW.source_id, '') <> coalesce(OLD.source_id, '')
  OR coalesce(NEW.transfer_group_id, '') <> coalesce(OLD.transfer_group_id, '')
  OR coalesce(NEW.reverses_id, '') <> coalesce(OLD.reverses_id, '')
  OR (NEW.status = 'posted' AND (NEW.approved_by IS NULL OR NEW.approved_at IS NULL))
)
BEGIN SELECT RAISE(ABORT, 'pending cash transaction may only be approved or rejected without amount changes'); END;

CREATE TRIGGER trg_cash_tx_no_delete BEFORE DELETE ON cash_transactions
BEGIN SELECT RAISE(ABORT, 'cash_transactions cannot be deleted'); END;

CREATE TRIGGER trg_cash_tx_reversal_insert_guard BEFORE INSERT ON cash_transactions
WHEN NEW.reverses_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM cash_transactions o
  WHERE o.id = NEW.reverses_id
    AND o.status = 'posted'
    AND o.cashbox_id = NEW.cashbox_id
    AND o.amount_minor = NEW.amount_minor
    AND o.direction <> NEW.direction
    AND o.currency_code = NEW.currency_code
    AND o.reverses_id IS NULL
)
BEGIN SELECT RAISE(ABORT, 'invalid cash transaction reversal target'); END;

CREATE TRIGGER trg_payment_reversal_insert_guard BEFORE INSERT ON payments
WHEN NEW.reverses_payment_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM payments o
  WHERE o.id = NEW.reverses_payment_id
    AND o.amount_minor = NEW.amount_minor
    AND o.direction <> NEW.direction
    AND o.cashbox_id = NEW.cashbox_id
    AND o.currency_code = NEW.currency_code
    AND o.reverses_payment_id IS NULL
)
BEGIN SELECT RAISE(ABORT, 'invalid payment reversal target'); END;

CREATE TRIGGER trg_inventory_movements_no_update BEFORE UPDATE ON inventory_movements
BEGIN SELECT RAISE(ABORT, 'inventory_movements is append-only; post a compensating movement'); END;

CREATE TRIGGER trg_inventory_movements_no_delete BEFORE DELETE ON inventory_movements
BEGIN SELECT RAISE(ABORT, 'inventory_movements is append-only'); END;

CREATE TRIGGER trg_idempotency_no_update BEFORE UPDATE ON idempotency_keys
BEGIN SELECT RAISE(ABORT, 'idempotency_keys is append-only'); END;

CREATE TRIGGER trg_idempotency_no_delete BEFORE DELETE ON idempotency_keys
BEGIN SELECT RAISE(ABORT, 'idempotency_keys is append-only'); END;

CREATE TRIGGER trg_setting_history_no_update BEFORE UPDATE ON setting_history
BEGIN SELECT RAISE(ABORT, 'setting_history is append-only'); END;

CREATE TRIGGER trg_setting_history_no_delete BEFORE DELETE ON setting_history
BEGIN SELECT RAISE(ABORT, 'setting_history is append-only'); END;

CREATE TRIGGER trg_rule_history_no_update BEFORE UPDATE ON business_rule_history
BEGIN SELECT RAISE(ABORT, 'business_rule_history is append-only'); END;

CREATE TRIGGER trg_rule_history_no_delete BEFORE DELETE ON business_rule_history
BEGIN SELECT RAISE(ABORT, 'business_rule_history is append-only'); END;

CREATE TRIGGER trg_membership_events_no_update BEFORE UPDATE ON membership_events
BEGIN SELECT RAISE(ABORT, 'membership_events is append-only'); END;

CREATE TRIGGER trg_membership_events_no_delete BEFORE DELETE ON membership_events
BEGIN SELECT RAISE(ABORT, 'membership_events is append-only'); END;

CREATE TRIGGER trg_attendance_attempts_no_update BEFORE UPDATE ON attendance_attempts
BEGIN SELECT RAISE(ABORT, 'attendance_attempts is append-only'); END;

CREATE TRIGGER trg_attendance_attempts_no_delete BEFORE DELETE ON attendance_attempts
BEGIN SELECT RAISE(ABORT, 'attendance_attempts is append-only'); END;

CREATE TRIGGER trg_member_merge_no_update BEFORE UPDATE ON member_merge_records
BEGIN SELECT RAISE(ABORT, 'member_merge_records is append-only'); END;

CREATE TRIGGER trg_member_merge_no_delete BEFORE DELETE ON member_merge_records
BEGIN SELECT RAISE(ABORT, 'member_merge_records is append-only'); END;

CREATE TRIGGER trg_message_logs_no_update BEFORE UPDATE ON message_logs
BEGIN SELECT RAISE(ABORT, 'message_logs is append-only'); END;

CREATE TRIGGER trg_message_logs_no_delete BEFORE DELETE ON message_logs
BEGIN SELECT RAISE(ABORT, 'message_logs is append-only'); END;

CREATE TRIGGER trg_system_events_no_update BEFORE UPDATE ON system_events
BEGIN SELECT RAISE(ABORT, 'system_events is append-only'); END;

CREATE TRIGGER trg_system_events_no_delete BEFORE DELETE ON system_events
BEGIN SELECT RAISE(ABORT, 'system_events is append-only'); END;

-- 2) Posted invoices: priced fields are immutable; historical invoices cannot be deleted.
CREATE TRIGGER trg_invoices_no_delete BEFORE DELETE ON invoices
WHEN OLD.status <> 'draft'
BEGIN SELECT RAISE(ABORT, 'posted invoices cannot be deleted; void or reverse instead'); END;

CREATE TRIGGER trg_invoices_posted_amounts_immutable BEFORE UPDATE ON invoices
WHEN OLD.status <> 'draft' AND (
  NEW.subtotal_minor <> OLD.subtotal_minor
  OR NEW.discount_minor <> OLD.discount_minor
  OR NEW.tax_minor <> OLD.tax_minor
  OR NEW.total_minor <> OLD.total_minor
  OR NEW.currency_code <> OLD.currency_code
  OR NEW.kind <> OLD.kind
  OR NEW.direction <> OLD.direction
  OR NEW.invoice_no <> OLD.invoice_no
  OR coalesce(NEW.reference_type, '') <> coalesce(OLD.reference_type, '')
  OR coalesce(NEW.reference_id, '') <> coalesce(OLD.reference_id, '')
  OR NEW.paid_minor < 0 OR NEW.paid_minor > NEW.total_minor
  OR (OLD.status = 'void' AND NEW.status <> 'void')
)
BEGIN SELECT RAISE(ABORT, 'posted invoice amounts and identity cannot be modified'); END;

CREATE TRIGGER trg_invoice_items_lock_update BEFORE UPDATE ON invoice_items
WHEN EXISTS (SELECT 1 FROM invoices i WHERE i.id = OLD.invoice_id AND i.status <> 'draft')
BEGIN SELECT RAISE(ABORT, 'items of a posted invoice cannot be modified'); END;

CREATE TRIGGER trg_invoice_items_lock_delete BEFORE DELETE ON invoice_items
WHEN EXISTS (SELECT 1 FROM invoices i WHERE i.id = OLD.invoice_id AND i.status <> 'draft')
BEGIN SELECT RAISE(ABORT, 'items of a posted invoice cannot be deleted'); END;

CREATE TRIGGER trg_sale_items_no_update BEFORE UPDATE ON sale_items
WHEN NEW.quantity_milli < OLD.returned_milli OR NEW.returned_milli < OLD.returned_milli
  OR NEW.unit_price_minor <> OLD.unit_price_minor OR NEW.line_total_minor <> OLD.line_total_minor
  OR NEW.product_id <> OLD.product_id OR NEW.quantity_milli <> OLD.quantity_milli
BEGIN SELECT RAISE(ABORT, 'sale item pricing is immutable; only returned quantity may increase'); END;

CREATE TRIGGER trg_sale_items_no_delete BEFORE DELETE ON sale_items
BEGIN SELECT RAISE(ABORT, 'sale_items cannot be deleted'); END;

-- 3) Referential history guards: archive instead of destructive delete.
CREATE TRIGGER trg_members_history_no_delete BEFORE DELETE ON members
WHEN EXISTS (SELECT 1 FROM memberships m WHERE m.member_id = OLD.id)
  OR EXISTS (SELECT 1 FROM payments p WHERE p.member_id = OLD.id)
  OR EXISTS (SELECT 1 FROM attendance a WHERE a.member_id = OLD.id)
  OR EXISTS (SELECT 1 FROM invoices i WHERE i.member_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'member has historical records; archive instead of delete'); END;

CREATE TRIGGER trg_users_history_no_delete BEFORE DELETE ON users
WHEN EXISTS (SELECT 1 FROM audit_logs a WHERE a.actor_user_id = OLD.id)
  OR EXISTS (SELECT 1 FROM cash_transactions c WHERE c.created_by = OLD.id)
  OR EXISTS (SELECT 1 FROM payments p WHERE p.created_by = OLD.id)
BEGIN SELECT RAISE(ABORT, 'user has historical activity; disable/archive instead of delete'); END;

CREATE TRIGGER trg_gym_profile_no_delete BEFORE DELETE ON gym_profile
BEGIN SELECT RAISE(ABORT, 'gym_profile singleton cannot be deleted'); END;

CREATE TRIGGER trg_system_roles_no_delete BEFORE DELETE ON roles
WHEN OLD.is_system = 1
BEGIN SELECT RAISE(ABORT, 'system roles cannot be deleted'); END;

CREATE TRIGGER trg_base_currency_no_delete BEFORE DELETE ON currencies
WHEN OLD.is_base = 1
BEGIN SELECT RAISE(ABORT, 'base currency cannot be deleted'); END;
