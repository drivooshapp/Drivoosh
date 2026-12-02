import { isActionNotice, presentNotifications } from '../../utils/notificationPresentation';
import React, { useState, useCallback, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Alert, AppState, StyleSheet, Text, View, ScrollView, RefreshControl, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import apiClient from '../../api/apiClient';
import LoadingScreen from '@/src/components/LoadingScreen';


const goalTypes = ['PENDING_LESSON_FORM', 'STUDENT_QUIT_PENDING_GOALS'];

interface NotificationItem {
  id: string;
  studentId: string;
  bookingId?: string;
  title?: string;
  student?: { firstName: string; lastName: string };
  studentAccessible?: boolean;
  bookingStatus?: string;
  content: string;
  status: 'pending' | 'resolved';
  readAt?: string;
  type: string;
  createdAt?: string;
}

export default function AlertsScreen({ navigation }: any) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const sequence = useRef(0);

  const fetchNotifications = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const { data } = await apiClient.get('/notification/notifications');
      if (request !== sequence.current) return;
      setNotifications(data.notifications);
      setError(false);
    } catch {
      if (request === sequence.current) setError(true);
    } finally {
      if (request === sequence.current) { setLoading(false); setRefreshing(false); }
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void fetchNotifications();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void fetchNotifications();
    });
    return () => { sequence.current++; subscription.remove(); };
  }, [fetchNotifications]));

  const handleNotificationPress = async (item: NotificationItem) => {
    if (!item.readAt) {
      try {
        await apiClient.put(`/notification/notifications/${item.id}/read`);
        void fetchNotifications();
      } catch { Alert.alert('שגיאה', 'לא ניתן לסמן את ההתראה כנקראה. אפשר לרענן ולנסות שוב.'); }
    }

    if (goalTypes.includes(item.type)) {
      if (item.status === 'pending' && item.studentAccessible && (!item.bookingId || item.bookingStatus === 'confirmed')) {
        navigation.navigate('StudentsStack', { initial: false, screen: 'ProgressFormScreen', params: {
          studentId: item.studentId, studentName: [item.student?.firstName, item.student?.lastName].filter(Boolean).join(' '),
          bookingId: item.bookingId ?? undefined,
        } });
      } else {
        Alert.alert('עדכון מטרות', 'ההתראה טופלה או שפרטי התלמיד אינם זמינים עוד.');
      }
    } else if (item.type === 'BOOKING_REQUESTED' && item.bookingId) {
      if (['pending', 'confirmed'].includes(item.bookingStatus ?? '')) navigation.navigate('UpcomingLessons', { alertBookingId: item.bookingId });
      else Alert.alert('בקשת שיעור', 'הבקשה כבר אינה ממתינה לטיפול.');
    } else if (item.type === 'STUDENT_CANCELLED' && item.bookingId) {
      navigation.navigate('AllHistory', { alertBookingId: item.bookingId });
    } else if (item.type === 'STUDENT_JOINED') {
      if (item.studentAccessible) navigation.navigate('StudentsStack', { initial: false, screen: 'StudentCart', params: { studentId: item.studentId } });
      else Alert.alert('שיוך תלמיד', 'התלמיד אינו משויך אליך עוד.');
    } else if (item.type === 'STUDENT_LEFT') {
      Alert.alert('שיוך תלמיד', 'התלמיד כבר אינו משויך אליך.');
    }
  };

  const formatDate = (dateString?: string) => {
    if (!dateString) return '';
    try {
      const date = new Date(dateString);
      return date.toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' });
    } catch {
      return dateString;
    }
  };

  const { active, unread, pendingActions } = presentNotifications(notifications);

  if (loading) return <LoadingScreen />;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            fetchNotifications();
          }}
          colors={['#00C2E8']}
          tintColor="#00C2E8"
        />
      }
    >
      <View style={styles.topHeader}>
        <View style={styles.headerTextContainer}>
          <Text style={styles.welcomeTitle}>התראות המערכת</Text>
          <Text style={styles.welcomeSub}>כל העדכונים והפעולות הממתינים לטיפולך</Text>
        </View>
        {(unread > 0 || pendingActions > 0) && (
          <View style={styles.counterBadge}>
            <Text style={styles.counterText}>{unread} לא נקראו · {pendingActions} לטיפול</Text>
          </View>
        )}
      </View>

      {error && <Text style={styles.alertText}>לא ניתן לרענן התראות. נסו שוב.</Text>}
      {active.length > 0 ? (
        active.map((item) => (
          <TouchableOpacity
            key={item.id}
            style={styles.alertCard}
            activeOpacity={0.7}
            onPress={() => handleNotificationPress(item)}
          >
            {item.createdAt && (
              <View style={styles.cardHeaderRow}>
                <Ionicons name="notifications-outline" size={18} color="#00C2E8" />
                <Text style={styles.dateText}>התקבלה ב {formatDate(item.createdAt)}</Text>
              </View>
            )}

            <View style={styles.cardBodyRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.alertText}>{!item.readAt && item.status === 'pending' ? '● ' : ''}{item.title ?? (goalTypes.includes(item.type) ? 'עדכון מטרות' : 'התראת מערכת')}</Text>
                <Text style={styles.alertText}>{item.content}</Text>
                {isActionNotice(item) && <Text style={styles.dateText}>ממתין לטיפול</Text>}
              </View>
            </View>
          </TouchableOpacity>
        ))
      ) : !error ? (
        <View style={styles.emptyBox}>
          <View style={styles.emptyIconContainer}>
            <Ionicons name="checkmark-done-outline" size={32} color="#00C2E8" />
          </View>
          <Text style={styles.emptyTitle}>הכל מעודכן</Text>
          <Text style={styles.emptyText}>אין התראות חדשות שממתינות לטיפולך כרגע</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 20, paddingBottom: 40 },
  topHeader: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 },
  headerTextContainer: { alignItems: 'flex-end', flex: 1 },
  welcomeTitle: { fontSize: 20, fontWeight: '800', color: '#0F172A', letterSpacing: -0.5 },
  welcomeSub: { fontSize: 13, color: '#64748B', marginTop: 3 },
  counterBadge: { paddingLeft: 5 },
  counterText: { color: '#a7a7a7', fontSize: 17 },
  alertCard: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: '#dfdfdf' },
  cardHeaderRow: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, borderBottomWidth: 1, borderBottomColor: '#F1F5F9', paddingBottom: 6 },
  dateText: { fontSize: 11, color: '#94A3B8', fontWeight: '600' },
  cardBodyRow: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' },
  alertText: { flex: 1, textAlign: 'right', fontSize: 14, fontWeight: '500', color: '#1E293B', lineHeight: 20 },
  arrowIcon: { marginRight: 8 },
  emptyBox: { padding: 40, borderRadius: 20, alignItems: 'center', marginTop: 20 },
  emptyIconContainer: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#1E293B', marginBottom: 6 },
  emptyText: { fontSize: 13, color: '#64748B', textAlign: 'center', lineHeight: 18 },
});