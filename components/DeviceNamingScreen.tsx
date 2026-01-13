import React, { useRef, useState, useEffect } from 'react';
import { View, Text, TextInput, StyleSheet, Platform, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../services/supabase';

interface DeviceNamingScreenProps {
  deviceLinkId: string; // The device_links.id to update
  onSave: () => void; // Callback after successful save
  onExit?: () => void; // Exit handler
}

export const DeviceNamingScreen: React.FC<DeviceNamingScreenProps> = ({ 
  deviceLinkId, 
  onSave, 
  onExit 
}) => {
  const insets = useSafeAreaInsets();
  // KILL THE GAGA LOOP: Use uncontrolled input with useRef - no value prop, only defaultValue
  const inputRef = useRef<TextInput>(null);
  const currentValueRef = useRef<string>(''); // Track current text in ref (not state)
  const [defaultValue, setDefaultValue] = useState<string>(''); // Initial value from DB
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const lastCommittedValue = useRef<string>('');

  // Load initial device name from Supabase
  useEffect(() => {
    const loadDeviceName = async () => {
      try {
        const { data, error: fetchError } = await supabase
          .from('device_links')
          .select('device_name')
          .eq('id', deviceLinkId)
          .maybeSingle();
        
        if (!fetchError && data?.device_name) {
          const initialValue = data.device_name;
          setDefaultValue(initialValue);
          currentValueRef.current = initialValue;
          lastCommittedValue.current = initialValue;
        }
      } catch (err) {
        console.error('[DEVICE NAMING] Error loading device name:', err);
      }
    };
    
    loadDeviceName();
  }, [deviceLinkId]);

  // Commit to Supabase on onBlur (KILL THE GAGA LOOP)
  const handleBlur = async () => {
    const trimmedValue = currentValueRef.current.trim();
    
    if (!trimmedValue) {
      return; // Don't commit empty names
    }

    // Skip if value hasn't changed
    if (trimmedValue === lastCommittedValue.current) {
      return;
    }

    setIsSaving(true);
    setError('');

    try {
      // UPDATE device_links.device_name - ONLY on onBlur event
      const { error: updateError } = await supabase
        .from('device_links')
        .update({ device_name: trimmedValue })
        .eq('id', deviceLinkId);

      if (updateError) {
        console.error('[DEVICE NAMING] Error updating device_name:', updateError);
        setError('SAVE FAILED');
        setIsSaving(false);
        return;
      }

      console.log('[DEVICE NAMING] Device name saved on blur:', trimmedValue);
      lastCommittedValue.current = trimmedValue;
      onSave(); // Call onSave callback after successful commit
    } catch (err: any) {
      console.error('[DEVICE NAMING] Exception:', err);
      setError('SAVE FAILED');
      setIsSaving(false);
    } finally {
      setIsSaving(false);
    }
  };

  // Also save on submit (Enter key)
  const handleSubmitEditing = () => {
    inputRef.current?.blur(); // Trigger blur which will save
  };

  return (
    <View style={styles.container}>
      {onExit && (
        <TouchableOpacity 
          style={[styles.exitButton, { top: insets.top + 12, right: 16 }]} 
          onPress={onExit}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Text style={styles.exitButtonText}>EXIT</Text>
        </TouchableOpacity>
      )}
      
      <Text style={styles.header}>NAME PAIRED DEVICE</Text>
      
      {/* DEVICE NAME VERTICAL STACK: Input and button stacked vertically, both full width */}
      <View style={styles.inputContainer}>
        <TextInput
          ref={inputRef}
          style={styles.input}
          defaultValue={defaultValue}
          onChangeText={(text) => {
            // KILL THE GAGA LOOP: Track in ref only, no state update, no DB sync until blur
            currentValueRef.current = text;
          }}
          onFocus={() => setError('')}
          onBlur={handleBlur}
          onSubmitEditing={handleSubmitEditing}
          placeholder="ENTER DEVICE NAME"
          placeholderTextColor="#666666"
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={50}
          editable={!isSaving}
        />
        {/* THE "SAVE NAME" BUTTON: Directly beneath input, full width, triggers save and transition */}
        <TouchableOpacity
          style={styles.saveButton}
          onPress={async () => {
            const trimmedValue = currentValueRef.current.trim();
            if (!trimmedValue) {
              setError('NAME REQUIRED');
              return;
            }
            
            setIsSaving(true);
            setError('');
            
            try {
              // THE "SOUL": Store device name via PinService
              // Note: PinService doesn't have storeDeviceName, so we'll save to Supabase and then trigger transition
              const { error: updateError } = await supabase
                .from('device_links')
                .update({ device_name: trimmedValue })
                .eq('id', deviceLinkId);
              
              if (updateError) {
                console.error('[DEVICE NAMING] Error updating device_name:', updateError);
                setError('SAVE FAILED');
                setIsSaving(false);
                return;
              }
              
              console.log('[DEVICE NAMING] Device name saved:', trimmedValue);
              lastCommittedValue.current = trimmedValue;
              
              // CRUCIAL: Trigger transition to Command Center after save
              onSave();
            } catch (err: any) {
              console.error('[DEVICE NAMING] Exception:', err);
              setError('SAVE FAILED');
              setIsSaving(false);
            }
          }}
          disabled={isSaving}
          activeOpacity={0.7}
        >
          <Text style={styles.saveButtonText}>SAVE NAME</Text>
        </TouchableOpacity>
      </View>

      {error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : null}

      {isSaving && (
        <Text style={styles.savingText}>SAVING...</Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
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
  header: {
    color: '#FF00FF',
    fontSize: 20,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginBottom: 40,
    textAlign: 'center',
  },
  inputContainer: {
    width: '100%',
    maxWidth: 400,
    marginBottom: 20,
  },
  input: {
    width: '100%',
    height: 50,
    borderWidth: 2,
    borderColor: '#FF00FF',
    backgroundColor: '#000000',
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    paddingHorizontal: 15,
    textAlign: 'center',
    textTransform: 'uppercase',
    marginBottom: 15,
  },
  saveButton: {
    width: '100%',
    backgroundColor: '#FF00FF',
    paddingVertical: 15,
    borderWidth: 2,
    borderColor: '#FF00FF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  saveButtonText: {
    color: '#000000',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  savingText: {
    color: '#FF00FF',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 10,
    textAlign: 'center',
  },
  errorText: {
    color: '#FF00FF',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 10,
    textAlign: 'center',
  },
});

