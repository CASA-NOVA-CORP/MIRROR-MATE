# Database Migrations

## Add Status Column to device_links

**Problem**: The `status` column is missing from the `device_links` table, causing pairing to fail.

**Solution**: Run the migration script in your Supabase SQL Editor.

### Steps:

1. Open your Supabase Dashboard
2. Go to **SQL Editor**
3. Copy and paste the contents of `add_status_to_device_links.sql`
4. Click **Run** or press `Cmd/Ctrl + Enter`

### What the migration does:

- Adds `status` column to `device_links` table
- Sets default value to 'active' for existing rows
- Updates existing rows: if `device_name` and `kid_id` are set, marks them as 'paired'
- Creates indexes for better query performance

### After running the migration:

The app should work correctly. The `status` column will track:
- `'active'` - HOST is waiting for JOIN device
- `'paired'` - Pairing completed successfully
- `'cancelled'` - HOST cancelled the pairing (via EXIT button)




