import { openBrowserAsync } from 'expo-web-browser';
import { Platform, Text, type TextProps } from 'react-native';

export function ExternalLink({ href, ...rest }: TextProps & { href: string }) {
  if (Platform.OS === 'web') {
    return <a href={href} target="_blank" rel="noopener noreferrer">{rest.children}</a>;
  }
  return <Text {...rest} accessibilityRole="link" onPress={() => void openBrowserAsync(href)} />;
}
