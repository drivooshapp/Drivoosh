const actionTypes = new Set(['BOOKING_REQUESTED', 'PENDING_LESSON_FORM', 'STUDENT_QUIT_PENDING_GOALS']);

type Notice = { type: string; status: string; readAt?: string | null };

export const isActionNotice = (notice: Notice) => actionTypes.has(notice.type);

export function presentNotifications<T extends Notice>(notices: T[]) {
    const active = notices.filter(notice => !isActionNotice(notice) || notice.status === 'pending');
    return {
        active,
        unread: active.filter(notice => !notice.readAt && notice.status === 'pending').length,
        pendingActions: active.filter(isActionNotice).length,
    };
}
