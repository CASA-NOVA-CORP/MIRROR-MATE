import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Platform, ScrollView } from 'react-native';
import { PackageScannerService, BlockStateProbeResult } from '../services/packageScanner';

interface BlockStateProbeProps {
  visible?: boolean;
}

const PROBE_POLL_INTERVAL_MS = 1000; // Poll every second for live updates

export const BlockStateProbe: React.FC<BlockStateProbeProps> = ({ visible = true }) => {
  const [probeData, setProbeData] = useState<BlockStateProbeResult>({
    serviceConnected: false,
    blockedSetSize: 0,
    blockedSetSample: [],
    lastEventPackageName: null,
    instagramBlocked: false,
  });

  useEffect(() => {
    if (!visible) {
      return;
    }

    // Initial probe
    const fetchProbe = async () => {
      const data = await PackageScannerService.getBlockStateProbe();
      setProbeData(data);
    };

    fetchProbe();

    // Poll for live updates
    const interval = setInterval(() => {
      fetchProbe();
    }, PROBE_POLL_INTERVAL_MS);

    return () => {
      clearInterval(interval);
    };
  }, [visible]);

  if (!visible) {
    return null;
  }

  return (
    <View style={styles.container}>
      <Text style={styles.header}>BLOCK STATE PROBE</Text>
      
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {/* Service Connected Status */}
        <View style={styles.row}>
          <Text style={styles.label}>SERVICE CONNECTED:</Text>
          <Text style={[styles.value, probeData.serviceConnected ? styles.connected : styles.disconnected]}>
            {probeData.serviceConnected ? 'YES' : 'NO'}
          </Text>
        </View>

        {/* Blocked Set Size */}
        <View style={styles.row}>
          <Text style={styles.label}>BLOCKED SET SIZE:</Text>
          <Text style={styles.value}>{probeData.blockedSetSize}</Text>
        </View>

        {/* Blocked Set Sample */}
        <View style={styles.row}>
          <Text style={styles.label}>BLOCKED SET SAMPLE:</Text>
          <Text style={styles.value}>
            {probeData.blockedSetSample.length > 0
              ? probeData.blockedSetSample.join(', ')
              : '(empty)'}
          </Text>
        </View>

        {/* Last Event Package Name */}
        <View style={styles.row}>
          <Text style={styles.label}>LAST EVENT PACKAGE:</Text>
          <Text style={styles.value}>
            {probeData.lastEventPackageName || '(none)'}
          </Text>
        </View>

        {/* Instagram Blocked Check */}
        <View style={styles.row}>
          <Text style={styles.label}>INSTAGRAM BLOCKED:</Text>
          <Text style={[styles.value, probeData.instagramBlocked ? styles.blocked : styles.allowed]}>
            {probeData.instagramBlocked ? 'YES' : 'NO'}
          </Text>
        </View>

        {/* Contains Check Result */}
        <View style={styles.row}>
          <Text style={styles.label}>CONTAINS CHECK:</Text>
          <Text style={styles.value}>
            blockedPackages.contains('com.instagram.android') = {probeData.instagramBlocked ? 'true' : 'false'}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#000000',
    padding: 20,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#FF00FF',
    marginVertical: 10,
    maxHeight: 400,
  },
  header: {
    color: '#FF00FF',
    fontSize: 14,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginBottom: 16,
    textAlign: 'center',
  },
  scrollView: {
    maxHeight: 350,
  },
  scrollContent: {
    paddingBottom: 10,
  },
  row: {
    flexDirection: 'row',
    marginBottom: 12,
    flexWrap: 'wrap',
  },
  label: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
    marginRight: 8,
    minWidth: 140,
  },
  value: {
    color: '#FF00FF',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'normal',
    letterSpacing: 0.5,
    flex: 1,
  },
  connected: {
    color: '#00FF00',
  },
  disconnected: {
    color: '#FF0000',
  },
  blocked: {
    color: '#FF0000',
  },
  allowed: {
    color: '#00FF00',
  },
});
