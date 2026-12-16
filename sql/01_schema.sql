-- ClassMonitor QA schema for local / staging-replica database testing.
-- Safe sample tables only — not a dump of production.

CREATE DATABASE IF NOT EXISTS classmonitor_qa
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE classmonitor_qa;

CREATE TABLE IF NOT EXISTS crm_leads (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  phone         VARCHAR(15) NOT NULL,
  parent_name   VARCHAR(120) NULL,
  email         VARCHAR(160) NULL,
  call_status   VARCHAR(40) NOT NULL DEFAULT 'Fresh',
  package_name  VARCHAR(160) NULL,
  amount        DECIMAL(12,2) NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_crm_leads_phone (phone),
  KEY idx_crm_leads_status (call_status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS subscriptions (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  phone           VARCHAR(15) NOT NULL,
  student_name    VARCHAR(120) NOT NULL,
  package_name    VARCHAR(160) NOT NULL,
  package_id      INT NULL,
  amount          DECIMAL(12,2) NOT NULL DEFAULT 0,
  status          VARCHAR(40) NOT NULL DEFAULT 'active',
  source          VARCHAR(40) NOT NULL DEFAULT 'buy_offline',
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_subscriptions_phone (phone),
  KEY idx_subscriptions_status (status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orders (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_code      VARCHAR(40) NOT NULL,
  phone           VARCHAR(15) NOT NULL,
  package_name    VARCHAR(160) NOT NULL,
  amount          DECIMAL(12,2) NOT NULL DEFAULT 0,
  status          VARCHAR(40) NOT NULL DEFAULT 'confirmed',
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_orders_code (order_code),
  KEY idx_orders_phone (phone),
  KEY idx_orders_status (status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS batches (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  subscription_id BIGINT UNSIGNED NULL,
  package_name    VARCHAR(160) NOT NULL,
  start_date      DATE NOT NULL,
  teacher_id      INT NULL,
  teacher_name    VARCHAR(120) NULL,
  status          VARCHAR(40) NOT NULL DEFAULT 'scheduled',
  remark          VARCHAR(255) NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_batches_status (status),
  KEY idx_batches_teacher (teacher_id),
  CONSTRAINT fk_batches_subscription
    FOREIGN KEY (subscription_id) REFERENCES subscriptions(id)
    ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS demo_enquiries (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  phone           VARCHAR(15) NOT NULL,
  parent_name     VARCHAR(120) NOT NULL,
  email           VARCHAR(160) NULL,
  child_age       INT NULL,
  package_name    VARCHAR(160) NOT NULL,
  request_type    VARCHAR(20) NOT NULL DEFAULT 'manual',
  status          VARCHAR(40) NOT NULL DEFAULT 'registered',
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_demo_phone (phone),
  KEY idx_demo_created (created_at)
) ENGINE=InnoDB;
