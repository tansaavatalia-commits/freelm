import { Alert, Platform, type AlertButton } from 'react-native';

/**
 * Alert.alert is a no-op on react-native-web: map it to the browser dialogs there.
 * With several actions the browser can only ask yes/no, so "OK" runs the last
 * non-cancel button (the main action) and "Annulla" runs the cancel button.
 */
export function showAlert(title: string, message?: string, buttons?: AlertButton[]): void {
  if (Platform.OS !== 'web') {
    Alert.alert(title, message, buttons);
    return;
  }
  const text = message ? `${title}\n\n${message}` : title;
  const actions = (buttons ?? []).filter((b) => b.style !== 'cancel');
  const cancel = (buttons ?? []).find((b) => b.style === 'cancel');
  if (!actions.length) {
    window.alert(text);
    cancel?.onPress?.();
    return;
  }
  const main = actions[actions.length - 1];
  if (window.confirm(`${text}\n\nOK = ${main.text}`)) main.onPress?.();
  else cancel?.onPress?.();
}
