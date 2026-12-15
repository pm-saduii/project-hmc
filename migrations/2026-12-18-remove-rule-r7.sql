-- R7 "Budget Control waiting" sent to the retired roles am/director, so it never reached anyone.
-- Budget reports are reviewed/approved by the Project Advisor in the app; the rule is dropped.
DELETE FROM notification_rules WHERE id = 'R7';
