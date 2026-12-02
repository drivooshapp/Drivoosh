import AsyncStorage from '@react-native-async-storage/async-storage';

async function noteKey(tutorId: string) {
    const user = await AsyncStorage.getItem('currentUserId');
    return user ? `latestTutorNote:${user}:${tutorId}` : null;
}

export async function markTutorNoteSeen(note: { id: string; tutorId: string }) {
    const key = await noteKey(note.tutorId);
    if (key) await AsyncStorage.setItem(key, note.id);
}

export async function hasNewTutorNote(note?: { id: string; tutorId: string }) {
    if (!note) return false;
    const key = await noteKey(note.tutorId);
    return key !== null && (await AsyncStorage.getItem(key)) !== note.id;
}
