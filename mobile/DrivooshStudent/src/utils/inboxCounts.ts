export type TutorNote = { id: string; tutorId: string; content: string; createdAt: string };
export type NoteMarker = { id: string | null; readThrough: string | null };

export function countUnreadNotes(notes: TutorNote[], marker: NoteMarker) {
    const index = notes.findIndex(note => note.id === marker.id);
    if (index >= 0) return index;
    if (marker.readThrough) {
        const timestamp = Date.parse(marker.readThrough);
        if (Number.isFinite(timestamp)) return notes.filter(note => Date.parse(note.createdAt) > timestamp).length;
    }
    return notes.length;
}

export function unreadTotal(personal: number | null, tutorNotes: number | null) {
    return (personal ?? 0) + (tutorNotes ?? 0);
}
