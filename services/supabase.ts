import { createClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';

const SUPABASE_URL = 'https://pltfqydylozeqpodtmsu.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_YrPe8vGZfr4yMJRoBib5CA_ZQCISxdo';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
  },
});

export interface DeviceLink {
  id: string;
  pairing_code: string; // 6-digit code
  parent_id: string | null; // auth.uid() of the host
  kid_id: string | null; // Device ID of the joiner device
  device_name: string | null; // Device name
  status: string | null; // 'active' | 'paired' | 'cancelled'
  created_at: string;
}

export interface KidApp {
  id: string;
  kid_id: string;
  package_name: string;
  app_label: string; // Display name (consolidated from app_name)
  is_blocked: boolean; // SEMANTIC ALIGNMENT: Changed from 'guarded' to 'is_blocked'
  is_browser: boolean;
  created_at: string;
  updated_at: string;
}

export interface PermissionsQueue {
  id: string;
  kid_id: string;
  package_name: string;
  allowed: boolean; // true = allowed, false = blocked
  status: string; // 'pending' | 'approved' | 'denied'
  created_at: string;
  updated_at: string;
}


