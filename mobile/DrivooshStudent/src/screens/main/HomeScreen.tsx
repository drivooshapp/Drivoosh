import { useStudentInbox } from '../../api/studentInbox';
import { calendarDate, jerusalemClock, lessonDay, lessonInstant } from '../../utils/lessonTime';
import LoadingScreen from '@/src/components/LoadingScreen';
import ProgressCircle from '@/src/components/ProgressCircle';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useRef, useState } from 'react';
import { Alert, AppState, Image, Linking, Modal, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import apiClient from '../../api/apiClient';

type UserType = {
  id?: string;
  firstName?: string;
  lastName?: string;
  profileImage?: string;
  chosenTutor?: {
    id: string;
    pricePerLesson: number;
    user: {
      firstName: string;
      lastName: string;
      profileImage: string;
      phoneNumber: string;
    };
  };
};

interface Lesson {
  id: string;
  lessonDate: string;
  startTime: string;
  endTime: string;
  status: string;
  pickupLocation: string;
  priceAtBooking: number;
  tutorId: string;
  tutor?: {
    user: UserType;
  };
}

const getGreetingByTime = () => {
  const h = Number(jerusalemClock().time.slice(0, 2));
  if (h < 12) return 'בוקר טוב';
  if (h < 18) return 'צהריים טובים';
  return 'ערב טוב';
};

const getLessonDateTime = (lesson: Lesson) => lessonInstant(lesson.lessonDate, lesson.startTime);

const formatDate = (date: string) =>
  calendarDate(lessonDay(date)).toLocaleDateString('he-IL', { timeZone: 'UTC' });

const getDayName = (date: string) =>
  calendarDate(lessonDay(date)).toLocaleDateString('he-IL', { weekday: 'long', timeZone: 'UTC' });

export default function HomeScreen({ navigation, route }: any) {
  const lessonSequence = useRef(0);
  const { personalUnread: unread, notesUnread, noticeError, notesError } = useStudentInbox();
  const inboxError = noticeError || notesError;
  const [userId, setUserId] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>('');
  const [tutorId, setTutorId] = useState('');
  const [chosenTutorData, setChosenTutorData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [nextLesson, setNextLesson] = useState<Lesson | null>(null);
  const [upcomingLessons, setUpcomingLessons] = useState<Lesson[]>([]);
  const [completedCount, setCompletedCount] = useState(0);
  const [completedGoalsCount, setCompletedGoalsCount] = useState(0);
  const [selectedLesson, setSelectedLesson] = useState<Lesson | null>(null);
  const [modalVisible, setModalVisible] = useState(false);

  const openLessonDetails = (lesson: Lesson) => {
    setSelectedLesson(lesson);
    setModalVisible(true);
  };

  const alertBookingId = route.params?.alertBookingId;
  useFocusEffect(useCallback(() => {
    if (!alertBookingId) return;
    let active = true;
    apiClient.get<Lesson>(`/booking/booking/${alertBookingId}`).then(({ data }) => {
      if (!active) return;
      if (data.status === 'confirmed' && lessonInstant(data.lessonDate, data.endTime) > new Date()) openLessonDetails(data);
      else Alert.alert('פרטי שיעור', 'השיעור כבר אינו מופיע ברשימת השיעורים הקרובים.');
    }).catch(() => { if (active) Alert.alert('פרטי שיעור', 'לא ניתן להציג את השיעור כרגע.'); })
      .finally(() => { if (active) navigation.setParams({ alertBookingId: undefined }); });
    return () => { active = false; };
  }, [alertBookingId, navigation]));

  const fetchData = async () => {
    const now = new Date();
    const request = ++lessonSequence.current;

    try {

      const profileRes = await apiClient.get('/student/myProfile');
      if (request !== lessonSequence.current) return;
      setUserId(profileRes.data?.id);
      setUserName(profileRes.data?.firstName);

      if (profileRes.data?.chosenTutor) {
        setChosenTutorData(profileRes.data.chosenTutor);
        setTutorId(profileRes.data.chosenTutor.id);
      } else {
        setChosenTutorData(null);
        setTutorId('');
      }

      const tutor = profileRes.data?.chosenTutor?.id;
      const lessonsRes = await apiClient.get('/booking/myHistory');
      if (request !== lessonSequence.current) return;
      const bookings: Lesson[] = lessonsRes.data || [];
      const goalProgressList = profileRes.data?.goalsProgress || [];
      const checkedGoals = goalProgressList.filter((g: any) => g.isChecked === true).length;
      setCompletedGoalsCount(checkedGoals);

      if (tutor) {
        const future = bookings
          .filter(b =>
            b.tutorId === tutor && (
              (b.status === 'confirmed' && lessonInstant(b.lessonDate, b.endTime) > now) ||
              (b.status === 'pending' && getLessonDateTime(b) > now)
            )
          )
          .sort((a, b) =>
            getLessonDateTime(a).getTime() - getLessonDateTime(b).getTime()
          );

        setNextLesson(future[0] || null);

        const upcoming = future.slice(1);
        setUpcomingLessons(upcoming);

        const completedWithCurrentTutor = bookings.filter(
          booking => booking.tutorId === tutor && booking.status === 'completed'
        ).length;

        setCompletedCount(completedWithCurrentTutor);

      } else {
        setChosenTutorData(null);
        setTutorId('');
        setNextLesson(null);
        setUpcomingLessons([]);
        setCompletedCount(0);
      }
    } catch (e) {
      if (request !== lessonSequence.current) return;
      console.error(e);
      Alert.alert("שגיאה", "בעיה בטעינת נתונים");
    } finally {
      if (request === lessonSequence.current) setLoading(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchData();
      const subscription = AppState.addEventListener('change', state => {
        if (state === 'active') fetchData();
      });
      return () => { lessonSequence.current++; subscription.remove(); };
    }, [])
  );

  useFocusEffect(useCallback(() => {
    if (!nextLesson) return;
    const now = Date.now();
    const boundary = [
      getLessonDateTime(nextLesson).getTime(),
      lessonInstant(nextLesson.lessonDate, nextLesson.endTime).getTime(),
    ].find(time => time > now);
    if (!boundary) return;
    const timer = setTimeout(fetchData, Math.max(1, boundary - Date.now()));
    return () => clearTimeout(timer);
  }, [nextLesson]));

  const STATUS_TRANSLATIONS: Record<string, string> = {
    pending: 'ממתין לאישור',
    confirmed: 'מאושר',
    completed: 'בוצע',
    cancelled: 'בוטל',
  };

  const getStatusColor = (status: string) => {
    return status === 'confirmed' ? '#18875b' : '#000000';
  };

  const handleLessonCancel = async (lesson: Lesson) => {
    const handleCallTutor = async () => {
      const phoneNumber = chosenTutorData?.user?.phoneNumber;
      if (!phoneNumber) {
        Alert.alert('שגיאה', 'מספר הטלפון של המורה לא זמין');
        return;
      }
      try {
        await Linking.openURL(`tel:${phoneNumber}`);
      } catch (err) {
        Alert.alert('שגיאה', 'אירעה תקלה בניסיון לבצע שיחה');
      }
    };

    Alert.alert('ביטול שיעור', 'האם אתה בטוח שברצונך לבטל את השיעור?', [
      { text: 'חזור', style: 'cancel' },
      {
        text: 'בטל שיעור',
        style: 'destructive',

        onPress: async () => {
          try {
            setLoading(true);

            const response = await apiClient.put(`/booking/cancel/${lesson.id}`);

            if (response.data?.success === false) {
              const errorMessage = response.data?.message || 'ביטול חסום';

              Alert.alert(
                'שגיאה',
                errorMessage,
                [
                  { text: 'סגור', style: 'cancel' },
                  { text: 'התקשר', onPress: handleCallTutor }
                ]
              );
              return;
            }

            Alert.alert('בוצע', 'השיעור בוטל בהצלחה');
            fetchData();

          } catch (e: any) {
            console.error(e);
            const errorMessage = e.response?.data?.message || 'נסה שוב מאוחר יותר';
            Alert.alert('שגיאה', errorMessage);
          } finally {
            setLoading(false);
          }
        }
      }
    ]);
  };

  if (loading) return <LoadingScreen />;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <ScrollView contentContainerStyle={styles.scrollContent}>

        <View style={styles.welcomeContainer}>
          <Text style={styles.headerTitle}>
            {getGreetingByTime()}
            {userName && (<><Text>, </Text>
              <Text style={styles.userNameText}>{userName}</Text></>)}
          </Text>
        </View>

        <Section
          title="כמה התקדמנו בדרך לרישיון"
          action={
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="צפייה בטופס המטרות"
              hitSlop={12}
              activeOpacity={0.7}
              onPress={() => navigation.navigate('ProgressForm', { studentId: userId })}
            >
              <Ionicons name="chevron-back-outline" size={20} color="#0194b1" />
            </TouchableOpacity>
          }
        >
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="צפייה בהתקדמות ובטופס המטרות"
            onPress={() => navigation.navigate('ProgressForm', { studentId: userId })}>
            <View style={styles.progressWrapper}>
              <ProgressCircle
                progress={(completedGoalsCount / 52) * 100}
                size={135}
                strokeWidth={8}
              />
              <Text style={styles.goalsProgressText}>
                {`${completedGoalsCount} מתוך 52 הושלמו`}
              </Text>
            </View>
          </TouchableOpacity>
        </Section>

        {nextLesson && (
          <Section
            title="השיעור הקרוב"
            action={
              <TouchableOpacity onPress={() => handleLessonCancel(nextLesson)}>
                <Text style={styles.blueLink}>ביטול</Text>
              </TouchableOpacity>
            }
          >
            <View style={styles.nextLessonDetails}>
              <Row
                icon="time-outline"
                text={`${getDayName(nextLesson.lessonDate)}, ${formatDate(nextLesson.lessonDate)}\n${nextLesson.startTime.slice(0, 5)} - ${nextLesson.endTime.slice(0, 5)}`}
              />
              <Row icon="location-outline" text={nextLesson.pickupLocation} />
              <Row
                icon="information-circle-outline"
                text={
                  <Text>
                    <Text style={{ fontWeight: 'bold' }}>סטטוס: </Text>
                    <Text style={{ fontWeight: 'bold', color: getStatusColor(nextLesson.status) }}>
                      {STATUS_TRANSLATIONS[nextLesson.status] || nextLesson.status}
                    </Text>
                  </Text>
                }
              />
            </View>
          </Section>
        )}

        {((unread ?? 0) > 0 || (notesUnread ?? 0) > 0 || inboxError) && (
          <TouchableOpacity accessibilityRole="button" style={styles.inboxRow} onPress={() => navigation.navigate('Messages')}>
            <Ionicons name="notifications-outline" color="#019cbb" size={20} />
            <Text style={styles.inboxText}>{[
              unread ? `${unread} התראות חדשות` : '',
              notesUnread === 1 ? 'הודעה חדשה מהמורה' : notesUnread ? `${notesUnread} הודעות חדשות מהמורה` : '',
              inboxError ? 'לא ניתן לרענן עדכונים כרגע' : '',
            ].filter(Boolean).join(' · ')}</Text>
            <Ionicons name="chevron-back" size={14} color="#64748b" />
          </TouchableOpacity>
        )}

        {upcomingLessons.length > 0 && (
          <Section title="שיעורים הבאים">
            {upcomingLessons.map((item) => (
              <TouchableOpacity key={item.id} style={styles.upcomingLessonRow} onPress={() => openLessonDetails(item)}>
                <Ionicons name="chevron-back" size={18} color="#ccc" />
                <View style={styles.upcomingLessonText}>
                  <Text style={styles.upcomingTime}>
                    {`${item.startTime.slice(0, 5)} - ${item.endTime.slice(0, 5)}`}
                  </Text>
                  <Text style={styles.upcomingDayDate}>
                    {formatDate(item.lessonDate)}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </Section>
        )}

        <TouchableOpacity
          onPress={() => {
            if (chosenTutorData) {
              navigation.navigate('SearchTutorsStack', {
                screen: 'TutorDetails',
                params: { tutorId: chosenTutorData.id },
              });
            } else {
              navigation.navigate('SearchTutorsStack', {
                screen: 'SearchMain',
              });
            }
          }}
        >
          <Section title="המורה שלי">
            <View style={styles.teacherRow}>
              {chosenTutorData && (
                chosenTutorData.user.profileImage ? (
                  <Image
                    source={{ uri: chosenTutorData.user.profileImage }}
                    style={styles.teacherAvatar}
                  />
                ) : (
                  <View style={[styles.teacherAvatar, styles.avatarPlaceholder]}>
                    <Text style={styles.avatarInitial}>
                      {chosenTutorData.user.firstName?.[0]?.toUpperCase() || '?'}
                    </Text>
                  </View>
                )
              )}
              <View style={styles.teacherInfo}>
                <Text style={[styles.teacherName, !chosenTutorData && { color: '#999' }]}>
                  {chosenTutorData
                    ? `${chosenTutorData.user.firstName} ${chosenTutorData.user.lastName}`
                    : 'טרם נבחר מורה'}
                </Text>
                {chosenTutorData && (
                  <Text style={styles.teacherSubtext}>
                    {completedCount === 0
                      ? 'טרם בוצעו שיעורים'
                      : completedCount === 1
                        ? 'שיעור אחד בוצע'
                        : `בוצעו ${completedCount} שיעורים`}
                  </Text>
                )}
              </View>
            </View>
          </Section>
        </TouchableOpacity>

        <Section title="שיעורים שבוצעו">
          <TouchableOpacity
            style={styles.prevLessonsRow}
            onPress={() => navigation.navigate('History')}
          >
            <Ionicons name="chevron-back-outline" size={20} color="#0194b1" />
            <Text style={styles.blueLink}>היסטוריית שיעורים קודמים</Text>
          </TouchableOpacity>
        </Section>

      </ScrollView>

      <Modal
        animationType="fade"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
        statusBarTranslucent
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            {selectedLesson && (
              <>
                <View style={styles.modalHeader}>
                  <TouchableOpacity onPress={() => setModalVisible(false)}>
                    <Ionicons name="close" size={24} color="#333" />
                  </TouchableOpacity>
                  <Text style={styles.modalTitle}>פרטי שיעור</Text>
                </View>

                <View style={styles.modalBody}>
                  <Row icon="calendar-outline" text={`${getDayName(selectedLesson.lessonDate)}, ${formatDate(selectedLesson.lessonDate)}`} />
                  <Row icon="time-outline" text={`${selectedLesson.startTime.slice(0, 5)} - ${selectedLesson.endTime.slice(0, 5)}`} />
                  <Row icon="location-outline" text={selectedLesson.pickupLocation} />

                  <View style={styles.separator} />

                  <View style={styles.statusRowModal}>
                    <Row
                      icon="information-circle-outline"
                      text={
                        <View style={{ justifyContent: 'center' }}>
                          <Text style={{ fontWeight: 'bold', lineHeight: 24 }}>
                            <Text style={{ fontWeight: 'bold' }}>סטטוס: </Text>
                            <Text style={{ color: getStatusColor(selectedLesson.status) }}>
                              {STATUS_TRANSLATIONS[selectedLesson.status] || selectedLesson.status}</Text>
                          </Text>
                        </View>
                      }
                    />
                  </View>

                  <TouchableOpacity
                    style={styles.cancelButton}
                    onPress={() => {
                      setModalVisible(false);
                      handleLessonCancel(selectedLesson);
                    }}
                  >
                    <Text style={styles.cancelButtonText}>ביטול שיעור</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const Section = ({ title, children, action }: any) => (
  <View style={styles.sectionCard}>
    <View style={styles.sectionHeaderRow}>
      {action || <View />}
      <Text style={styles.sectionTitle}>{title}</Text>
    </View>
    {children}
  </View>
);

const Row = ({ icon, text }: { icon: any; text: any }) => (
  <View style={styles.detailRow}>
    <Text style={styles.detailText}>{text}</Text>
    <Ionicons name={icon} size={22} color="#555" style={styles.detailIcon} />
  </View>
);

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f4f7f8' },
  scrollContent: { paddingHorizontal: 20, paddingBottom: 30 },
  welcomeContainer: { paddingHorizontal: 24, paddingBottom: 20, alignItems: 'flex-end', },
  headerTitle: { fontSize: 20, fontWeight: '700', color: '#1e293b', textAlign: 'right', },
  userNameText: { color: '#0194b1', },
  headerSubtitle: { fontSize: 14, fontWeight: '600', color: '#919596', marginTop: 4, textAlign: 'right', },
  progressWrapper: { alignItems: 'center', paddingVertical: 10 },
  goalsProgressText: { textAlign: 'center', color: '#666', marginTop: 10 },
  nextLessonCard: { backgroundColor: '#f0f9ff', borderColor: '#b3e5fc', borderWidth: 1.5 },
  sectionCard: { backgroundColor: '#fff', padding: 18, borderRadius: 16, marginTop: 15, borderWidth: 1, borderColor: '#edf2f400' },
  sectionHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 15, alignItems: 'center' },
  sectionTitle: { fontSize: 18, fontWeight: 'bold', color: '#333' },
  blueLink: { color: '#0194b1', fontWeight: '700', fontSize: 15 },
  nextLessonDetails: { gap: 14, marginTop: 9 },
  detailRow: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' },
  detailText: { textAlign: 'right', fontSize: 15, color: '#444', lineHeight: 22 },
  detailIcon: { marginLeft: 12 },
  valueInput: { fontSize: 16, color: '#333', marginRight: 10, textAlign: 'right' },
  teacherRow: { flexDirection: 'row-reverse', alignItems: 'center', paddingVertical: 4 },
  teacherAvatar: { width: 44, height: 44, borderRadius: 22, marginLeft: 12 },
  avatarPlaceholder: { backgroundColor: '#0194b1', width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center' },
  avatarInitial: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
  teacherInfo: { alignItems: 'flex-end', justifyContent: 'center' },
  teacherName: { fontSize: 16, fontWeight: '600', color: '#333' },
  teacherSubtext: { fontSize: 13, color: '#777', marginTop: 2 },
  inboxRow: { flexDirection: 'row-reverse', alignItems: 'center', minHeight: 44, gap: 9,
    paddingHorizontal: 6, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e5eef0' },
  inboxText: { flex: 1, textAlign: 'right', writingDirection: 'rtl', color: '#334155', fontSize: 13, fontWeight: '600' },
  upcomingLessonRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f9f9f9', alignItems: 'center' },
  upcomingLessonText: { alignItems: 'flex-end' },
  upcomingTime: { fontWeight: '700', color: '#333' },
  upcomingDayDate: { color: '#777', fontSize: 13 },
  prevLessonsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 5 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', },
  modalContent: { width: '85%', backgroundColor: '#fff', borderRadius: 20, padding: 20, elevation: 5, },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, borderBottomWidth: 1, borderBottomColor: '#eee', paddingBottom: 10, },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#018aa6', },
  modalBody: { gap: 15, },
  separator: { height: 1, backgroundColor: '#c5c5c5', marginVertical: 5, },
  statusRowModal: { alignItems: 'flex-end' },
  statusRow: { justifyContent: 'center', alignItems: 'center' },
  statusLabel: { fontSize: 16, fontWeight: 'bold', color: '#666' },
  priceValue: { fontSize: 18, fontWeight: 'bold', color: '#333', },
  cancelButton: { marginTop: 15, alignItems: 'center', padding: 12, backgroundColor: '#f0f0f0', borderRadius: 10 },
  cancelButtonText: { color: '#333', fontWeight: 'bold' },
});