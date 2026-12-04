-- V70: A ticket with a refund in progress cannot be checked in (2026-12 review,
-- PAY-P2-2). Previously the ticket stayed VALID until the refund finalised, so a
-- buyer could attend and still be refunded. The scan is logged as REFUND_PENDING.
ALTER TABLE ticket_check_ins DROP CONSTRAINT IF EXISTS ticket_check_ins_scan_result_check;
ALTER TABLE ticket_check_ins ADD CONSTRAINT ticket_check_ins_scan_result_check
    CHECK (scan_result IN ('VALID','ALREADY_CHECKED_IN','INVALID','REFUNDED',
        'CANCELLED','EXPIRED','TRANSFERRED','REFUND_PENDING'));
