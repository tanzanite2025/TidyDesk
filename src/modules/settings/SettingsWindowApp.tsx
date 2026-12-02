import React from 'react';
import { SettingsPanel } from '../../components/SettingsPanel';
import { nativeClient } from '../../native/native-client';
import { FloatingWindowFrame } from '../shared/FloatingWindowFrame';

/**
 * Standalone floating tool window hosting TidyDesk application settings.
 */
export const SettingsWindowApp: React.FC = () => {
  const close = () => {
    if (nativeClient.isAvailable()) {
      nativeClient.windows.control('close-settings');
    }
  };

  return (
    <FloatingWindowFrame contentClassName="select-none">
      <SettingsPanel variant="window" onClose={close} />
    </FloatingWindowFrame>
  );
};
