import { Alert } from 'react-native';

export function reportSaveFailure() {
  Alert.alert('Error', 'Failed to save your change. Please try again.');
}
