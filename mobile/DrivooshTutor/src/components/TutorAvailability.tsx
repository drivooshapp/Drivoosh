import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Alert, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Calendar } from 'react-native-calendars';
import apiClient from '@/src/api/apiClient';

const labels = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const displayDate = (date: string) => date.split('-').reverse().join('/');
type Settings = { workingDays: number[]; dates: string[]; today: string };
type Change = { kind: 'week'; days: number[] } | { kind: 'block'; date: string };
type Preview = {
    confirmation: string;
    affected: { id: string; status: 'confirmed' | 'pending'; date: string; startTime: string; endTime: string; studentName: string }[];
};

export default function TutorAvailability({ hours, buffer, openMessages }: { hours: string; buffer: string; openMessages: (draft: string) => void }) {
    const [settings, setSettings] = useState<Settings | null>(null);
    const [days, setDays] = useState<number[]>([]);
    const [date, setDate] = useState('');
    const [calendar, setCalendar] = useState(false);
    const [messagePrompt, setMessagePrompt] = useState<{ date: string; draft: string } | null>(null);
    const [review, setReview] = useState<{ change: Change; preview: Preview } | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const running = useRef(false);
    const request = useRef(0);

    const fetchSettings = useCallback(async () => {
        const id = ++request.current;
        try {
            const { data } = await apiClient.get<Settings>('/tutor/availability');
            if (id !== request.current) return;
            setSettings(data);
            setDays(data.workingDays);
            setError('');
        } catch {
            if (id === request.current) setError('לא ניתן לטעון את הגדרות הזמינות.');
        }
    }, []);

    useFocusEffect(useCallback(() => {
        void fetchSettings();
        return () => { request.current++; };
    }, [fetchSettings]));

    const withSave = async (action: () => Promise<void>) => {
        if (running.current) return;
        running.current = true;
        request.current++;
        setBusy(true);
        setError('');
        try {
            await action();
        } catch (err: any) {
            setError(err.response?.data?.message || 'שמירת הזמינות נכשלה. נסו שוב.');
        } finally {
            running.current = false;
            setBusy(false);
        }
    };

    const accept = async (change: Change, preview: Preview, mode: 'block' | 'cancel') => {
        try {
            const response = await apiClient.post('/tutor/availability', {
                ...change, mode, confirmed: true, confirmation: preview.confirmation,
            });
            const { data } = response;
            setSettings(current => current ? { ...current, workingDays: data.workingDays, dates: data.dates } : null);
            setDays(data.workingDays);
            setReview(null);
            if (change.kind === 'block') setDate('');
            if (!data.changed || change.kind === 'week') {
                Alert.alert('הזמינות נשמרה', data.cancelled ? `בוטלו ${data.cancelled} שיעורים ובקשות.` : undefined);
                return;
            }
            const day = displayDate(change.date);
            const draft = data.cancelled
                ? `לתשומת לבכם, הזמנות חדשות לתאריך ${day} נחסמו. השיעורים והבקשות העתידיים שהושפעו בוטלו ונשלחו לתלמידים התראות אישיות.`
                : preview.affected.length
                    ? `לתשומת לבכם, לא ניתן לקבוע שיעורים חדשים לתאריך ${day}. שיעורים ובקשות שכבר נקבעו נשארים בתוקף.`
                    : `לתשומת לבכם, לא ניתן לקבוע שיעורים חדשים לתאריך ${day}.`;
            const todayNote = change.date === settings?.today && data.cancelled
                ? ' שיעורים שכבר התחילו או הסתיימו אינם מושפעים.' : '';
            setMessagePrompt({ date: day, draft: draft + todayNote });
        } catch (err: any) {
            if (err.response?.status === 409 && err.response.data?.confirmation) {
                setReview({ change, preview: err.response.data });
                setError('הזמינות או רשימת השיעורים השתנתה. יש לבדוק את הרשימה המעודכנת ולאשר שוב.');
                return;
            }
            throw err;
        }
    };

    const begin = (change: Change) => withSave(async () => {
        const { data } = await apiClient.post<Preview>('/tutor/availability', { ...change, mode: 'preview' });
        if (data.affected.length) {
            setReview({ change, preview: data });
        } else {
            await accept(change, data, 'block');
        }
    });

    const saveWeek = () => {
        if (days.length) return begin({ kind: 'week', days });
        Alert.alert('ביטול כל ימי הפעילות', 'תלמידים לא יוכלו לבצע הזמנות חדשות. לשמור את השינוי?', [
            { text: 'חזרה', style: 'cancel' },
            { text: 'המשך', onPress: () => begin({ kind: 'week', days }) },
        ]);
    };

    const remove = (value: string) => Alert.alert('הסרת החרגה', `להסיר את החסימה ל־${displayDate(value)}? הזמינות תחזור לפי ימי העבודה הקבועים.`, [
        { text: 'חזרה', style: 'cancel' },
        { text: 'הסרה', onPress: () => withSave(async () => {
            const { data } = await apiClient.delete(`/tutor/availability/exceptions/${value}`);
            setSettings(current => current ? { ...current, dates: data.dates } : null);
        }) },
    ]);
    const counts = review?.preview.affected.reduce((total, row) => {
        total[row.status]++;
        return total;
    }, { confirmed: 0, pending: 0 });
    const summary = counts ? `${counts.confirmed} שיעורים מאושרים ו־${counts.pending} בקשות ממתינות` : '';
    const nonWorking = date && settings && !settings.workingDays.includes(new Date(date + 'T00:00:00Z').getUTCDay());

    return (
        <View style={styles.section}>
            <Text style={styles.heading}>זמינות ושעות פעילות</Text>
            <View style={styles.details}>
                <View style={styles.row}><Text style={styles.body}>שעות פעילות</Text><Text style={styles.body}>{hours}</Text></View>
                <View style={styles.row}><Text style={styles.body}>מרווח בין שיעורים</Text><Text style={styles.body}>{buffer}</Text></View>
            </View>
            {settings ? <>
                <Text style={styles.subheading}>ימי פעילות שבועיים קבועים</Text>
                <Text style={styles.body}>{settings.workingDays.length ? settings.workingDays.map(day => labels[day]).join(', ') : 'אין ימי פעילות'}</Text>
                <View style={styles.days}>
                    {labels.map((label, day) => (
                        <TouchableOpacity key={label} disabled={busy} accessibilityRole="checkbox"
                            accessibilityState={{ checked: days.includes(day) }}
                            style={[styles.day, days.includes(day) && styles.active]}
                            onPress={() => setDays(current => current.includes(day) ? current.filter(value => value !== day) : [...current, day].sort())}>
                            <Text style={styles.body}>{label}</Text>
                        </TouchableOpacity>
                    ))}
                </View>
                <TouchableOpacity disabled={busy || String(days) === String(settings.workingDays)} style={styles.action} onPress={saveWeek}>
                    <Text style={styles.actionText}>שמירת ימי פעילות</Text>
                </TouchableOpacity>
                <View style={styles.divider} />
                <Text style={styles.subheading}>תאריכים חסומים</Text>
                {!settings.dates.length && <Text style={styles.empty}>אין תאריכים חסומים כרגע</Text>}
                <TouchableOpacity disabled={busy} style={styles.action} onPress={() => setCalendar(true)}>
                    <Text style={styles.actionText}>{date ? displayDate(date) : '+ הוספת תאריך לחסימה'}</Text>
                </TouchableOpacity>
                {!!nonWorking && <Text style={styles.body}>התאריך כבר אינו יום עבודה. אפשר לשמור החרגה גם אם ימי הפעילות ישתנו בעתיד.</Text>}
                {!!date && <TouchableOpacity disabled={busy || settings.dates.includes(date)} style={styles.action}
                    onPress={() => begin({ kind: 'block', date })}>
                    <Text style={styles.actionText}>{settings.dates.includes(date) ? 'התאריך כבר חסום' : 'שמירת החרגה'}</Text>
                </TouchableOpacity>}
                {settings.dates.map(value => <View key={value} style={styles.row}>
                    <Text style={styles.body}>{displayDate(value)}</Text>
                    <TouchableOpacity disabled={busy} onPress={() => remove(value)}><Text style={styles.actionText}>הסרה</Text></TouchableOpacity>
                </View>)}
            </> : <TouchableOpacity onPress={fetchSettings}><Text style={styles.actionText}>טעינת זמינות מחדש</Text></TouchableOpacity>}
            {!!error && !review && <Text style={styles.error}>{error}</Text>}

            <Modal visible={!!messagePrompt} transparent onRequestClose={() => setMessagePrompt(null)}>
                {messagePrompt && <View style={styles.overlay}><View style={styles.dialog}>
                    <Text style={styles.heading}>החרגה נשמרה</Text>
                    <Text style={styles.body}>מומלץ לעדכן את התלמידים על השינוי בזמינותך בתאריך {messagePrompt.date}.</Text>
                    <TouchableOpacity style={styles.action} onPress={() => {
                        setMessagePrompt(null);
                        openMessages(messagePrompt.draft);
                    }}>
                        <Text style={styles.actionText}>יצירת הודעה לתלמידים</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.action} onPress={() => setMessagePrompt(null)}>
                        <Text style={styles.actionText}>לא עכשיו</Text>
                    </TouchableOpacity>
                </View></View>}
            </Modal>
            <Modal visible={calendar} transparent onRequestClose={() => setCalendar(false)}>
                <View style={styles.overlay}><View style={styles.dialog}>
                    <Calendar minDate={settings?.today} onDayPress={day => { setDate(day.dateString); setCalendar(false); }} />
                    <TouchableOpacity style={styles.action} onPress={() => setCalendar(false)}><Text style={styles.actionText}>חזרה</Text></TouchableOpacity>
                </View></View>
            </Modal>
            <Modal visible={!!review} transparent onRequestClose={() => { if (!busy) setReview(null); }}>
                {review && <View style={styles.overlay}><View style={styles.dialog}>
                    <Text style={styles.heading}>שיעורים המושפעים מהחסימה</Text>
                    {!!error && <Text style={styles.error}>{error}</Text>}
                    <Text style={styles.body}>{summary}</Text>
                    <ScrollView style={styles.affected}>
                        {review.preview.affected.map(row => <View key={row.id} style={styles.lesson}>
                            <Text style={styles.body}>{row.studentName} · {displayDate(row.date)} · {row.startTime}–{row.endTime}</Text>
                            <Text style={styles.body}>{row.status === 'confirmed' ? 'מאושר' : 'ממתין'}</Text>
                        </View>)}
                    </ScrollView>
                    <TouchableOpacity disabled={busy} style={styles.action} onPress={() => withSave(() => accept(review.change, review.preview, 'block'))}>
                        <Text style={styles.actionText}>חסימת הזמנות חדשות בלבד</Text>
                    </TouchableOpacity>
                    {!!review.preview.affected.length && <TouchableOpacity disabled={busy} style={styles.action} onPress={() =>
                        Alert.alert('אישור ביטול מרוכז', `יבוטלו ${summary}. לתלמידים יישלחו התראות אישיות. להמשיך?`, [
                            { text: 'חזרה', style: 'cancel' },
                            { text: 'חסום ובטל', style: 'destructive', onPress: () => withSave(() => accept(review.change, review.preview, 'cancel')) },
                        ])}>
                        <Text style={styles.error}>חסימה וביטול שיעורים עתידיים</Text>
                    </TouchableOpacity>}
                    <TouchableOpacity disabled={busy} style={styles.action} onPress={() => { setReview(null); setError(''); }}>
                        <Text style={styles.actionText}>חזרה ללא שינוי</Text>
                    </TouchableOpacity>
                </View></View>}
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    section: { gap: 9, marginTop: 24, padding: 14, borderWidth: 1, borderColor: '#E2E8F0',
        borderRadius: 16, backgroundColor: '#F8FCFD' },
    details: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#CBD5E1', paddingBottom: 6 },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: '#CBD5E1' },
    subheading: { fontSize: 14, fontWeight: '700', color: '#0F172A', textAlign: 'right' },
    empty: { paddingVertical: 7, color: '#64748B', textAlign: 'right' },
    heading: { fontSize: 16, fontWeight: '700', color: '#0F172A', textAlign: 'right' },
    body: { color: '#334155', textAlign: 'right', writingDirection: 'rtl' },
    days: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 6 },
    day: { borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 9, paddingVertical: 6, paddingHorizontal: 8, backgroundColor: '#FFFFFF' },
    active: { backgroundColor: '#cffafe', borderColor: '#019cbb' },
    row: { flexDirection: 'row-reverse', justifyContent: 'space-between', paddingVertical: 8 },
    action: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
    actionText: { color: '#017f98', fontWeight: '600', textAlign: 'center' },
    error: { color: '#b91c1c', textAlign: 'right' },
    overlay: { flex: 1, justifyContent: 'center', padding: 20, backgroundColor: '#0007' },
    dialog: { padding: 16, borderRadius: 18, backgroundColor: 'white', gap: 8, maxHeight: '90%' },
    affected: { flexGrow: 0, maxHeight: 250 },
    lesson: { paddingVertical: 8, borderBottomWidth: 1, borderColor: '#e2e8f0' },
});
