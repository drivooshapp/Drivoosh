import { isActionNotice, isUnreadNotice, presentNotifications } from '../../utils/notificationPresentation';
import React, { useState, useCallback, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Alert, AppState, StyleSheet, Text, View, ScrollView, RefreshControl, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import apiClient from '../../api/apiClient';
import LoadingScreen from '@/src/components/LoadingScreen';
import { getSessionToken } from '../../api/session';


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

export default function AlertsScreen({ navigation, onUnreadChange }: { navigation: any; onUnreadChange: (count: number) => void }) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const sequence = useRef(0);

  const fetchNotifications = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const token = await getSessionToken();
      if (!token || request !== sequence.current) return;
      const { data } = await apiClient.get('/notification/notifications');
      if (request !== sequence.current || token !== await getSessionToken()) return;
      const rows: NotificationItem[] = data.notifications;
      setNotifications(rows);
      onUnreadChange(presentNotifications(rows).unread);
      // Mark only informational notices that were actually loaded on this screen.
      const information = rows.filter(item => !isActionNotice(item) && !item.readAt && item.status === 'pending');
      const seen = new Set<string>();
      let failed = false;
      for (let offset = 0; offset < information.length; offset += 8) {
        if (request !== sequence.current || token !== await getSessionToken()) return;
        const batch = information.slice(offset, offset + 8);
        const results = await Promise.allSettled(batch.map(item => apiClient.put(`/notification/notifications/${item.id}/read`)));
        results.forEach((result, index) => {
          if (result.status === 'fulfilled') seen.add(batch[index].id);
          else failed = true;
        });
      }
      if (request !== sequence.current || token !== await getSessionToken()) return;
      const updated = rows.map(item => seen.has(item.id) ? { ...item, status: 'resolved' as const, readAt: new Date().toISOString() } : item);
      setNotifications(updated);
      onUnreadChange(presentNotifications(updated).unread);
      setError(failed);
    } catch {
      if (request === sequence.current) setError(true);
    } finally {
      if (request === sequence.current) { setLoading(false); setRefreshing(false); }
    }
  }, [onUnreadChange]);

  useFocusEffect(useCallback(() => {
    void fetchNotifications();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void fetchNotifications();
    });
    return () => { sequence.current++; subscription.remove(); };
  }, [fetchNotifications]));

  const handleNotificationPress = async (item: NotificationItem) => {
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
          <Text style={styles.welcomeSub}>עדכונים שוטפים ופעולות הממתינות לטיפול</Text>
        </View>
        <View style={styles.summaryRow}>
          <View style={styles.summaryItem}>
            <Text style={styles.summaryNumber}>{unread}</Text>
            <Text style={styles.summaryLabel}>לא נקראו</Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryItem}>
            <Text style={styles.summaryNumber}>{pendingActions}</Text>
            <Text style={styles.summaryLabel}>ממתינות לטיפול</Text>
          </View>
        </View>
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
                <Text style={styles.alertText}>{isUnreadNotice(item) ? '● ' : ''}{item.title ?? (goalTypes.includes(item.type) ? 'עדכון מטרות' : 'התראת מערכת')}</Text>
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
  topHeader: { marginBottom: 24, gap: 14 },
  headerTextContainer: { alignItems: 'stretch' },
  welcomeTitle: { fontSize: 20, fontWeight: '700', color: '#0F172A', textAlign: 'right' },
  welcomeSub: { fontSize: 13, color: '#64748B', marginTop: 5, textAlign: 'right', lineHeight: 20 },
  summaryRow: { direction: 'ltr', flexDirection: 'row-reverse', alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', paddingVertical: 12 },
  summaryItem: { flex: 1, alignItems: 'center', gap: 3 },
  summaryNumber: { fontSize: 21, fontWeight: '600', color: '#019cbb' },
  summaryLabel: { fontSize: 12, color: '#64748B', textAlign: 'center' },
  summaryDivider: { width: StyleSheet.hairlineWidth, height: 32, backgroundColor: '#E2E8F0' },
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