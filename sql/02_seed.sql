USE classmonitor_qa;

-- Idempotent seed for automation DB tests (safe to re-run).
DELETE FROM batches;
DELETE FROM orders;
DELETE FROM subscriptions;
DELETE FROM crm_leads;
DELETE FROM demo_enquiries;

INSERT INTO crm_leads (phone, parent_name, email, call_status, package_name, amount) VALUES
  ('8556007755', 'Test automation', 'automation@classmonitor.com', 'Sale', 'Public Speaking - 30 Sessions', 1200.00),
  ('8319779122', 'Teacher Portal QA', 'teacher.qa@classmonitor.com', 'Fresh', NULL, NULL),
  ('9000000001', 'Duplicate Demo Parent', 'demo1@classmonitor.com', 'Demo', 'Demo Checking', 0.00);

INSERT INTO subscriptions (phone, student_name, package_name, package_id, amount, status, source) VALUES
  ('8556007755', 'Child automation', 'Public Speaking - 30 Sessions', 63, 1200.00, 'active', 'buy_offline'),
  ('9000000001', 'Demo Child', 'Demo Checking', 103, 0.00, 'pending', 'demo');

SET @sub_id := (SELECT id FROM subscriptions WHERE phone = '8556007755' LIMIT 1);

INSERT INTO orders (order_code, phone, package_name, amount, status) VALUES
  ('ORD-QA-1001', '8556007755', 'Public Speaking - 30 Sessions', 1200.00, 'confirmed'),
  ('ORD-QA-1002', '9000000001', 'Demo Checking', 0.00, 'draft');

INSERT INTO batches (subscription_id, package_name, start_date, teacher_id, teacher_name, status, remark) VALUES
  (@sub_id, 'Public Speaking - 30 Sessions', DATE_ADD(CURDATE(), INTERVAL 4 DAY), 157, 'Avible Teacher', 'scheduled', 'automation'),
  (@sub_id, 'Public Speaking - 30 Sessions', DATE_ADD(CURDATE(), INTERVAL 11 DAY), NULL, NULL, 'unassigned', 'awaiting teacher');

INSERT INTO demo_enquiries (phone, parent_name, email, child_age, package_name, request_type, status) VALUES
  ('9111222333', 'Demo Parent', 'parent@classmonitor.com', 6, 'Demo Checking', 'manual', 'registered'),
  ('9000000001', 'Duplicate Demo Parent', 'demo1@classmonitor.com', 7, 'Demo Checking', 'auto', 'registered');
