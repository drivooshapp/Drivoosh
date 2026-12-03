import AsyncStorage from '@react-native-async-storage/async-storage';
import { countUnreadNotes, type NoteMarker, type TutorNote } from './inboxCounts';

const noteKey = (studentId: string, tutorId: string) => `latestTutorNote:${studentId}:${tutorId}`;

export async function markTutorNoteSeen(studentId: string, note: TutorNote) {
    const key = noteKey(studentId, note.tutorId);
    await AsyncStorage.multiSet([[key, note.id], [`${key}:readThrough`, note.createdAt]]);
}

export async function loadTutorNoteMarker(studentId: string, tutorId: string): Promise<NoteMarker> {
    const key = noteKey(studentId, tutorId);
    const [[, id], [, readThrough]] = await AsyncStorage.multiGet([key, `${key}:readThrough`]);
    return { id, readThrough };
}

export async function unreadTutorNotes(studentId: string, notes: TutorNote[]) {
    return notes.length ? countUnreadNotes(notes, await loadTutorNoteMarker(studentId, notes[0].tutorId)) : 0;
}
