import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { cacheDirectory, documentDirectory, deleteAsync, readDirectoryAsync } from 'expo-file-system/legacy';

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
    if (Platform.OS !== 'web') {
        for (const directory of [cacheDirectory, documentDirectory]) {
            if (!directory) continue;
            try {
                const files = await readDirectoryAsync(directory);
                await Promise.all(files.filter(file =>
                    /^driving_goals_form_[0-9a-f-]{36}\.pdf$/i.test(file)
                ).map(file => deleteAsync(directory + file, { idempotent: true })));
            } catch {
                // Cache cleanup is best effort. Credential removal has already completed.
            }
        }
    }
}

export function onSessionCleared(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export type LoginResponse = {
    token: string;
    user: { id: string; role: string; firstName: string; isSetupComplete: boolean; profileImage?: string | null };
};

export async function finishLogin({ token, user }: LoginResponse, role: 'student' | 'tutor') {
    if (!token || !user?.id || !user.firstName || user.role !== role) {
        throw new Error('Invalid Drivoosh session');
    }
    await saveSessionToken(token);
    const profile: [string, string][] = [
        ['userName', user.firstName],
        ['currentUserId', user.id],
        ['isSetupComplete', String(user.isSetupComplete)],
    ];
    if (user.profileImage) profile.push(['profileImage', user.profileImage]);
    try {
        await AsyncStorage.multiSet(profile);
    } catch (error) {
        await clearSession();
        throw error;
    }
}
