import AddressPicker from '@/src/components/AddressPicker';
import { emptyAddress, fullAddress, pickupText, PickupMode } from '@/src/utils/address';
import { getSessionToken } from '../../api/session';
import { calendarDate, jerusalemClock, lessonDay, lessonInstant } from '../../utils/lessonTime';
import apiClient from '@/src/api/apiClient';
import LoadingScreen from '@/src/components/LoadingScreen';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Calendar, type DateData } from 'react-native-calendars';


export default function NewBookingScreen({ navigation }: any) {
    const focused = useIsFocused();
    const [dates, setDates] = useState<{ date: string; available: boolean }[] | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);
    const [availabilityError, setAvailabilityError] = useState('');
    const dateRequests = useRef(0);
    const slotRequests = useRef(0);
    const [token, setToken] = useState('');
    const [currentUserId, setCurrentUserId] = useState('');
    const [tutorId, setTutorId] = useState('');
    const [loading, setLoading] = useState(true);
    const [fetchingSlots, setFetchingSlots] = useState(false);
    const [showCalendar, setShowCalendar] = useState(false);
    const [lessonDate, setLessonDate] = useState('');
    const [startTime, setStartTime] = useState('');
    const selectedTime = useRef('');
    const chooseTime = (value: string) => {
        selectedTime.current = value;
        setStartTime(value);
    };
    const [homeAddress, setHomeAddress] = useState('');
    const [pickupChoice, setPickupChoice] = useState<PickupMode | null>(null);
    const [otherAddress, setOtherAddress] = useState(emptyAddress);
    const [freeLocation, setFreeLocation] = useState('');
    const pickupMode = pickupChoice === 'home' && !homeAddress
        ? 'free' : pickupChoice ?? (homeAddress ? 'home' : 'free');
    const pickupLocation = pickupText(pickupMode, homeAddress, otherAddress, freeLocation);
    const [notes, setNotes] = useState('');
    const [lessonDuration, setLessonDuration] = useState<number | null>(null);
    const [availableSlots, setAvailableSlots] = useState<string[]>([]);

    const getTextColor = (value: string) => (value ? '#333' : '#999');

    useFocusEffect(useCallback(() => {
        let active = true;
        setLoading(true);
        setDates(null);
        setRefreshKey(key => key + 1);
        const initializeData = async () => {
            try {
                const savedToken = await getSessionToken();
                const savedId = await AsyncStorage.getItem('currentUserId');
                if (!active) return;
                if (!savedToken || !savedId) {
                    setTutorId('');
                    Alert.alert('שגיאה', 'לא ניתן לטעון את החשבון. התחברו שוב.');
                    return;
                }
                setToken(savedToken);
                setCurrentUserId(savedId);
                await fetchProfile(() => active);
            } catch {
                if (active) setTutorId('');
            } finally {
                if (active) setLoading(false);
            }
        };
        void initializeData();
        return () => { active = false; };
    }, []));

    const fetchProfile = async (isActive: () => boolean) => {
        try {
            const response = await apiClient.get('/student/myProfile');
            if (!isActive()) return;
            const tutor = response.data?.chosenTutor?.id;
            setLessonDuration(response.data?.chosenTutor?.lessonDuration);

            if (!tutor) {
                setTutorId('');
                Alert.alert(
                    "אין מורה משויך",
                    "כדי לקבוע שיעור עליך לבחור מורה תחילה.",
                    [
                        {
                            text: "עבור לחיפוש",
                            onPress: () => navigation.navigate('SearchTutorsStack')
                        }
                    ],
                    { cancelable: false }
                );
                return false;
            }

            setTutorId(tutor);
            const street = response.data?.street || '';
            const city = response.data?.city || '';
            setHomeAddress(street.trim() && city.trim() ? fullAddress(city, street) : '');
            return true;

        } catch (error) {
            if (!isActive()) return;
            setTutorId('');
            console.error("שגיאה בטעינת הפרופיל:", error);
            Alert.alert("שגיאה", "בעיה בטעינת הפרופיל");
            navigation.navigate('History');
            return false;
        }
    };

    useFocusEffect(useCallback(() => {
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'active') setRefreshKey(key => key + 1);
        });
        return () => subscription.remove();
    }, []));

    useEffect(() => {
        if (!focused || !tutorId) return;
        const request = ++dateRequests.current;
        setDates(null);
        setAvailabilityError('');
        apiClient.get(`/booking/tutor/${tutorId}/availableDates`).then(({ data }) => {
            if (request === dateRequests.current) setDates(data.days);
        }).catch(() => {
            if (request === dateRequests.current) setAvailabilityError('לא ניתן לטעון תאריכים זמינים. נסו שוב.');
        });
        return () => { dateRequests.current++; };
    }, [focused, tutorId, refreshKey]);

    const selectedDateFormatted = lessonDate.split('/').reverse().join('-');
    const dateAvailable = !!dates?.some(day => day.date === selectedDateFormatted && day.available);
    const minDateStr = dates?.[0]?.date ?? jerusalemClock().date;
    const maxDateStr = dates?.[dates.length - 1]?.date ?? minDateStr;

    useEffect(() => {
        setAvailableSlots([]);
        setFetchingSlots(false);
        if (!focused || !tutorId || lessonDate.length !== 10 || !dates) return;
        if (!dateAvailable) {
            setLessonDate('');
            chooseTime('');
            setAvailabilityError('התאריך שנבחר אינו זמין. בחרו תאריך אחר.');
            return;
        }
        const request = ++slotRequests.current;
        setFetchingSlots(true);
        apiClient.get<string[]>(`/booking/tutor/${tutorId}/availableSlots`, { params: { date: selectedDateFormatted } })
            .then(({ data }) => {
                if (request !== slotRequests.current) return;
                const slots = Array.isArray(data) ? data : [];
                setAvailableSlots(slots);
                if (selectedTime.current && !slots.includes(selectedTime.current.padStart(5, '0'))) {
                    chooseTime('');
                    setAvailabilityError('השעה שנבחרה כבר אינה זמינה. בחרו שעה אחרת.');
                } else {
                    setAvailabilityError('');
                }
                if (!slots.length) setAvailabilityError('אין שעות פנויות בתאריך שנבחר.');
            })
            .catch(() => {
                if (request !== slotRequests.current) return;
                chooseTime('');
                setAvailabilityError('לא ניתן לטעון שעות פנויות. נסו שוב.');
            })
            .finally(() => {
                if (request === slotRequests.current) setFetchingSlots(false);
            });
        return () => { slotRequests.current++; };
    }, [focused, tutorId, lessonDate, selectedDateFormatted, dateAvailable, dates]);

    const validateAndSetDate = (dateStr: string) => {
        const parts = dateStr.split('/');
        if (parts.length !== 3 || parts[2].length !== 4) return;

        const date = parts.slice().reverse().join('-');
        const inputDate = calendarDate(date);
        const isValidDate = Number.isFinite(inputDate.getTime()) && lessonDay(inputDate) === date;

        if (!isValidDate) {
            Alert.alert('שגיאה', 'נא להזין תאריך תקין בלוח השנה');
            setLessonDate('');
            setAvailableSlots([]);
            return;
        }

        if (dates && (date < minDateStr || date > maxDateStr)) {
            Alert.alert('טווח לא חוקי', 'ניתן להזמין שיעור רק לשבוע הקרוב');
            setLessonDate('');
            setAvailableSlots([]);
            return;
        }
    };

    const handleDateTyping = (text: string) => {
        const cleaned = text.replace(/\D/g, '');
        let formatted = cleaned;

        if (cleaned.length <= 2) {
            formatted = cleaned;
        } else if (cleaned.length <= 4) {
            formatted = `${cleaned.slice(0, 2)}/${cleaned.slice(2)}`;
        } else {
            formatted = `${cleaned.slice(0, 2)}/${cleaned.slice(2, 4)}/${cleaned.slice(4, 8)}`;
        }

        chooseTime('');
        setLessonDate(formatted);

        if (cleaned.length === 8) {
            validateAndSetDate(formatted);
        }
    };

    const handleTimeTyping = (text: string) => {
        const cleaned = text.replace(/\D/g, '');
        let formatted = cleaned;
        if (cleaned.length >= 3) formatted = `${cleaned.slice(0, 2)}:${cleaned.slice(2, 4)}`;
        const hours = parseInt(cleaned.slice(0, 2));
        const mins = parseInt(cleaned.slice(2, 4));
        if (hours > 23) formatted = '23' + (formatted.length > 2 ? formatted.slice(2) : '');
        if (mins > 59) formatted = formatted.slice(0, 3) + '59';
        chooseTime(formatted);
    };

    const handleBooking = async () => {
        if (!lessonDate || !startTime || !pickupLocation) {
            Alert.alert("שגיאה", "נא למלא תאריך, שעה ומיקום איסוף");
            return;
        }

        if (pickupLocation.length > 255) {
            Alert.alert('שגיאה', 'מיקום האיסוף יכול לכלול עד 255 תווים');
            return;
        }

        if (!dateAvailable || fetchingSlots || !availableSlots.includes(startTime.padStart(5, '0'))) {
            Alert.alert('המועד אינו זמין', 'בחרו תאריך ושעה מרשימת הזמנים הפנויים.');
            return;
        }

        const normalizeTime = (time: string) => time.padStart(5, '0');

        const [d, m, y] = lessonDate.split('/');
        const formattedDateForServer = `${y}-${m}-${d}`;
        if (!(lessonInstant(formattedDateForServer, startTime) > new Date())) {
            Alert.alert("שגיאה", "לא ניתן לקבוע שעה שכבר עברה היום");
            return;
        }

        setLoading(true);

        const bookingData = {
            lessonDate: formattedDateForServer,
            startTime: normalizeTime(startTime),
            tutorId,
            pickupLocation,
            notes
        };

        try {
            const response = await apiClient.post(
                `/booking/${currentUserId}/newBooking`,
                bookingData,
                { headers: { Authorization: `Bearer ${token}` } }
            );

            if (response.status === 201) {
                Alert.alert("בוצע", "הבקשה נשלחה לאישור המורה");

                setLessonDate('');
                chooseTime('');
                setPickupChoice(null);
                setOtherAddress(emptyAddress);
                setFreeLocation('');
                setNotes('');
                setAvailableSlots([]);

                navigation.goBack();
            }
        } catch (error: any) {
            if (error.response?.status === 409) {
                chooseTime('');
                setRefreshKey(key => key + 1);
                Alert.alert('המועד אינו זמין', 'הזמינות השתנתה. בחרו מועד חדש.');
            } else if (error.response) {
                const serverMessage = error.response.data?.message || "שגיאה בלוגיקת השרת";
                const serverDetails = error.response.data?.details || "";

                Alert.alert("שגיאה מהשרת", `${serverMessage} ${serverDetails}`);
            } else if (error.request) {
                Alert.alert("שגיאת תקשורת", "השרת לא מגיב. בדוק את החיבור לאינטרנט.");
            } else {
                Alert.alert("שגיאה", "תקלה לא צפויה בשליחת הבקשה");
            }
        } finally {
            setLoading(false);
        }
    };

    if (loading) return <LoadingScreen />;

    return (
        <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.title}>שנתאם שיעור חדש?</Text>

            <Text style={styles.label}>תאריך השיעור</Text>
            {!!availabilityError && <TouchableOpacity onPress={() => setRefreshKey(key => key + 1)}>
                <Text style={styles.label}>{availabilityError}</Text>
            </TouchableOpacity>}
            <View style={styles.inputWrapper}>
                <TextInput
                    style={[styles.input, { color: getTextColor(lessonDate) }]}
                    value={lessonDate}
                    onChangeText={handleDateTyping}
                    placeholder="DD/MM/YYYY"
                    keyboardType="numeric"
                    maxLength={10}
                />
                <TouchableOpacity onPress={() => { setShowCalendar(true); setRefreshKey(key => key + 1); }}>
                    <Ionicons name="calendar-outline" style={styles.inputIcon} />
                </TouchableOpacity>
            </View>

            <Text style={styles.label}>שעות פנויות</Text>
            <View style={{ minHeight: 60 }}>
                {fetchingSlots ? (
                    <ActivityIndicator color="#00C2E8" style={{ alignSelf: 'center', marginTop: 10 }} />
                ) : (
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        style={styles.timeList}
                        contentContainerStyle={{
                            flexGrow: 1,
                            justifyContent: availableSlots.length > 0 ? 'flex-start' : 'flex-end'
                        }}
                    >
                        {availableSlots.length > 0 ? (
                            availableSlots.map((slot) => (
                                <TouchableOpacity
                                    key={slot}
                                    style={[styles.timeTag, startTime === slot && styles.timeTagSelected]}
                                    onPress={() => chooseTime(slot)}
                                >
                                    <Text style={[styles.timeTagText, startTime === slot && styles.timeTagTextSelected]}>
                                        {slot}
                                    </Text>
                                </TouchableOpacity>
                            ))
                        ) : (
                            <Text style={{ color: '#999', textAlign: 'right', width: '100%' }}>
                                {lessonDate.length === 10 ? "אין שעות פנויות לתאריך זה" : "בחר תאריך כדי לראות שעות"}
                            </Text>
                        )}
                    </ScrollView>
                )}
            </View>

            <View style={[styles.inputWrapper, { marginTop: 10 }]}>
                <TextInput
                    style={[styles.input, { color: getTextColor(startTime) }]}
                    value={startTime}
                    onChangeText={handleTimeTyping}
                    placeholder="HH:MM"
                    keyboardType="numeric"
                    maxLength={5}
                />
                <Ionicons name="time-outline" style={styles.inputIcon} />
            </View>

            {lessonDuration && (
                <View style={styles.durationRow}>
                    <Text style={styles.durationValue}>{lessonDuration} דקות</Text>
                    <Text style={styles.durationHint}>  •  משך השיעור</Text>
                </View>
            )}

            <Text style={styles.label}>מיקום איסוף</Text>
            {([
                { mode: 'home', label: 'כתובת המגורים שלי' },
                { mode: 'other', label: 'כתובת איסוף אחרת' },
                { mode: 'free', label: 'מיקום חופשי' },
            ] as const).filter(option => option.mode !== 'home' || homeAddress).map(({ mode, label }) => (
                <TouchableOpacity
                    key={mode}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: pickupMode === mode }}
                    style={styles.pickupOption}
                    onPress={() => setPickupChoice(mode)}
                >
                    <Ionicons name={pickupMode === mode ? 'radio-button-on' : 'radio-button-off'} size={18} color="#0194b1" />
                    <View style={styles.pickupOptionText}>
                        <Text style={styles.pickupLabel}>{label}</Text>
                        {mode === 'home' && <Text style={styles.pickupPreview}>{homeAddress}</Text>}
                    </View>
                </TouchableOpacity>
            ))}

            {pickupMode === 'other' && <AddressPicker value={otherAddress} onChange={setOtherAddress} />}
            {pickupMode === 'free' && (
                <View style={styles.inputWrapper}>
                    <TextInput
                        style={[styles.input, { color: getTextColor(freeLocation) }]}
                        value={freeLocation}
                        onChangeText={setFreeLocation}
                        accessibilityLabel="תיאור מיקום"
                        placeholder="ליד הכניסה לתחנה המרכזית"
                        maxLength={255}
                    />
                    <Ionicons name="location-outline" style={styles.inputIcon} />
                </View>
            )}

            <Text style={styles.label}>הערות למורה (אופציונלי)</Text>
            <View style={[styles.inputWrapper, styles.textAreaWrapper]}>
                <TextInput
                    style={[styles.input, styles.textArea, { color: getTextColor(notes) }]}
                    value={notes}
                    onChangeText={setNotes}
                    placeholder="דגשים מיוחדים לשיעור..."
                    multiline
                    numberOfLines={3}
                />
                <Ionicons name="chatbubble-ellipses-outline" style={styles.inputAreaIcon} />
            </View>

            <TouchableOpacity
                style={[styles.submitButton, loading && { opacity: 0.7 }]}
                onPress={handleBooking}
                disabled={loading}
            >
                {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>קבע שיעור</Text>}
            </TouchableOpacity>

            <Modal visible={showCalendar} transparent animationType="fade" onRequestClose={() => setShowCalendar(false)}>
                <View style={styles.modalOverlay}>
                    <View style={styles.calendarContainer}>
                        {dates ? <Calendar
                            minDate={minDateStr}
                            maxDate={maxDateStr}
                            disableAllTouchEventsForDisabledDays
                            onDayPress={(day: DateData) => {
                                if (!dates.some(value => value.date === day.dateString && value.available)) return;
                                chooseTime('');
                                setLessonDate(day.dateString.split('-').reverse().join('/'));
                                setShowCalendar(false);
                            }}
                            markedDates={Object.fromEntries(dates.map(day => [day.date, {
                                disabled: !day.available, disableTouchEvent: !day.available,
                                selected: day.available && day.date === selectedDateFormatted,
                                selectedColor: '#00C2E8',
                            }]))}
                            theme={{ todayTextColor: '#00C2E8', arrowColor: '#00C2E8', textDisabledColor: '#94a3b8' }}
                        /> : availabilityError ? (
                            <TouchableOpacity onPress={() => setRefreshKey(key => key + 1)}>
                                <Text style={styles.label}>לא ניתן לטעון זמינות. נסו שוב.</Text>
                            </TouchableOpacity>
                        ) : <ActivityIndicator color="#00C2E8" />}

                        <TouchableOpacity
                            style={styles.closeButton}
                            onPress={() => setShowCalendar(false)}
                        >
                            <Text style={styles.closeButtonText}>ביטול</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    pickupOption: { flexDirection: 'row-reverse', alignItems: 'center', gap: 8, paddingVertical: 8, minHeight: 44 },
    pickupOptionText: { flex: 1 },
    pickupLabel: { color: '#333', textAlign: 'right', writingDirection: 'rtl' },
    pickupPreview: { color: '#0194b1', textAlign: 'right', writingDirection: 'rtl' },
    container: { flex: 1, backgroundColor: '#fff' },
    content: { padding: 25 },
    title: { fontSize: 21, fontWeight: 'bold', color: '#333', textAlign: 'right', marginBottom: 5 },
    label: { fontSize: 16, fontWeight: '600', color: '#555', textAlign: 'right', marginBottom: 8, marginTop: 30 },
    inputWrapper: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f9f9f9', borderRadius: 12, borderWidth: 1, borderColor: '#eee', height: 55 },
    textAreaWrapper: { height: 100, alignItems: 'flex-start' },
    input: { flex: 1, textAlign: 'right', fontSize: 16, writingDirection: 'rtl' },
    textArea: { textAlignVertical: 'top', paddingTop: 15 },
    inputIcon: { fontSize: 24, color: '#00C2E8', marginLeft: 10, marginRight: 10 },
    inputAreaIcon: { fontSize: 24, color: '#00C2E8', marginLeft: 10, marginRight: 10, marginTop: 10 },
    timeList: { flexDirection: 'row', marginVertical: 8 },
    timeTag: { backgroundColor: '#f0f0f0', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, marginRight: 10, borderWidth: 1, borderColor: '#ddd', height: 45, justifyContent: 'center' },
    timeTagSelected: { backgroundColor: '#00C2E8', borderColor: '#00C2E8' },
    timeTagText: { color: '#555', fontWeight: '600' },
    timeTagTextSelected: { color: '#fff' },
    durationRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5, marginTop: 6, marginBottom: 2, },
    durationHint: { fontSize: 13, color: '#aaaaaa', textAlign: 'right', includeFontPadding: false, lineHeight: 16, },
    durationValue: { fontSize: 13, fontWeight: '700', color: '#00C2E8', includeFontPadding: false, lineHeight: 16, },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' },
    calendarContainer: { backgroundColor: '#fff', borderRadius: 20, padding: 15, width: '90%' },
    closeButton: { marginTop: 15, alignItems: 'center', padding: 12, backgroundColor: '#f0f0f0', borderRadius: 10 },
    closeButtonText: { color: '#333', fontWeight: 'bold' },
    submitButton: { backgroundColor: '#00C2E8', padding: 18, borderRadius: 15, alignItems: 'center', marginTop: 40, marginBottom: 40 },
    submitText: { color: '#fff', fontSize: 18, fontWeight: 'bold' }
});