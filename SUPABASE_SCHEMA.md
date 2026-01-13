# Supabase Schema for Game Guard™

## Required Tables

### 1. `device_links`
Stores pairing information and encrypted PINs between Parent and Child devices.

```sql
CREATE TABLE device_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pairing_code VARCHAR(6) NOT NULL,
  device_name VARCHAR(255),
  kid_id VARCHAR(255),
  parent_id VARCHAR(255),
  master_pin TEXT, -- Encrypted 4-digit PIN
  status VARCHAR(20) DEFAULT 'active', -- 'active' | 'paired' | 'cancelled'
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_device_links_pairing_code ON device_links(pairing_code);
CREATE INDEX idx_device_links_kid_id ON device_links(kid_id);
CREATE INDEX idx_device_links_parent_id ON device_links(parent_id);
CREATE INDEX idx_device_links_status ON device_links(status);
CREATE INDEX idx_device_links_code_status ON device_links(pairing_code, status);
```

### 2. `kid_apps`
Stores all installed apps on child device with guard status.

```sql
CREATE TABLE kid_apps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kid_id VARCHAR(255) NOT NULL,
  package_name VARCHAR(255) NOT NULL,
  app_name VARCHAR(255) NOT NULL,
  is_blocked BOOLEAN DEFAULT true,
  is_browser BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(kid_id, package_name)
);

CREATE INDEX idx_kid_apps_kid_id ON kid_apps(kid_id);
CREATE INDEX idx_kid_apps_is_blocked ON kid_apps(kid_id, is_blocked);
CREATE INDEX idx_kid_apps_package_name ON kid_apps(package_name);
```

### 3. `permissions_queue` (if not exists)
Stores protection status for each kid.

```sql
CREATE TABLE IF NOT EXISTS permissions_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kid_id VARCHAR(255) UNIQUE NOT NULL,
  is_active BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_permissions_queue_kid_id ON permissions_queue(kid_id);
```

## Realtime Subscriptions

Enable Realtime on:
- `device_links` table (for pairing updates)
- `kid_apps` table (for app list sync)

## Row Level Security (RLS)

Recommended policies:

```sql
-- device_links: Allow parent to read/write their own links
ALTER TABLE device_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Parents can manage their device links"
  ON device_links
  FOR ALL
  USING (parent_id = current_setting('app.parent_id', true));

-- kid_apps: Allow read/write for linked devices
ALTER TABLE kid_apps ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Linked devices can manage kid apps"
  ON kid_apps
  FOR ALL
  USING (kid_id IN (
    SELECT kid_id FROM device_links 
    WHERE device_name IS NOT NULL
  ));
```

## Migration Scripts

If you have an existing `device_links` table without the `status` column, run:
```sql
-- See migrations/add_status_to_device_links.sql
```

## Notes

- `master_pin` in `device_links` should be encrypted before storage (use Supabase Vault or application-level encryption)
- `pairing_code` expires after 5 minutes (handled in application logic)
- `status` field tracks pairing state: 'active' (HOST waiting), 'paired' (successful), 'cancelled' (HOST exit)
- New apps default to `is_blocked = true` on initial scan
- Browser detection is automatic based on package name patterns


