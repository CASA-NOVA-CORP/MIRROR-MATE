import React, { useState, useEffect, useRef, useMemo } from 'react';
import { View, Text, FlatList, StyleSheet, Platform, ActivityIndicator, TouchableOpacity, BackHandler, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase, KidApp, DeviceLink } from '../services/supabase';
import { PowerSwitch } from './PowerSwitch';

interface CommandCenterProps {
  parentId: string; // Current Host's parent_id
  onExit?: () => void;
}

interface AppListItem {
  id: string;
  app_label: string; // Display name from database
  package_name: string;
  is_blocked: boolean; // Database column: is_blocked
  kid_id: string; // For tracking which kid this app belongs to
}

export const CommandCenter: React.FC<CommandCenterProps> = ({ parentId, onExit }) => {
  const insets = useSafeAreaInsets();
  const [apps, setApps] = useState<AppListItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [deviceName, setDeviceName] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeKidId, setActiveKidId] = useState<string | null>(null);
  const subscriptionRef = useRef<any>(null);
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const pollTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const pollStartTimeRef = useRef<number>(0);

  // DIRECTIVE v2.1: Poll kid_apps every 2s for max 30s
  const startPolling = (kidId: string) => {
    // Clear any existing polling
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
    }
    if (pollTimeoutRef.current) {
      clearTimeout(pollTimeoutRef.current);
    }

    pollStartTimeRef.current = Date.now();
    const maxPollTime = 30000; // 30 seconds

    // Poll every 2 seconds
    pollIntervalRef.current = setInterval(async () => {
      try {
        const { data, error } = await supabase
          .from('kid_apps')
          .select('package_name, app_label')
          .eq('kid_id', kidId);

        if (error) {
          console.error('[HOST] kid_apps poll error:', error);
          return;
        }

        const rows = data || [];
        console.log("[HOST] kid_apps rows:", rows.length, "kid_id:", kidId);

        if (rows.length > 0) {
          // Exit spinner and render app list
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
          }
          if (pollTimeoutRef.current) {
            clearTimeout(pollTimeoutRef.current);
            pollTimeoutRef.current = null;
          }
          
          // Reload apps to show the list
          await loadApps();
        }
      } catch (error) {
        console.error('[HOST] Poll error:', error);
      }
    }, 2000); // Poll every 2 seconds

    // Stop polling after 30 seconds
    pollTimeoutRef.current = setTimeout(() => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
      console.log("[HOST] Poll timeout after 30s");
    }, maxPollTime);
  };

  // DIRECTIVE v2.1: Fetch activeKidId from device_links
  const fetchActiveKidId = async () => {
    try {
      const { data, error } = await supabase
        .from('device_links')
        .select('kid_id')
        .eq('parent_id', parentId)
        .eq('status', 'paired')
        .not('kid_id', 'is', null)
        .order('created_at', { ascending: false })
        .limit(1);

      if (error) {
        console.error('[COMMAND CENTER] Error fetching activeKidId:', error);
        return;
      }

      if (data && data.length > 0) {
        const kidId = data[0].kid_id;
        setActiveKidId(kidId);
        console.log("[HOST] waiting; activeKidId:", kidId);
      }
    } catch (error) {
      console.error('[COMMAND CENTER] Error in fetchActiveKidId:', error);
    }
  };

  useEffect(() => {
    // UI_DEBUG: Log parent_id being used
    console.log(`UI_DEBUG: CommandCenter parent_id = [${parentId}]`);
    console.log(`UI_DEBUG: DUMMY DATA SYNC - Looking for apps with parent_id = [${parentId}]`);
    
    // DIRECTIVE v2.1: Fetch activeKidId from device_links when pairing becomes 'paired'
    fetchActiveKidId();
    loadApps();
    setupRealtimeSubscription();

    return () => {
      if (subscriptionRef.current) {
        supabase.removeChannel(subscriptionRef.current);
      }
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
      }
      if (pollTimeoutRef.current) {
        clearTimeout(pollTimeoutRef.current);
      }
    };
  }, [parentId]);

  // DIRECTIVE v2.1: Start polling when activeKidId is set and apps are empty
  useEffect(() => {
    if (!apps) return;
    if (activeKidId && apps.length === 0 && !pollIntervalRef.current) {
      startPolling(activeKidId);
    } else if (apps.length > 0 && pollIntervalRef.current) {
      // Stop polling when apps are loaded
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
      if (pollTimeoutRef.current) {
        clearTimeout(pollTimeoutRef.current);
        pollTimeoutRef.current = null;
      }
    }
  }, [activeKidId, apps.length]);

  const setupRealtimeSubscription = async () => {
    try {
      // K.I.S.S. RECOVERY: Get only the MOST RECENT pairing's kid_id
      const { data: links, error: linksError } = await supabase
        .from('device_links')
        .select('kid_id')
        .eq('parent_id', parentId)
        .eq('status', 'paired')
        .not('kid_id', 'is', null)
        .order('created_at', { ascending: false })
        .limit(1); // K.I.S.S.: Only get the MOST RECENT pairing

      if (linksError) {
        console.error('[COMMAND CENTER] Error setting up subscription:', linksError);
        return;
      }

      if (!links || links.length === 0) return;

      const mostRecentKidId = links[0].kid_id;
      console.log(`[COMMAND CENTER] K.I.S.S. RECOVERY: Realtime subscription for MOST RECENT kid_id:`, mostRecentKidId);
      
      // Subscribe to kid_apps changes for the most recent kid_id only
      const channel = supabase
        .channel(`command-center-apps-${parentId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'kid_apps',
            filter: `kid_id=eq.${mostRecentKidId}`, // K.I.S.S.: Only listen to most recent kid_id
          },
          async (payload) => {
            // Reload apps when changes occur for the most recent kid_id
            await loadApps();
          }
        )
        .subscribe();

      subscriptionRef.current = channel;
    } catch (error) {
      console.error('[COMMAND CENTER] Subscription setup failed:', error);
    }
  };

  const loadApps = async () => {
    try {
      setLoading(true);

      // K.I.S.S. RECOVERY: Get only the MOST RECENT pairing ID to avoid clutter
      // Step 1: Get the most recent paired device_link for this parent_id (include device_name)
      const { data: deviceLinksRaw, error: linksError } = await supabase
        .from('device_links')
        .select('kid_id, id, created_at, device_name')
        .eq('parent_id', parentId)
        .eq('status', 'paired')
        .not('kid_id', 'is', null)
        .order('created_at', { ascending: false })
        .limit(1); // K.I.S.S.: Only get the MOST RECENT pairing

      // Normalize Supabase response immediately after query
      const deviceLinks = Array.isArray(deviceLinksRaw) ? deviceLinksRaw : [];

      if (linksError) {
        console.error('[COMMAND CENTER] Error loading device links:', linksError);
        setApps([]);
        setDeviceName('NO NAMED DEVICE');
        setLoading(false);
        return;
      }

      if (deviceLinks.length === 0) {
        console.log('[COMMAND CENTER] No linked devices found for Host:', parentId);
        console.log(`UI_DEBUG: DUMMY DATA SYNC - No device_links found for parent_id = [${parentId}]`);
        setApps([]);
        setDeviceName('NO NAMED DEVICE');
        setLoading(false);
        return;
      }

      // K.I.S.S. RECOVERY: Use only the most recent pairing's kid_id
      const mostRecentLink = deviceLinks[0];
      const kidId = mostRecentLink.kid_id;
      
      // DIRECTIVE v2.1: Set activeKidId from device_links
      setActiveKidId(kidId);
      
      // Set device_name from the query result (Command Center header)
      setDeviceName(mostRecentLink.device_name || 'UNNAMED DEVICE');
      
      console.log(`[COMMAND CENTER] K.I.S.S. RECOVERY: Using MOST RECENT pairing (ID: ${mostRecentLink.id}, kid_id: ${kidId})`);
      console.log(`UI_DEBUG: DUMMY DATA SYNC - Querying kid_apps for MOST RECENT kid_id:`, kidId);
      
      // DIRECTIVE v2.1: Set activeKidId and log (polling will start via useEffect)
      setActiveKidId(kidId);
      
      // Step 2: Fetch all kid_apps for the most recent kid_id
      // SEMANTIC ALIGNMENT: Use 'is_blocked' column and 'app_label'
      const { data: kidAppsRaw, error: appsError } = await supabase
        .from('kid_apps')
        .select('id, kid_id, package_name, app_label, is_blocked')
        .eq('kid_id', kidId) // K.I.S.S.: Only query for the most recent kid_id
        .order('app_label', { ascending: true });

      // Normalize Supabase response immediately after query
      const kidApps = Array.isArray(kidAppsRaw) ? kidAppsRaw : [];

      if (appsError) {
        console.error('[COMMAND CENTER] Error loading apps:', appsError);
        setApps([]);
        setLoading(false);
        return;
      }

      // Step 3: Map to AppListItem format
      // SEMANTIC ALIGNMENT: Use is_blocked and app_label directly from database
      let mappedApps: AppListItem[] = kidApps.map(app => ({
        id: app.id,
        app_label: app.app_label || app.package_name,
        package_name: app.package_name,
        is_blocked: (app as any).is_blocked ?? false, // Use is_blocked from database
        kid_id: app.kid_id,
      }));

      // LIVE INVENTORY: Wait for first real scan result from kid_apps table
      // If 0 apps, show "Waiting for Joiner Sync..." spinner instead of fake apps
      if (mappedApps.length === 0) {
        console.log('[COMMAND CENTER] LIVE INVENTORY: No apps found - waiting for Joiner scan to populate inventory');
        // Keep loading state true to show spinner
        setLoading(true);
        return; // Exit early to show loading spinner
      }

      // HOST_FETCH_DEBUG: Log fetch details per GOLDILOCKS directive
      const sampleApps = mappedApps.slice(0, 3).map(a => `${a.app_label}(${a.package_name})`).join(', ');
      console.log(`HOST_FETCH_DEBUG kid_id=${kidId} count=${mappedApps.length} sample=${sampleApps}`);

      console.log(`[COMMAND CENTER] Loaded ${mappedApps.length} apps`);
      console.log(`UI_DEBUG: DUMMY DATA SYNC - Found ${mappedApps.length} apps for parent_id = [${parentId}]`);
      if (mappedApps.length > 0) {
        console.log(`UI_DEBUG: DUMMY DATA SYNC - Apps:`, mappedApps.map(a => a.app_label).join(', '));
      }

      // Safety check: Ensure mappedApps is an array before setting state
      const safeApps = Array.isArray(mappedApps) ? mappedApps : [];
      setApps(safeApps);
    } catch (error) {
      console.error('[COMMAND CENTER] Failed to load apps:', error);
    } finally {
      setLoading(false);
    }
  };

  // Filter apps based on search query (case-insensitive on app_label)
  const filteredApps = useMemo(() => {
    if (!searchQuery.trim()) {
      return apps;
    }
    const query = searchQuery.toLowerCase().trim();
    return apps.filter(app => 
      app.app_label.toLowerCase().includes(query)
    );
  }, [apps, searchQuery]);

  const handleToggle = async (app: AppListItem, value: boolean) => {
    // GOLDILOCKS DIRECTIVE: Immediate write to kid_apps.is_blocked (single source of truth)
    console.log(`HOST_TOGGLE intent pkg=${app.package_name} new=${value}`);
    
    try {
      // Update kid_apps.is_blocked immediately (no batch, no permissions_queue)
      const { error } = await supabase
        .from('kid_apps')
        .update({ is_blocked: value })
        .eq('kid_id', app.kid_id)
        .eq('package_name', app.package_name);

      if (error) {
        console.error(`HOST_TOGGLE error pkg=${app.package_name} error=${error.message}`);
        return; // Don't update local state on error
      }

      console.log(`HOST_TOGGLE success pkg=${app.package_name} new=${value}`);
      
      // Update local state optimistically (already written to DB)
      setApps(prevApps =>
        prevApps.map(a => (a.id === app.id ? { ...a, is_blocked: value } : a))
      );
    } catch (error) {
      console.error(`HOST_TOGGLE error pkg=${app.package_name}`, error);
    }
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#FF00FF" />
        <Text style={styles.waitingText}>WAITING FOR JOINER SYNC...</Text>
        <Text style={styles.waitingSubtext}>Ghost scan in progress</Text>
      </View>
    );
  }

  const renderAppItem = ({ item: app }: { item: AppListItem }) => {
    return (
      <View style={styles.appRow}>
        <View style={styles.appInfo}>
          <Text style={styles.appLabel}>{app.app_label}</Text>
          <Text style={styles.packageName}>{app.package_name}</Text>
        </View>
        <PowerSwitch
          value={app.is_blocked}
          onValueChange={(value) => handleToggle(app, value)}
        />
      </View>
    );
  };

  const handleAppLock = async () => {
    console.log('[COMMAND CENTER] APP LOCK button pressed - locking and exiting');
    // GOLDILOCKS DIRECTIVE: No batch commit needed - all toggles write immediately
    // All changes are already committed to kid_apps.is_blocked on each toggle
    // This is just a lock + exit action
    
    // LOCK: Trigger PIN lock via callback (if provided)
    // This sets pinUnlocked=false and isManuallyLockedRef.current=true in App.tsx
    if (onExit) {
      onExit(); // onExit now handles locking + exit
    } else {
      // Fallback: close app directly
      BackHandler.exitApp();
    }
  };

  const handleExit = () => {
    // EXIT button (top-right) - closes app without committing
    // Useful if user wants to cancel changes
    console.log('[COMMAND CENTER] EXIT button pressed - closing app without committing');
    BackHandler.exitApp();
  };

  return (
    <View style={styles.container}>
      <TouchableOpacity 
        style={[styles.exitButton, { top: insets.top + 12, right: 16 }]} 
        onPress={handleExit}
        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      >
        <Text style={styles.exitButtonText}>EXIT</Text>
      </TouchableOpacity>
      
      {/* Device Name Header */}
      <Text style={styles.deviceNameHeader}>{deviceName}</Text>
      
      {/* Search Input */}
      {apps && apps.length > 0 && (
        <View style={styles.searchContainer}>
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="SEARCH APPS..."
            placeholderTextColor="#666666"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
      )}
      

      {!apps || apps.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyText}>ESTABLISHING MIRROR CONNECTION...</Text>
          <TouchableOpacity 
            style={styles.refreshButton}
            onPress={async () => {
              console.log('[COMMAND CENTER] REFRESH button pressed - checking kid_apps');
              setLoading(true);
              try {
                // DIRECTIVE v2.1: Use activeKidId or fetch it
                const kidIdToUse = activeKidId || await (async () => {
                  const { data: deviceLinks } = await supabase
                    .from('device_links')
                    .select('kid_id')
                    .eq('parent_id', parentId)
                    .eq('status', 'paired')
                    .not('kid_id', 'is', null)
                    .order('created_at', { ascending: false })
                    .limit(1);
                  
                  if (deviceLinks && deviceLinks.length > 0) {
                    const kidId = deviceLinks[0].kid_id;
                    setActiveKidId(kidId);
                    return kidId;
                  }
                  return null;
                })();

                if (kidIdToUse) {
                  // DIRECTIVE v2.1: Single fetch + log
                  const { data, error } = await supabase
                    .from('kid_apps')
                    .select('package_name, app_label')
                    .eq('kid_id', kidIdToUse);

                  if (error) {
                    console.error('[HOST] kid_apps refresh error:', error);
                  } else {
                    const rows = data || [];
                    console.log("[HOST] kid_apps rows:", rows.length, "kid_id:", kidIdToUse);
                    
                    if (rows.length > 0) {
                      // Reload apps to show the list
                      await loadApps();
                    }
                  }
                } else {
                  console.log('[COMMAND CENTER] No activeKidId found for refresh');
                }
              } catch (error) {
                console.error('[COMMAND CENTER] Refresh failed:', error);
              } finally {
                setLoading(false);
              }
            }}
          >
            <Text style={styles.refreshButtonText}>REFRESH</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          {filteredApps.length === 0 && searchQuery.trim() ? (
            <View style={styles.emptySearchContainer}>
              <Text style={styles.emptySearchText}>ESTABLISHING MIRROR CONNECTION...</Text>
              <Text style={styles.emptySearchSubtext}>Try a different search term</Text>
            </View>
          ) : (
            <FlatList
              data={filteredApps}
              renderItem={renderAppItem}
              keyExtractor={(item) => item.id}
              style={styles.list}
              contentContainerStyle={styles.listContent}
              // Virtualization optimizations for 100+ apps
              removeClippedSubviews={Platform.OS === 'android'}
              maxToRenderPerBatch={15}
              updateCellsBatchingPeriod={50}
              initialNumToRender={25}
              windowSize={10}
            />
          )}
          
          {/* APP LOCK Button - Fixed Footer */}
          <View style={[styles.appLockContainer, { paddingBottom: insets.bottom + 20 }]}>
            <TouchableOpacity
              style={styles.appLockButton}
              onPress={handleAppLock}
              activeOpacity={0.8}
            >
              <Text style={styles.appLockButtonText}>APP LOCK</Text>
            </TouchableOpacity>
            <Text style={styles.appLockFinePrint}>
              Changes take effect immediately. App-Lock to exit.
            </Text>
          </View>
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
    paddingTop: 60, // Space for EXIT button
    paddingHorizontal: 20,
  },
  exitButton: {
    position: 'absolute',
    backgroundColor: '#C0C0C0',
    borderWidth: 2,
    borderTopColor: '#FFFFFF',
    borderLeftColor: '#FFFFFF',
    borderRightColor: '#808080',
    borderBottomColor: '#808080',
    paddingVertical: 4,
    paddingHorizontal: 8,
    zIndex: 1000,
  },
  exitButtonText: {
    color: '#000000',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
  },
  deviceNameHeader: {
    color: '#FF00FF',
    fontSize: 18,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    textAlign: 'center',
    marginTop: 10,
    marginBottom: 20,
    paddingHorizontal: 20,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 140, // Space for APP LOCK button footer
  },
  searchContainer: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    marginBottom: 10,
  },
  searchInput: {
    backgroundColor: '#1a1a1a',
    borderWidth: 1,
    borderColor: '#FF00FF',
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  appRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 15,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#333333',
    minHeight: 60, // Consistent row height for better virtualization
  },
  appInfo: {
    flex: 1,
    marginRight: 15,
  },
  appLabel: {
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    marginBottom: 4,
  },
  packageName: {
    color: '#999999',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  emptyText: {
    color: '#FF00FF',
    fontSize: 16,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    textAlign: 'center',
    marginBottom: 30,
  },
  emptySearchContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 140, // Space for APP LOCK button
  },
  emptySearchText: {
    color: '#FF00FF',
    fontSize: 16,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    textAlign: 'center',
    marginBottom: 10,
  },
  emptySearchSubtext: {
    color: '#999999',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    textAlign: 'center',
  },
  refreshButton: {
    backgroundColor: '#FF00FF',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: '#FF00FF',
  },
  refreshButtonText: {
    color: '#000000',
    fontSize: 14,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  appLockContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#000000',
    paddingTop: 20,
    paddingHorizontal: 20,
    borderTopWidth: 1,
    borderTopColor: '#333333',
    // Ensure footer stays above content
    zIndex: 1000,
  },
  appLockButton: {
    backgroundColor: '#FF0000',
    paddingVertical: 16,
    paddingHorizontal: 32,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: '#FF0000',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  appLockButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  appLockFinePrint: {
    color: '#999999',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    textAlign: 'center',
    paddingHorizontal: 20,
    lineHeight: 14,
  },
  waitingText: {
    color: '#FF00FF',
    fontSize: 16,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    textAlign: 'center',
    marginTop: 20,
  },
  waitingSubtext: {
    color: '#999999',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    textAlign: 'center',
    marginTop: 10,
  },
});

