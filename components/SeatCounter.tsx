import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import { supabase } from '../services/supabase';

interface SeatCounterProps {
  parentId: string; // Variable mapping: parentId -> hostId (internal only, DB column stays parent_id)
}

export const SeatCounter: React.FC<SeatCounterProps> = ({ parentId }) => {
  const [seatCount, setSeatCount] = useState<number>(0);

  // Variable mapping: parentId treated as hostId in code (DB column stays parent_id)
  const hostId = parentId; // host_id logic (maps to parent_id in DB)

  useEffect(() => {
    loadSeatCount();
    
    // Listen for device link changes (Mirror Mate realtime sync)
    const channel = supabase
      .channel(`mirror-mate-seats-${hostId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'device_links',
          filter: `parent_id=eq.${hostId}`, // DB column stays parent_id
        },
        async () => {
          await loadSeatCount();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [parentId]); // parentId prop (treated as hostId internally)

  const loadSeatCount = async () => {
    try {
      // Count device_links where device_name is not null (linked devices)
      // Exclude the HOST (Generator) device itself
      // Variable mapping: parent_id -> host_id in code comments, DB column stays parent_id
      const { data, error } = await supabase
        .from('device_links')
        .select('kid_id, device_name')
        .eq('parent_id', hostId) // DB column stays parent_id, but treated as host_id in logic
        .not('device_name', 'is', null);

      if (error) {
        console.error('Error loading seat count:', error);
        return;
      }

      // Count unique joiner_ids (JOINERs only - excludes HOST/Generator)
      // Variable mapping: kid_id -> joiner_id in code comments, DB column stays kid_id
      const uniqueJoiners = new Set(data?.map(link => link.kid_id).filter(Boolean) || []);
      setSeatCount(uniqueJoiners.size);
    } catch (error) {
      console.error('Failed to load seat count:', error);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.text}>
        ALIGNMENT SEATS: {seatCount}/5 USED
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: 10,
    alignItems: 'center',
  },
  text: {
    color: '#FFFFFF',
    fontSize: 12, // Small size as specified
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', // SEGA-style font
    fontWeight: 'bold',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
});

