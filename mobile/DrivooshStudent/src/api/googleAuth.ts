import { Platform } from 'react-native';
import apiClient from './apiClient';

declare const process: { env: {
    EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?: string;
    EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?: string;
} };

const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
export const googleAvailable = Boolean(webClientId) &&
    (Platform.OS === 'android' || (Platform.OS === 'ios' && Boolean(iosClientId)));

export async function googleAuthenticate(
    operation: 'login' | 'register' | 'link',
    signup?: { firstName: string; lastName: string; acceptedTerms: boolean },
) {
    if (!googleAvailable) return null;
    // Load only on demand so web and development clients without the native module can still open the app.
    const { GoogleSignin, isSuccessResponse } = await import('@react-native-google-signin/google-signin');
    GoogleSignin.configure({ webClientId, iosClientId, offlineAccess: false });
    if (Platform.OS === 'android') await GoogleSignin.hasPlayServices();
    const result = await GoogleSignin.signIn();
    if (!isSuccessResponse(result)) return null;
    const idToken = result.data.idToken;
    if (!idToken) throw new Error('Google ID token unavailable');
    const response = await apiClient.post(`/user/google/${operation}`, {
        idToken, role: 'student', ...signup,
    });
    return operation === 'link' ? true : response.data;
}
