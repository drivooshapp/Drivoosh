import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import apiClient from './apiClient';
import { onSessionCleared } from './session';
import { markTutorNoteSeen, unreadTutorNotes } from '../utils/tutorNoteRead';
import { countUnreadNotes, unreadTotal, type TutorNote } from '../utils/inboxCounts';

export type PersonalNotice = {
    id: string; bookingId?: string; type?: string; readAt?: string; content: string;
    title: string; status: 'pending' | 'resolved'; createdAt: string;
};

type Inbox = {
    notices: PersonalNotice[]; notes: TutorNote[]; personalUnread: number | null; notesUnread: number | null;
    noticeError: boolean; notesError: boolean; loading: boolean;
};
const initial: Inbox = {
    notices: [], notes: [], personalUnread: null, notesUnread: null,
    noticeError: false, notesError: false, loading: true,
};

const InboxContext = createContext<(Inbox & {
    total: number;
    refresh: () => Promise<void>;
    setMessagesVisible: (visible: boolean) => void;
    readNotice: (id: string) => Promise<void>;
}) | null>(null);

export function StudentInboxProvider({ studentId, children }: { studentId: string; children: ReactNode }) {
    const [inbox, setInbox] = useState(initial);
    const [foreground, setForeground] = useState(AppState.currentState === 'active');
    const [messagesVisible, setVisible] = useState(false);
    const active = useRef(false);
    const controller = useRef<AbortController | null>(null);
    const inFlight = useRef<Promise<void> | null>(null);
    const noticeVersion = useRef(0);
    const reading = useRef(new Map<string, Promise<void>>());
    const seenNote = useRef<TutorNote | null>(null);

    const refresh = useCallback(() => {
        const signal = controller.current?.signal;
        if (!active.current || !signal || signal.aborted) return Promise.resolve();
        if (inFlight.current) return inFlight.current;
        const version = noticeVersion.current;
        const request = Promise.allSettled([
            apiClient.get<{ notifications: PersonalNotice[]; unread: number }>('/notification/student', { signal }),
            apiClient.get<TutorNote[]>('/tutorNote/allNotes', { signal }).then(async ({ data }) => ({
                notes: data,
                unread: await unreadTutorNotes(studentId, data),
            })).catch(error => {
                if (error.response?.status === 403) return { notes: [], unread: 0 };
                throw error;
            }),
        ]).then(([personal, tutor]) => {
            if (signal.aborted) return;
            setInbox(previous => {
                const noticeUpdate = version !== noticeVersion.current ? {} :
                    personal.status === 'fulfilled' ? {
                        notices: personal.value.data.notifications,
                        personalUnread: personal.value.data.unread,
                        noticeError: false,
                    } : { noticeError: true };
                const notesUpdate = tutor.status === 'fulfilled'
                    ? {
                        notes: tutor.value.notes,
                        notesUnread: seenNote.current && tutor.value.notes[0]?.tutorId === seenNote.current.tutorId
                            ? countUnreadNotes(tutor.value.notes, { id: seenNote.current.id, readThrough: seenNote.current.createdAt })
                            : tutor.value.unread,
                        notesError: false,
                    } : { notesError: true };
                return { ...previous, ...noticeUpdate, ...notesUpdate, loading: false };
            });
        }).finally(() => { if (inFlight.current === request) inFlight.current = null; });
        inFlight.current = request;
        return request;
    }, [studentId]);

    useEffect(() => {
        const lifetime = new AbortController();
        controller.current = lifetime;
        const onState = (state: string | null) => {
            active.current = state === 'active';
            setForeground(active.current);
            if (active.current) void refresh();
        };
        const listener = AppState.addEventListener('change', onState);
        const stopSession = () => {
            active.current = false;
            lifetime.abort();
            setForeground(false);
            setInbox(initial);
        };
        const unsubscribe = onSessionCleared(stopSession);
        onState(AppState.currentState);
        return () => {
            active.current = false;
            lifetime.abort();
            inFlight.current = null;
            listener.remove();
            unsubscribe();
        };
    }, [refresh]);

    useEffect(() => {
        if (!foreground) return;
        const timer = setInterval(() => { void refresh(); }, 30_000);
        return () => clearInterval(timer);
    }, [foreground, refresh]);

    const setMessagesVisible = useCallback((visible: boolean) => {
        setVisible(visible);
        void refresh();
    }, [refresh]);

    // Opening the bulletin marks the notes displayed there, never the private notices.
    useEffect(() => {
        const latest = inbox.notes[0];
        if (!foreground || !messagesVisible || !latest || seenNote.current?.id === latest.id) return;
        seenNote.current = latest;
        setInbox(previous => previous.notes[0]?.id === latest.id ? { ...previous, notesUnread: 0 } : previous);
        const signal = controller.current?.signal;
        void markTutorNoteSeen(studentId, latest).catch(() => {
            if (!signal?.aborted) setInbox(previous => ({ ...previous, notesError: true }));
        }).finally(() => { if (!signal?.aborted) void refresh(); });
    }, [foreground, inbox.notes, messagesVisible, refresh, studentId]);

    const readNotice = useCallback((id: string) => {
        const existing = reading.current.get(id);
        if (existing) return existing;
        const signal = controller.current?.signal;
        if (!signal || signal.aborted) return Promise.resolve();
        const request = apiClient.put(`/notification/student/${id}/read`, undefined, { signal }).then(async () => {
            if (signal.aborted) return;
            noticeVersion.current++;
            const readAt = new Date().toISOString();
            setInbox(previous => {
                if (!previous.notices.some(item => item.id === id && !item.readAt && item.status === 'pending')) return previous;
                return {
                    ...previous, noticeError: false,
                    personalUnread: previous.personalUnread === null ? null : Math.max(0, previous.personalUnread - 1),
                    notices: previous.notices.map(item => item.id === id ? { ...item, status: 'resolved', readAt } : item),
                };
            });
            await inFlight.current;
            if (!signal.aborted) void refresh();
        }).catch(() => {
            if (!signal.aborted) setInbox(previous => ({ ...previous, noticeError: true }));
        }).finally(() => { reading.current.delete(id); });
        reading.current.set(id, request);
        return request;
    }, [refresh]);

    const value = useMemo(() => ({
        ...inbox, total: unreadTotal(inbox.personalUnread, inbox.notesUnread), refresh, setMessagesVisible, readNotice,
    }), [inbox, refresh, setMessagesVisible, readNotice]);
    return <InboxContext.Provider value={value}>{children}</InboxContext.Provider>;
}

export function useStudentInbox() {
    const inbox = useContext(InboxContext);
    if (!inbox) throw new Error('Student inbox provider is missing');
    return inbox;
}
