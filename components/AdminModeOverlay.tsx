import React, { useState, useEffect, useImperativeHandle, forwardRef, useCallback } from 'react';
import { View, Text, FlatList, StyleSheet, Platform, ActivityIndicator, TouchableOpacity, Modal, BackHandler } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../services/supabase';
import { PowerSwitch } from './PowerSwitch';

interface AdminModeOverlayProps {
  kidId: string;
  visible: boolean;
  onLock: () => void;
}

export interface AdminModeOverlayRef {
  applyChanges: () => Promise<void>;
}

interface AppListItem {
  id: string;
  app_label: string;
  package_name: string;
  is_blocked: boolean;
  kid_id: string;
}

export const AdminModeOverlay = forwardRef<AdminModeOverlayRef, AdminModeOverlayProps>(({ kidId, visible, onLock }, ref) => {
  const insets = useSafeAreaInsets();
  const [apps, setApps] = useState<AppListItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    if (visible) {
      loadApps();
      setupRealtimeSubscription();
    }
  }, [visible, kidId]);

  const setupRealtimeSubscription = () => {
    const channel = supabase
      .channel(`admin-mode-apps-${kidId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'kid_apps',
          filter: `kid_id=eq.${kidId}`,
        },
        async () => {
          await loadApps();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  };

  const loadApps = async () => {
    try {
      setLoading(true);

      const { data: kidApps, error: appsError } = await supabase
        .from('kid_apps')
        .select('id, kid_id, package_name, app_label, is_blocked')
        .eq('kid_id', kidId)
        .order('app_label', { ascending: true });

      if (appsError) {
        console.error('[ADMIN MODE] Error loading apps:', appsError);
        setApps([]);
        setLoading(false);
        return;
      }

      const mappedApps: AppListItem[] = (kidApps || []).map(app => ({
        id: app.id,
        app_label: app.app_label || app.package_name,
        package_name: app.package_name,
        is_blocked: (app as any).is_blocked ?? false,
        kid_id: app.kid_id,
      }));

      setApps(mappedApps);
    } catch (error) {
      console.error('[ADMIN MODE] Failed to load apps:', error);
    } finally {
      setLoading(false);
    }
  };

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

  // GOLDILOCKS DIRECTIVE: No batch write needed - all toggles write immediately
  // This function is kept for compatibility but does nothing (changes already committed)
  const applyChanges = useCallback(async (): Promise<void> => {
    console.log('[ADMIN MODE] No batch commit needed - all changes already written to kid_apps.is_blocked');
    return Promise.resolve();
  }, []);

  // Handle exit - apply changes then call onLock
  const handleExit = async () => {
    try {
      await applyChanges();
      onLock();
    } catch (err) {
      console.error('[ADMIN MODE] Error during exit:', err);
      // Still exit even if batch write fails
      onLock();
    }
  };

  // APP LOCK: GOLDILOCKS DIRECTIVE - No batch commit needed, all changes already written
  const handleAppLock = async () => {
    console.log('[ADMIN MODE] APP LOCK button pressed - locking and exiting');
    // GOLDILOCKS DIRECTIVE: No batch commit needed - all toggles write immediately
    // All changes are already committed to kid_apps.is_blocked on each toggle
    // This is just a lock + exit action
    BackHandler.exitApp();
  };

  const renderAppItem = ({ item: app }: { item: AppListItem }) => {
    return (
      <View style={styles.appRow}>
        <View style={styles.appInfo}>
          <Text style={styles.appLabel}>{app.app_label}</Text>
        </View>
        <PowerSwitch
          value={app.is_blocked}
          onValueChange={(value) => handleToggle(app, value)}
        />
      </View>
    );
  };

  // Expose applyChanges to parent via ref
  useImperativeHandle(ref, () => ({
    applyChanges,
  }), [applyChanges]);

  return (
    <Modal
      visible={visible}
      transparent={false}
      animationType="slide"
      onRequestClose={handleExit}
    >
      <View style={styles.container}>
        {/* APP LOCK Button - Exclusive to AdminModeOverlay */}
        <TouchableOpacity 
          style={[styles.appLockButton, { top: insets.top + 12, right: 16 }]} 
          onPress={handleAppLock}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Text style={styles.appLockButtonText}>APP LOCK</Text>
        </TouchableOpacity>
        
        <Text style={styles.header}>ADMIN MODE</Text>
        <Text style={styles.instructionText}>LONG-PRESS LOGO TO EXIT & APPLY</Text>

        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#FF00FF" />
          </View>
        ) : apps.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>NO APPS FOUND</Text>
          </View>
        ) : (
          <FlatList
            data={apps}
            renderItem={renderAppItem}
            keyExtractor={(item) => item.id}
            style={styles.list}
            contentContainerStyle={styles.listContent}
          />
        )}
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
    paddingTop: 60,
    paddingHorizontal: 20,
  },
  appLockButton: {
    position: 'absolute',
    backgroundColor: '#FF0000',
    borderWidth: 2,
    borderColor: '#FF0000',
    paddingVertical: 8,
    paddingHorizontal: 12,
    zIndex: 1000,
    borderRadius: 2,
  },
  appLockButtonText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  instructionText: {
    color: '#FF00FF',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
    textTransform: 'uppercase',
    textAlign: 'center',
    marginTop: 5,
    marginBottom: 10,
  },
  header: {
    color: '#FF00FF',
    fontSize: 20,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    textAlign: 'center',
    marginTop: 10,
    marginBottom: 20,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: {
    color: '#FF00FF',
    fontSize: 16,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 20,
  },
  appRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 15,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#333333',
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
  },
});



