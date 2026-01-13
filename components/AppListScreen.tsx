import React, { useState, useEffect } from 'react';
import { View, Text, FlatList, StyleSheet, Platform, ActivityIndicator, Vibration } from 'react-native';
import { supabase, KidApp } from '../services/supabase';
import { PowerSwitch } from './PowerSwitch';

interface AppListScreenProps {
  kidId: string;
  onRefreshRequested?: () => void;
  notificationMode?: 'VIBRATE' | 'SILENT';
}

export const AppListScreen: React.FC<AppListScreenProps> = ({ 
  kidId, 
  onRefreshRequested,
  notificationMode = 'VIBRATE' 
}) => {
  const [apps, setApps] = useState<KidApp[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    loadApps();
    
      // Listen for app changes (Mirror Mate realtime sync)
      const channel = supabase
        .channel(`mirror-mate-apps-${kidId}`)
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
  }, [kidId]);

  const loadApps = async () => {
    try {
      const { data, error } = await supabase
        .from('kid_apps')
        .select('*')
        .eq('kid_id', kidId)
        .order('app_label', { ascending: true });

      if (error) {
        console.error('Error loading apps:', error);
        return;
      }

      setApps(data || []);
    } catch (error) {
      console.error('Failed to load apps:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleToggle = async (app: KidApp, value: boolean) => {
    try {
      // GOLDILOCKS DIRECTIVE: Only write to kid_apps.is_blocked (single source of truth)
      // No permissions_queue writes in MVP
      console.log(`HOST_TOGGLE intent pkg=${app.package_name} new=${value}`);
      
      const { error: updateError } = await supabase
        .from('kid_apps')
        .update({ is_blocked: value })
        .eq('kid_id', kidId)
        .eq('package_name', app.package_name);

      if (updateError) {
        console.error(`HOST_TOGGLE error pkg=${app.package_name} error=${updateError.message}`);
        return;
      }

      console.log(`HOST_TOGGLE success pkg=${app.package_name} new=${value}`);

      // Successful update - vibrate if notification mode is VIBRATE
      if (notificationMode === 'VIBRATE') {
        Vibration.vibrate(100);
      }

      // Update local state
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
      </View>
    );
  }

  const renderAppItem = ({ item: app }: { item: KidApp }) => {
    // Use app_label with fallback to package_name
    const appLabel = app.app_label || app.package_name;
    
    return (
      <View style={styles.appRow}>
        <View style={styles.appInfo}>
          <Text style={styles.appName}>{appLabel}</Text>
          <Text style={styles.packageName}>{app.package_name}</Text>
        </View>
        <PowerSwitch
          value={app.is_blocked}
          onValueChange={(value) => handleToggle(app, value)}
        />
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>DIGITAL HYGIENE</Text>
      <FlatList
        data={apps}
        renderItem={renderAppItem}
        keyExtractor={(item) => item.id}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        onRefresh={onRefreshRequested}
        refreshing={loading}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
    padding: 20,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 18,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginBottom: 20,
    textAlign: 'center',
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
  appName: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    marginBottom: 4,
  },
  packageName: {
    color: '#999999',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
});

