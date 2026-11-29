import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const tokenKey = 'userToken';
const accountKeys = [tokenKey, 'userName', 'currentUserId', 'isSetupComplete', 'profileImage'];
const listeners = new Set<() => void>();

export async function getSessionToken() {
    if (Platform.OS === 'web') return globalThis.sessionStorage?.getItem(tokenKey) ?? null;
    const token = await SecureStore.getItemAsync(tokenKey);
    if (token) return token;
    const previous = await AsyncStorage.getItem(tokenKey);
    if (previous) {
        await SecureStore.setItemAsync(tokenKey, previous);
        await AsyncStorage.removeItem(tokenKey);
    }
    return previous;
}

export async function saveSessionToken(token: string) {
    await AsyncStorage.multiRemove(accountKeys);
    if (Platform.OS === 'web') globalThis.sessionStorage?.setItem(tokenKey, token);
    else await SecureStore.setItemAsync(tokenKey, token);
}

export async function clearSession() {
    if (Platform.OS === 'web') globalThis.sessionStorage?.removeItem(tokenKey);
    else await SecureStore.deleteItemAsync(tokenKey);
    await AsyncStorage.multiRemove(accountKeys);
    listeners.forEach(listener => listener());
}

export function onSessionCleared(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
