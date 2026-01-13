-- Migration: Add status column to device_links table
-- Run this in your Supabase SQL Editor

-- Add status column with default value 'active' for existing rows
ALTER TABLE device_links 
ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'active';

-- Update existing rows that don't have a status
-- If device_name and kid_id are set, mark as 'paired'
-- Otherwise, keep as 'active'
UPDATE device_links 
SET status = CASE 
  WHEN device_name IS NOT NULL AND kid_id IS NOT NULL THEN 'paired'
  ELSE 'active'
END
WHERE status IS NULL;

-- Add index for status column (useful for queries)
CREATE INDEX IF NOT EXISTS idx_device_links_status ON device_links(status);

-- Add index for pairing_code + status (common query pattern)
CREATE INDEX IF NOT EXISTS idx_device_links_code_status ON device_links(pairing_code, status);




